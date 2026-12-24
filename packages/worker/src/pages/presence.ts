import { all, run, sql, statement } from "../core/sql.ts";

/** Who is editing a page right now: open editors say so every BEAT_SECONDS. */
export const BEAT_SECONDS = 20;
const FRESH_SECONDS = 60;

export async function beat(db: D1Database, artifactId: string, user: { userId: string; name: string }): Promise<void> {
  await run(
    db,
    sql`insert into presence (artifact_id, user_id, name, at)
      values (${artifactId}, ${user.userId}, ${user.name}, ${new Date().toISOString()})
      on conflict (artifact_id, user_id) do update set name = excluded.name, at = excluded.at`,
  );
}

export async function leave(db: D1Database, artifactId: string, userId: string): Promise<void> {
  await run(db, sql`delete from presence where artifact_id = ${artifactId} and user_id = ${userId}`);
}

/** The names of the others editing a page now. */
export async function editing(db: D1Database, artifactId: string, except: string): Promise<string[]> {
  const since = new Date(Date.now() - FRESH_SECONDS * 1000).toISOString();
  const others = await all<{ name: string }>(
    db,
    sql`select name from presence where artifact_id = ${artifactId} and user_id != ${except} and at > ${since}
      order by name`,
  );
  return others.map((other) => other.name);
}

export const presenceCleanup = (db: D1Database, now: Date): D1PreparedStatement =>
  statement(db, sql`delete from presence where at <= ${new Date(now.getTime() - 864e5).toISOString()}`);
