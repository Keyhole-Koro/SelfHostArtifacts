/**
 * Page sets: pages published together from one build (publish-set.ts). A set is known by its project and the build's
 * name for it, each of its pages by its name in the set.
 */
import type { Source } from "@artifact/shared";
import { all, run, type Sql, sql } from "../core/sql.ts";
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
 * The page `a` of a query has this key in the set. It may be in the trash: the key stays its own until the trash is
 * emptied, so that a build that has the key again gets it back.
 */
export const inSet = (setId: string, key: string): Sql => sql`(a.set_id = ${setId} and a.set_key = ${key})`;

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

/** The pages of a set that are not in the trash, the oldest first: all, or those for which `open` holds. */
export async function setPages(db: D1Database, setId: string, open: Sql = sql`true`): Promise<SetPage[]> {
  const rows = await all<Omit<SetPage, "source"> & { source: string | null }>(
    db,
    sql`select a.id, a.set_key, v.entry, v.source from artifacts a
      join versions v on v.artifact_id = a.id and v.version = a.current_version
      where a.set_id = ${setId} and a.deleted_at is null and ${open} order by a.created_at`,
  );
  return rows.map((row) => ({ ...row, source: row.source ? JSON.parse(row.source) : null }));
}

/** What the other pages of its set begin with, or once did. Their files are among those of this page as well. */
export async function entriesOfOthers(
  db: D1Database,
  { id, set_id }: Pick<ArtifactRow, "id" | "set_id">,
): Promise<string[]> {
  if (!set_id) return [];
  const rows = await all<{ entry: string }>(
    db,
    sql`select distinct v.entry from artifacts a join versions v on v.artifact_id = a.id
        where a.set_id = ${set_id} and a.id <> ${id}`,
  );
  return rows.map(({ entry }) => entry);
}

/**
 * What pages of a set begin with or once did, if they are in the trash or `open` does not hold for them. The versions of
 * all other pages have these files too. A file with which an open page begins is not among them.
 */
export async function closedEntries(db: D1Database, setId: string, open: Sql): Promise<string[]> {
  const isOpen = sql`(a.deleted_at is null and ${open})`;
  const rows = await all<{ entry: string }>(
    db,
    sql`select v.entry from artifacts a join versions v on v.artifact_id = a.id
        where a.set_id = ${setId} and not ${isOpen}
      except select v.entry from artifacts a join versions v on v.artifact_id = a.id and v.version = a.current_version
        where a.set_id = ${setId} and ${isOpen}`,
  );
  return rows.map(({ entry }) => entry);
}
