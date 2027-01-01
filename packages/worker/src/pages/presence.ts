import { daysBefore } from "../core/days.ts";
import { all, run, type Sql, sql } from "../core/sql.ts";

/** Who is editing a page right now: open editors say so every BEAT_SECONDS. */
export const BEAT_SECONDS = 20;
const FRESH_SECONDS = 60;

export async function beat(db: D1Database, pageId: string, user: { userId: string; name: string }): Promise<void> {
  await run(
    db,
    sql`insert into presence (artifact_id, user_id, name, at)
      values (${pageId}, ${user.userId}, ${user.name}, ${new Date().toISOString()})
      on conflict (artifact_id, user_id) do update set name = excluded.name, at = excluded.at`,
  );
}

export async function leave(db: D1Database, pageId: string, userId: string): Promise<void> {
  await run(db, sql`delete from presence where artifact_id = ${pageId} and user_id = ${userId}`);
}

/** The names of the others editing a page now. */
export const editingQuery = (pageId: string, except: string): Sql<{ name: string }> =>
  sql`select name from presence where artifact_id = ${pageId} and user_id != ${except}
    and at > ${new Date(Date.now() - FRESH_SECONDS * 1000).toISOString()} order by name`;

export const editing = async (db: D1Database, pageId: string, except: string): Promise<string[]> =>
  (await all(db, editingQuery(pageId, except))).map(({ name }) => name);

export const expirePresence = (now: Date): Sql[] => [sql`delete from presence where at <= ${daysBefore(now, 1)}`];
