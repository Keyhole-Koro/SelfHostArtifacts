import { visibleTo } from "../access/access.ts";
import { all, run, type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader } from "../core/work.ts";
import { ensureSpace } from "../projects/spaces.ts";
import { homeOf } from "./lists.ts";
import { type ArtifactRow, getArtifact, type Statement, takingOver, together } from "./store.ts";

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

export const treeQuery = (actor: Actor, project: string | null): Sql =>
  sql`select ${TREE_COLUMNS} from artifacts a where a.deleted_at is null and a.project is ${project}
    and ${visibleTo(actor)} order by a.position, a.title`;

/** The pages of a project (null: those in none) that whoever asks sees, for showing its tree. */
export const treeFor = ({ db, actor }: Reader, project: string | null) => all<TreeRow>(db, treeQuery(actor, project));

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

/** The pages from the top down to (not including) `id`. */
export function ancestorsOf(rows: TreeRow[], id: string): TreeRow[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: TreeRow[] = [];
  let at = byId.get(id)?.parent;
  while (at && byId.has(at) && !out.some((r) => r.id === at)) {
    out.unshift(byId.get(at)!);
    at = byId.get(at)!.parent;
  }
  return out;
}

/** `id` and every page under it. */
export function subtreeOf(rows: TreeRow[], id: string): Set<string> {
  const kids = childrenOf(rows),
    out = new Set<string>([id]),
    todo = [id];
  while (todo.length)
    for (const k of kids.get(todo.pop()!) ?? [])
      if (!out.has(k.id)) {
        out.add(k.id);
        todo.push(k.id);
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

/**
 * The statements that move a page, with the pages under it, to the end of those that are at that place already (none
 * when it is there). The caller has checked that the parent is in the project, and neither the page nor below it.
 */
export async function moving(db: D1Database, page: ArtifactRow, { project, parent, set }: Place): Promise<Statement[]> {
  const leaves = project !== page.project;
  let above = parent;
  // The front page is looked for before the page is there too, which may be the one of the project it comes from.
  if (above === undefined) above = leaves ? ((await homeOf(db, project))?.id ?? null) : page.parent;
  return [
    ...(leaves ? intoProject(db, page.id, project) : []),
    ...(leaves || above !== page.parent ? [under(above, page.id)] : []),
    ...(set && (set.id !== page.set_id || set.key !== page.set_key)
      ? [sql`update artifacts set set_id = ${set.id}, set_key = ${set.key} where id = ${page.id}`]
      : []),
  ];
}

export async function move(db: D1Database, page: ArtifactRow, to: Place): Promise<void> {
  const statements = await moving(db, page, to);
  if (statements.length > 0) await together(db, statements);
}

/** Moves a page to another project (null: to none), or says false when there is no such page. */
export async function setProject(db: D1Database, id: string, project: string | null): Promise<boolean> {
  const page = await getArtifact(db, id);
  if (page) await move(db, page, { project });
  return page !== undefined;
}

/**
 * Takes a page and those under it into another project. Those under them that are in the trash stay behind, under the
 * page that this one was under. The "+" keeps SQLite to the index on parent: with the one on project it reads the whole
 * project again for every page.
 */
function intoProject(db: D1Database, id: string, project: string | null): Statement[] {
  const moved = sql`moved(id) as (select ${id} union
      select a.id from artifacts a join moved m on a.parent = m.id
        where +a.deleted_at is null and +a.project is (select project from artifacts where id = ${id}))`;
  const left = sql`with recursive ${moved}, up(page, id) as (
      select t.id, t.parent from artifacts t join moved m on t.parent = m.id where t.deleted_at is not null
      union all select u.page, a.parent from up u join artifacts a on a.id = u.id where u.id != ${id}
    ) select page, id from up`;
  return [
    ...(project ? [ensureSpace(db, project)] : []),
    ...takingOver(db, left),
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
