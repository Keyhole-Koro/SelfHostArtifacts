import type { Viewer } from "../core/app.ts";

/**
 * Spaces: a project with a description, a tree of pages and who may see it. `everyone` is every
 * viewer, as projects were before; `members` is the owner and the viewers listed for the space.
 * A page without a project is open to every viewer.
 */
export type SpaceAccess = "everyone" | "members";
export type SpaceRole = "viewer" | "editor";

export interface SpaceRow {
  name: string;
  description: string | null;
  access: SpaceAccess;
  created_at: string;
}

export interface MemberRow {
  user_id: string;
  name: string;
  role: SpaceRole;
}

/** Creates the space row for a project the first time a page goes into it. */
export function ensureSpace(db: D1Database, name: string, now = new Date().toISOString()): D1PreparedStatement {
  return db.prepare("insert or ignore into spaces (name, created_at) values (?, ?)").bind(name, now);
}

/**
 * The names that something goes by: pages, issues, or a limit to members (those first). A spelling whose
 * pages were all moved away keeps its row in spaces, and leads nowhere any more.
 */
const NAMES_IN_USE = `select s.name from spaces s where s.access = 'members'
    or exists (select 1 from artifacts a where a.project = s.name and a.deleted_at is null)
    or exists (select 1 from issue_trackers t where t.project = s.name)
  order by s.access = 'members' desc, s.name`;

/** A name without its letters' case, and with é as one character, as macOS does not always write it. */
const folded = (name: string) => name.normalize("NFC").toLowerCase();

/**
 * The project that a name coming in means: the one in use, however its letters are cased (its own
 * spelling first). "harbor" beside a members-only "Harbor" would be another project, open to everyone.
 */
export async function projectNamed<T extends string | null | undefined>(db: D1Database, name: T): Promise<T | string> {
  if (!name) return name;
  const { results } = await db.prepare(NAMES_IN_USE).all<{ name: string }>();
  const names = results.map((r) => r.name);
  return names.includes(name) ? name : (names.find((n) => folded(n) === folded(name)) ?? name);
}

/** The answer to a move that would only spell the page's project in another way, and so moves nothing. */
export const spellingStays = (project: string) =>
  `The page is in ${project} already: a project is the same however its name's letters are cased, and keeps the spelling it has. ` +
  "To change that, move all its pages to another project, and then back under the new name (not while the project keeps issues or is limited to its members).";

export async function getSpace(db: D1Database, name: string): Promise<SpaceRow | null> {
  return db.prepare("select * from spaces where name = ?").bind(name).first<SpaceRow>();
}

export async function updateSpace(
  db: D1Database,
  name: string,
  fields: { description: string | null; access: SpaceAccess },
): Promise<void> {
  await db.batch([
    ensureSpace(db, name),
    db
      .prepare("update spaces set description = ?, access = ? where name = ?")
      .bind(fields.description, fields.access, name),
  ]);
}

export async function listMembers(db: D1Database, space: string): Promise<MemberRow[]> {
  const { results } = await db
    .prepare(
      "select m.user_id, u.name, m.role from space_members m join users u on u.id = m.user_id where m.space = ? order by u.name",
    )
    .bind(space)
    .all<MemberRow>();
  return results;
}

export async function setMember(db: D1Database, space: string, userId: string, role: SpaceRole): Promise<void> {
  await db.batch([
    ensureSpace(db, space),
    db
      .prepare(
        "insert into space_members (space, user_id, role) values (?, ?, ?) on conflict (space, user_id) do update set role = excluded.role",
      )
      .bind(space, userId, role),
  ]);
}

export async function removeMember(db: D1Database, space: string, userId: string): Promise<void> {
  await db.prepare("delete from space_members where space = ? and user_id = ?").bind(space, userId).run();
}

/** The projects `viewer` may not open: members-only spaces they are not a member of. */
export async function hiddenProjects(db: D1Database, viewer: Pick<Viewer, "role" | "userId">): Promise<Set<string>> {
  if (viewer.role === "root") return new Set();
  const { results } = await db
    .prepare(
      `select s.name from spaces s where s.access = 'members'
       and not exists (select 1 from space_members m where m.space = s.name and m.user_id = ?)`,
    )
    .bind(viewer.userId)
    .all<{ name: string }>();
  return new Set(results.map((r) => r.name));
}

export async function canSeeProject(
  db: D1Database,
  viewer: Pick<Viewer, "role" | "userId">,
  project: string | null,
): Promise<boolean> {
  if (viewer.role === "root" || project === null) return true;
  return !(await hiddenProjects(db, viewer)).has(project);
}

/** Whether `viewer` may rearrange (and, from the browser, change) the pages of `project`: the owner, or its editors. */
export async function canEditProject(
  db: D1Database,
  viewer: Pick<Viewer, "role" | "userId">,
  project: string | null,
): Promise<boolean> {
  if (viewer.role === "root") return true;
  if (project === null) return false;
  const row = await db
    .prepare("select role from space_members where space = ? and user_id = ?")
    .bind(project, viewer.userId)
    .first<{ role: string }>();
  return row?.role === "editor";
}

/** The projects among `projects` that canEditProject says yes to, asked at once. */
export async function editableProjects(
  db: D1Database,
  viewer: Pick<Viewer, "role" | "userId">,
  projects: string[],
): Promise<Set<string>> {
  if (viewer.role === "root" || !projects.length) return new Set(projects);
  const { results } = await db
    .prepare("select space from space_members where user_id = ? and role = 'editor'")
    .bind(viewer.userId)
    .all<{ space: string }>();
  const edited = new Set(results.map((r) => r.space));
  return new Set(projects.filter((p) => edited.has(p)));
}

/** Everyone who may see a page of `project`, for naming them in a comment. */
export async function peopleWhoCanSee(
  db: D1Database,
  project: string | null,
): Promise<{ id: string; name: string; role: string }[]> {
  const { results } = await db
    .prepare(
      `select u.id, u.name, u.role from users u where u.role = 'root' or ? is null
         or not exists (select 1 from spaces s where s.name = ? and s.access = 'members')
         or exists (select 1 from space_members m where m.space = ? and m.user_id = u.id)
       order by u.name`,
    )
    .bind(project, project, project)
    .all<{ id: string; name: string; role: string }>();
  return results;
}
