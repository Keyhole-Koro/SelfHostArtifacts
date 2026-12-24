import { visibleTo } from "../access/access.ts";
import { takeOver } from "../access/restrictions.ts";
import { all, type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader } from "../core/work.ts";
import { ensureSpace } from "../projects/spaces.ts";
import { homeOf } from "./lists.ts";
import { getArtifact } from "./store.ts";

/**
 * Moves a page, with the pages under it, to another project (null: none). It goes under that
 * project's front page, or to its top when it has none or `top` is set.
 * False when there is no such page.
 */
export async function setProject(
  db: D1Database,
  id: string,
  project: string | null,
  opts: { top?: boolean } = {},
): Promise<boolean> {
  const page = await getArtifact(db, id);
  if (!page) return false;
  if (page.project === project) return true;
  // The pages under these that are in the trash stay behind, under the page this one was under. The "+" keeps SQLite
  // to the index on parent: with the one on project it reads the whole project again for every page.
  const moved = `moved(id) as (select ?1 union
      select a.id from artifacts a join moved m on a.parent = m.id where +a.deleted_at is null and +a.project is (select project from artifacts where id = ?1))`;
  const left = `with recursive ${moved}, up(page, id) as (
      select t.id, t.parent from artifacts t join moved m on t.parent = m.id where t.deleted_at is not null
      union all select u.page, a.parent from up u join artifacts a on a.id = u.id where u.id != ?1
    ) select page, id from up`;
  await db.batch([
    ...(project ? [ensureSpace(db, project)] : []),
    ...takeOver(db, left, id),
    db
      .prepare(
        `with recursive ${moved} update artifacts set parent = (select parent from artifacts where id = ?1) where deleted_at is not null and parent in (select id from moved)`,
      )
      .bind(id),
    db
      .prepare(`with recursive ${moved} update artifacts set project = ?2 where id in (select id from moved)`)
      .bind(id, project),
  ]);
  const home = opts.top ? undefined : await homeOf(db, project);
  await setParent(db, id, home && home.id !== id ? home.id : null);
  return true;
}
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
 * Puts `id` under `parent` (null: at the top) as the last child. The caller has checked that
 * `parent` is in the same project and not under `id`.
 */
export async function setParent(db: D1Database, id: string, parent: string | null): Promise<void> {
  await db
    .prepare(
      `update artifacts set parent = ?, position = (select coalesce(max(position), 0) + 1 from artifacts
       where parent is ? and project is (select project from artifacts where id = ?) and deleted_at is null and id != ?) where id = ?`,
    )
    .bind(parent, parent, id, id, id)
    .run();
}

/** Puts `id` at `place` (from 1) among its siblings, and numbers them all again. */
export async function placeAmongSiblings(db: D1Database, rows: TreeRow[], id: string, place: number): Promise<boolean> {
  const order = siblingsOf(rows, id).map((r) => r.id);
  const at = order.indexOf(id);
  if (at < 0) return false;
  order.splice(at, 1);
  order.splice(Math.min(Math.max(place, 1), order.length + 1) - 1, 0, id);
  await db.batch(order.map((sid, k) => db.prepare("update artifacts set position = ? where id = ?").bind(k + 1, sid)));
  return true;
}
