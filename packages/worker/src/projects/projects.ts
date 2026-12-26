import { isOwner, projectChangeableBy } from "../access/access.ts";
import { getUser, listUsers } from "../accounts/store.ts";
import { audit } from "../core/audit.ts";
import { Refusal } from "../core/refusal.ts";
import { first, sql } from "../core/sql.ts";
import type { Reader, Work } from "../core/work.ts";
import {
  countPages,
  deleteMember,
  type MemberRole,
  type MemberRow,
  membersOf,
  namesInUse,
  type ProjectAccess,
  type ProjectRow,
  projectByName,
  saveMember,
  saveProject,
} from "./store.ts";

/**
 * A project is a name that pages and issues share. The owner says what it is about and who sees it: everybody who is
 * signed in, or its members only. Members who are editors may change its pages in the browser.
 */

// --- Names ---

/** A name without its letters' case, and with é as one character, as macOS does not always write it. */
const folded = (name: string) => name.normalize("NFC").toLowerCase();
export const isSameName = (one: string, other: string): boolean => folded(one) === folded(other);

/**
 * The project that a name coming in means: the one in use, however its letters are cased (its own spelling first).
 * "harbor" beside a members-only "Harbor" would be another project, open to everyone.
 */
export async function projectNamed<T extends string | null | undefined>(db: D1Database, name: T): Promise<T | string> {
  if (!name) return name;
  const names = await namesInUse(db);
  return names.includes(name) ? name : (names.find((used) => isSameName(used, name)) ?? name);
}

/** The answer to a move that would only spell the page's project in another way, and so moves nothing. */
export const spellingStays = (project: string) =>
  `The page is in ${project} already: a project is the same however its name's letters are cased, and keeps the spelling it has. ` +
  "To change that, move all its pages to another project, and then back under the new name (not while the project keeps issues or is limited to its members).";

/** Whether they may add pages to a project (null: to none), and move them about in it. */
export const mayChangeProject = async ({ db, actor }: Reader, project: string | null): Promise<boolean> =>
  isOwner(actor) || (await first(db, sql`select 1 where ${projectChangeableBy(actor, sql`${project}`)}`)) !== undefined;

// --- What the owner sets ---

export interface ProjectSettings {
  name: string;
  description: string | null;
  access: ProjectAccess;
  pages: number;
  members: MemberRow[];
  /** Who was invited and is no member. */
  others: { id: string; name: string }[];
}

/** A project that has pages, or of which something is kept. */
async function projectThere(work: Work, asked: string): Promise<{ name: string; row?: ProjectRow; pages: number }> {
  const name = await projectNamed(work.db, asked);
  const [row, pages] = await Promise.all([projectByName(work.db, name), countPages(work.db, name)]);
  if (!row && pages === 0)
    throw new Refusal(404, "not_found", `There is no project ${name}. One begins with its first page or issue.`);
  return { name, row, pages };
}

export async function projectSettings(work: Work, asked: string): Promise<ProjectSettings> {
  const { name, row, pages } = await projectThere(work, asked);
  const [members, users] = await Promise.all([membersOf(work.db, name), listUsers(work.db)]);
  const others = users.filter(({ id, role }) => role !== "root" && !members.some(({ user_id }) => user_id === id));
  return { name, description: row?.description ?? null, access: row?.access ?? "everyone", pages, members, others };
}

/** Changes what is given. Answers with the name that the project goes by. */
export async function changeProject(
  work: Work,
  asked: string,
  { description, access }: Partial<Pick<ProjectSettings, "description" | "access">>,
): Promise<string> {
  const { name, row } = await projectThere(work, asked);
  await saveProject(work.db, name, {
    description: description === undefined ? (row?.description ?? null) : description,
    access: access ?? row?.access ?? "everyone",
  });
  await audit(work, "project.update", { type: "project", id: name }, { metadata: access ? { access } : {} });
  return name;
}

/** Who is a member of what, or was. */
export interface Membership {
  project: string;
  person: string;
}

/** Makes somebody a member, or gives a member another role. The project need not have pages yet. */
export async function setMember(work: Work, asked: string, userId: string, role: MemberRole): Promise<Membership> {
  const name = await projectNamed(work.db, asked);
  const user = await getUser(work.db, userId);
  if (!user || user.role === "root") throw new Refusal(400, "not_invited", "Choose one of the people you invited.");
  await saveMember(work.db, name, userId, role);
  await audit(work, "project.member", { type: "project", id: name }, { metadata: { user: userId, role } });
  return { project: name, person: user.name };
}

export async function removeMember(work: Work, asked: string, userId: string): Promise<Membership> {
  const [name, user] = await Promise.all([projectNamed(work.db, asked), getUser(work.db, userId)]);
  await deleteMember(work.db, name, userId);
  await audit(work, "project.member.remove", { type: "project", id: name }, { metadata: { user: userId } });
  return { project: name, person: user?.name ?? "" };
}
