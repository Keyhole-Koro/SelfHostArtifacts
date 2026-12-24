/**
 * Page sets: pages published together from one build (publish-set.ts). A set is known by its project and the build's
 * name for it, each of its pages by its name in the set.
 */
import type { Source } from "@artifact/shared";
import { all, run, sql } from "../core/sql.ts";
import type { ArtifactRow } from "./store.ts";

interface SetRow {
  id: string;
  project: string | null;
  key: string;
  title: string | null;
}

/** The sets that the builds of any project call `key`, that of `project` first. */
export const setsWithKey = (db: D1Database, key: string, project: string | null): Promise<SetRow[]> =>
  all(db, sql`select * from page_sets where key = ${key} order by project is ${project} desc, created_at`);

export async function insertSet(db: D1Database, { id, project, key, title }: SetRow): Promise<void> {
  const now = new Date().toISOString();
  await run(
    db,
    sql`insert into page_sets (id, project, key, title, created_at, updated_at)
      values (${id}, ${project}, ${key}, ${title}, ${now}, ${now})`,
  );
}

/** Published again. The title stays when the build gives none. */
export async function touchSet(db: D1Database, id: string, title: string | null): Promise<void> {
  await run(
    db,
    sql`update page_sets set title = coalesce(${title}, title), updated_at = ${new Date().toISOString()} where id = ${id}`,
  );
}

/**
 * The pages of a set, the oldest first. A page in the trash is still one: its key stays its own until the trash is
 * emptied, so that a build that has the key again gets it back.
 */
export const membersOf = (db: D1Database, setId: string): Promise<(ArtifactRow & { set_key: string })[]> =>
  all(db, sql`select * from artifacts where set_id = ${setId} order by created_at`);

/** Takes a page out of its set, which frees its key for another page. */
export async function leaveSet(db: D1Database, id: string): Promise<void> {
  await run(db, sql`update artifacts set set_id = null, set_key = null where id = ${id}`);
}

/** A page of a set, with the file that its current version opens and what that says it was made from. */
export interface SetPage {
  id: string;
  set_key: string;
  entry: string;
  source: Source | null;
}

/** The pages of a set that are not in the trash, as they are now. */
export async function setPages(db: D1Database, setId: string): Promise<SetPage[]> {
  const rows = await all<Omit<SetPage, "source"> & { source: string | null }>(
    db,
    sql`select a.id, a.set_key, v.entry, v.source from artifacts a
      join versions v on v.artifact_id = a.id and v.version = a.current_version
      where a.set_id = ${setId} and a.deleted_at is null order by a.created_at`,
  );
  return rows.map((row) => ({ ...row, source: row.source ? JSON.parse(row.source) : null }));
}
