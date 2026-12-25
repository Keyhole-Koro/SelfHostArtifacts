import { whoSeesProject } from "../access/access.ts";
import { all, batch, first, run, type Sql, sql } from "../core/sql.ts";

// The tables are older than the word: they call a project a space.

/** Who sees a project: everybody who is signed in, or only its members and the owner. */
export type ProjectAccess = "everyone" | "members";
export type MemberRole = "viewer" | "editor";

/** What is kept about a project. One that has no row is open to everybody. */
export interface ProjectRow {
  name: string;
  description: string | null;
  access: ProjectAccess;
  created_at: string;
}

export interface MemberRow {
  user_id: string;
  name: string;
  role: MemberRole;
}

/**
 * What goes by a name: pages, issues, or a limit to members. A spelling whose pages were all moved away keeps its row, and
 * leads nowhere any more.
 */
const IN_USE = sql`select s.name, s.access from spaces s where s.access = 'members'
  or exists (select 1 from artifacts a where a.project = s.name and a.deleted_at is null)
  or exists (select 1 from issue_trackers t where t.project = s.name)`;

/**
 * Makes the project's row, if it has none: with its first page, issue or member. When the name has come into use in
 * another spelling since projectNamed looked, the whole batch fails: "harbor" beside "Harbor" would be another project.
 * It fails because created_at takes no null. (SQLite folds the case of A to Z only.)
 */
export const ensureProject = (name: string, now = new Date().toISOString()): Sql =>
  sql`insert into spaces (name, created_at)
    select ${name}, case when max(used.name = ${name}) = 0 then null else ${now} end
      from (${IN_USE}) used where lower(used.name) = lower(${name})
    on conflict (name) do nothing`;

export const projectByName = (db: D1Database, name: string): Promise<ProjectRow | undefined> =>
  first(db, sql`select * from spaces where name = ${name}`);

export async function saveProject(
  db: D1Database,
  name: string,
  { description, access }: Pick<ProjectRow, "description" | "access">,
): Promise<void> {
  await batch(db, [
    ensureProject(name),
    sql`update spaces set description = ${description}, access = ${access} where name = ${name}`,
  ]);
}

/** The names that something goes by, those of members-only projects first. */
export async function namesInUse(db: D1Database): Promise<string[]> {
  const rows = await all<{ name: string }>(db, sql`${IN_USE} order by s.access = 'members' desc, s.name`);
  return rows.map((row) => row.name);
}

/** What each project says about itself, by name. */
export async function projectDescriptions(db: D1Database): Promise<Map<string, string>> {
  const rows = await all<{ name: string; description: string }>(
    db,
    sql`select name, description from spaces where description is not null and description != ''`,
  );
  return new Map(rows.map((row) => [row.name, row.description]));
}

/** How many pages it has, without those in the trash. */
export async function countPages(db: D1Database, project: string): Promise<number> {
  const row = await first<{ n: number }>(
    db,
    sql`select count(*) as n from artifacts where project = ${project} and deleted_at is null`,
  );
  return row!.n;
}

export const membersOf = (db: D1Database, project: string): Promise<MemberRow[]> =>
  all(
    db,
    sql`select m.user_id, u.name, m.role from space_members m join users u on u.id = m.user_id
      where m.space = ${project} order by u.name`,
  );

export async function saveMember(db: D1Database, project: string, userId: string, role: MemberRole): Promise<void> {
  await batch(db, [
    ensureProject(project),
    sql`insert into space_members (space, user_id, role) values (${project}, ${userId}, ${role})
      on conflict (space, user_id) do update set role = excluded.role`,
  ]);
}

export async function deleteMember(db: D1Database, project: string, userId: string): Promise<void> {
  await run(db, sql`delete from space_members where space = ${project} and user_id = ${userId}`);
}

/** Everybody who sees a project (null: the pages in none), for letting them in on a page of it. */
export const peopleWhoCanSee = (
  db: D1Database,
  project: string | null,
): Promise<{ id: string; name: string; role: string }[]> =>
  all(db, sql`select u.id, u.name, u.role from users u where ${whoSeesProject(project)} order by u.name`);
