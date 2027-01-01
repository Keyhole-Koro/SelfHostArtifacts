import { visibleTo } from "../access/access.ts";
import { takeOver } from "../access/restrictions.ts";
import { Refusal } from "../core/refusal.ts";
import { all, batchIf, first, joined, run, type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader } from "../core/work.ts";
import { ensureProject } from "../projects/store.ts";
import { homeOf } from "./lists.ts";
import { getPage, type PageRecord } from "./store.ts";

export interface TreeRow {
  id: string;
  title: string;
  parent: string | null;
  position: number;
  current_version: number;
  updated_at: string;
  restriction?: "edit" | "view" | null;
  description?: string | null;
}

const TREE_COLUMNS = sql`a.id, a.title, a.parent, a.position, a.current_version, a.updated_at, a.restriction, a.description`;

export const treeQuery = (actor: Actor, project: string | null): Sql<TreeRow> =>
  sql`select ${TREE_COLUMNS} from artifacts a where a.deleted_at is null and a.project is ${project}
    and ${visibleTo(actor)} order by a.position, a.title`;

/** The pages of a project (null: those in none) that whoever asks sees, for showing its tree. */
export const treeFor = ({ db, actor }: Reader, project: string | null) => all(db, treeQuery(actor, project));

/** All pages of a project, for changing its tree: a page that somebody does not see has a place in it, too. */
export const wholeTree = (db: D1Database, project: string | null) =>
  treeFor({ db, actor: { type: "system" } }, project);

/** Children of each page, ordered; pages whose parent is not in `rows` are at the top (key null). */
export function childrenOf(rows: TreeRow[]): Map<string | null, TreeRow[]> {
  const ids = new Set(rows.map((r) => r.id));
  const out = new Map<string | null, TreeRow[]>();
  for (const r of rows) {
    const key = r.parent && ids.has(r.parent) ? r.parent : null;
    if (!out.has(key)) out.set(key, []);
    out.get(key)!.push(r);
  }
  return out;
}

/** The pages with the same parent as `id`, in order, its own entry included. */
export function siblingsOf(rows: TreeRow[], id: string): TreeRow[] {
  const self = rows.find((r) => r.id === id);
  if (!self) return [];
  return childrenOf(rows).get(rows.some((r) => r.id === self.parent) ? self.parent : null) ?? [];
}

/**
 * Where a page goes: into a project (null: into none), and under a page of it (null: at its top). Without a parent, a
 * page of the project stays where it is, and any other goes under the project's front page.
 */
export interface Place {
  project: string | null;
  parent?: string | null;
  /** The set it is a page of from now on, and its key there. */
  set?: { id: string; key: string };
}

/** Whether `parent` can hold a page in `project`: it is there, in that project, and neither the page nor below it. */
export const canHold = (parent: string | null, project: string | null, page?: string): Sql =>
  parent === null
    ? sql`true`
    : sql`(exists (select 1 from artifacts where id = ${parent} and deleted_at is null and project is ${project})
        and ${page ? sql`${page} not in (${withThoseAbove(parent)})` : sql`true`})`;

/** A page, the one that it is under, and so on up to the top. */
const withThoseAbove = (id: string): Sql =>
  sql`with recursive above(id) as (select ${id} union
      select a.parent from above b join artifacts a on a.id = b.id where a.parent is not null) select id from above`;

/** What moves a page, and what has to be true at that moment: others move pages too, and put them in the trash. */
export interface Moving {
  holds: Sql;
  statements: Sql[];
}

/**
 * How a page is moved, with the pages under it, to the end of those that are at that place already. There is nothing to
 * do when it is there. Who sees and changes a page is not for an agent to decide: where it moves one, that stays closed
 * to whomever it was closed to.
 */
export async function moving(
  { db, actor }: Reader,
  page: PageRecord,
  { project, parent, set }: Place,
): Promise<Moving> {
  const leaves = project !== page.project;
  const byAgent = actor.type === "device";
  if (leaves && byAgent) await refuseOpening(db, page.project, project);
  let above = parent;
  // The front page is looked for before the page is there too, which may be the one of the project it comes from.
  if (above === undefined) above = leaves ? ((await homeOf(db, project))?.id ?? null) : page.parent;
  const moves = leaves || above !== page.parent;
  return {
    holds: joined([stillIn(page), ...(moves ? [canHold(above, project, page.id)] : [])], " and "),
    statements: [
      ...(leaves ? intoProject(page.id, project) : []),
      ...(moves && byAgent ? takeOver(leftAbove(page.id, above)) : []),
      ...(moves ? [under(above, page.id)] : []),
      ...(set && (set.id !== page.set_id || set.key !== page.set_key)
        ? [sql`update artifacts set set_id = ${set.id}, set_key = ${set.key} where id = ${page.id}`]
        : []),
    ],
  };
}

/** The page is not in the trash, and in the project that it was read in. */
const stillIn = ({ id, project }: PageRecord): Sql =>
  sql`exists (select 1 from artifacts where id = ${id} and deleted_at is null and project is ${project})`;

/** The pages above a page that are not above it any more once it is under `parent`, for takeOver(). */
const leftAbove = (id: string, parent: string | null): Sql =>
  sql`select ${id}, id from (${withThoseAbove(id)}) where id != ${id}
    ${parent === null ? sql`` : sql`and id not in (${withThoseAbove(parent)})`}`;

/** Refuses to take pages out of a project for members only to where somebody else sees them. */
async function refuseOpening(db: D1Database, from: string | null, to: string | null): Promise<void> {
  const isClosed = (project: string | null) =>
    sql`exists (select 1 from spaces where name = ${project} and access = 'members')`;
  const others = sql`exists (select 1 from space_members where space = ${to}
    and user_id not in (select user_id from space_members where space = ${from}))`;
  if (await first(db, sql`select 1 where ${isClosed(from)} and (not ${isClosed(to)} or ${others})`))
    throw new Refusal(
      403,
      "opens_page",
      `Only its members see the project ${from}, and more people would see the page ${to ? `in ${to}` : "in no project"}. That is for the owner to decide: ask them to move it, on the page under Details.`,
    );
}

/** Moves a page, or refuses when something else that happened to it or to its new parent was faster. */
export async function move(work: Reader, page: PageRecord, to: Place): Promise<void> {
  const { holds, statements } = await moving(work, page, to);
  if (statements.length > 0 && !(await batchIf(work.db, holds, statements))) throw await overtaken(work.db, page.id);
}

/** What whoever wanted to change a page is told when it is not as it was read any more. */
export async function overtaken(db: D1Database, id: string): Promise<Refusal> {
  if (!(await getPage(db, id))) return new Refusal(404, "not_found", "This page has just been moved to the trash.");
  const text = "This page, or one that it goes under, has just been changed. Read how they are now, and try again.";
  return new Refusal(409, "overtaken", text);
}

/**
 * Takes a page and those under it into another project. Those under them that are in the trash stay behind, under the
 * page that this one was under. The "+" keeps SQLite to the index on parent: with the one on project it reads the whole
 * project again for every page.
 */
function intoProject(id: string, project: string | null): Sql[] {
  const moved = sql`moved(id) as (select ${id} union
      select a.id from artifacts a join moved m on a.parent = m.id
        where +a.deleted_at is null and +a.project is (select project from artifacts where id = ${id}))`;
  const left = sql`with recursive ${moved}, up(page, id) as (
      select t.id, t.parent from artifacts t join moved m on t.parent = m.id where t.deleted_at is not null
      union all select u.page, a.parent from up u join artifacts a on a.id = u.id where u.id != ${id}
    ) select page, id from up`;
  return [
    ...(project ? [ensureProject(project)] : []),
    ...takeOver(left),
    sql`with recursive ${moved} update artifacts set parent = (select parent from artifacts where id = ${id})
      where deleted_at is not null and parent in (select id from moved)`,
    sql`with recursive ${moved} update artifacts set project = ${project} where id in (select id from moved)`,
  ];
}

/** Puts a page under another one of its project (null: at the top), after those that are there. */
const under = (parent: string | null, id: string): Sql =>
  sql`update artifacts set parent = ${parent}, position = (select coalesce(max(position), 0) + 1 from artifacts
      where parent is ${parent} and project is (select project from artifacts where id = ${id})
        and deleted_at is null and id != ${id})
    where id = ${id}`;

/** Puts `id` at `place` (from 1) among its siblings, and numbers them all again. */
export async function placeAmongSiblings(db: D1Database, rows: TreeRow[], id: string, place: number): Promise<void> {
  const order = siblingsOf(rows, id).map((row) => row.id);
  const at = order.indexOf(id);
  if (at < 0) return;
  order.splice(at, 1);
  order.splice(Math.min(Math.max(place, 1), order.length + 1) - 1, 0, id);
  await run(
    db,
    sql`update artifacts set position = o.key + 1 from json_each(${JSON.stringify(order)}) o where o.value = artifacts.id`,
  );
}
