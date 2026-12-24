/**
 * Page sets (migration 0020): pages published together from one build. A set is found by its project and
 * the build's name for it; each page by its name in the set. See POST /api/v1/sets.
 */
import type { Source } from "@artifact/shared";
import { projectNamed } from "../projects/spaces.ts";

export interface SetRow {
  id: string;
  project: string | null;
  key: string;
  title: string | null;
  created_at: string;
  updated_at: string;
}

/** A page of a set, with the file its current version opens. */
export interface SetPage {
  id: string;
  set_key: string;
  entry: string;
}

export async function findSet(db: D1Database, project: string | null, key: string): Promise<SetRow | undefined> {
  const { results } = await db
    .prepare("select * from page_sets where key = ? order by project is ? desc, created_at")
    .bind(key, project)
    .all<SetRow>();
  // The set keeps the project's name as it was; its pages may have been moved to the other spelling since.
  for (const set of results)
    if (set.project === project || (await projectNamed(db, set.project)) === project) return set;
  return undefined;
}

export async function createSet(
  db: D1Database,
  id: string,
  project: string | null,
  key: string,
  title: string | null,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare("insert into page_sets (id, project, key, title, created_at, updated_at) values (?, ?, ?, ?, ?, ?)")
    .bind(id, project, key, title, now, now)
    .run();
}

export async function touchSet(db: D1Database, id: string, title: string | null): Promise<void> {
  await db
    .prepare("update page_sets set title = coalesce(?, title), updated_at = ? where id = ?")
    .bind(title, new Date().toISOString(), id)
    .run();
}

/** The set's pages that are not in the trash. */
export async function setPages(db: D1Database, setId: string): Promise<SetPage[]> {
  const { results } = await db
    .prepare(
      `select a.id, a.set_key, v.entry from artifacts a join versions v on v.artifact_id = a.id and v.version = a.current_version
       where a.set_id = ? and a.deleted_at is null order by a.created_at`,
    )
    .bind(setId)
    .all<SetPage>();
  return results;
}

export async function joinSet(db: D1Database, id: string, setId: string, key: string): Promise<void> {
  await db.prepare("update artifacts set set_id = ?, set_key = ? where id = ?").bind(setId, key, id).run();
}

/**
 * The set's page with this key that is in the trash, if one is: deleted by hand, or pruned when a build no longer
 * had it. The key stays that page's until the trash is emptied, so a build that has the key again gets it back.
 */
export async function trashedSetPage(db: D1Database, setId: string, key: string): Promise<string | undefined> {
  const row = await db
    .prepare("select id from artifacts where set_id = ? and set_key = ? and deleted_at is not null")
    .bind(setId, key)
    .first<{ id: string }>();
  return row?.id;
}

/** Takes a page out of its set, which frees its key for another page. */
export async function leaveSet(db: D1Database, id: string): Promise<void> {
  await db.prepare("update artifacts set set_id = null, set_key = null where id = ?").bind(id).run();
}

/** What each page of the set (not in the trash) says it was made from: its current version's source, as its bar shows it. */
export async function setPageSources(db: D1Database, setId: string): Promise<Map<string, Source | null>> {
  const { results } = await db
    .prepare(
      "select a.id as id, v.source as source from artifacts a join versions v on v.artifact_id = a.id and v.version = a.current_version where a.set_id = ? and a.deleted_at is null",
    )
    .bind(setId)
    .all<{ id: string; source: string | null }>();
  return new Map(results.map((r) => [r.id, r.source ? (JSON.parse(r.source) as Source) : null]));
}
