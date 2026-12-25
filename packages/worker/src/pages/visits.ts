import { daysBefore } from "../core/days.ts";
import { run, type Sql, sql } from "../core/sql.ts";

// The pages that somebody opened, so that the screen of a project goes on where they stopped. Nobody else is told.

const DAYS_REMEMBERED = 90;

export const visited = (db: D1Database, userId: string, pageId: string, now: string): Promise<number> =>
  run(
    db,
    sql`insert into visits (user_id, artifact_id, at) values (${userId}, ${pageId}, ${now})
      on conflict (user_id, artifact_id) do update set at = excluded.at`,
  );

export const expireVisits = (now: Date): Sql[] => [
  sql`delete from visits where at <= ${daysBefore(now, DAYS_REMEMBERED)}
    or artifact_id not in (select id from artifacts)`,
];
