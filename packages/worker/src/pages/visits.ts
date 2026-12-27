import { visibleTo } from "../access/access.ts";
import { daysBefore } from "../core/days.ts";
import { run, type Sql, sql } from "../core/sql.ts";
import { personOf, type Reader } from "../core/work.ts";

// The pages that somebody opened, so that they can go on where they stopped. Nobody else is told.

const DAYS_REMEMBERED = 90;

export const visited = (db: D1Database, userId: string, pageId: string, now: string): Promise<number> =>
  run(
    db,
    sql`insert into visits (user_id, artifact_id, at) values (${userId}, ${pageId}, ${now})
      on conflict (user_id, artifact_id) do update set at = excluded.at`,
  );

export interface OpenedPage {
  id: string;
  title: string;
  project: string | null;
  at: string;
}

/** The pages that whoever looks opened last. */
export const openedQuery = ({ actor }: Reader, limit: number): Sql<OpenedPage> =>
  sql`select a.id, a.title, a.project, v.at from visits v join artifacts a on a.id = v.artifact_id
    where v.user_id = ${personOf(actor)} and a.deleted_at is null and ${visibleTo(actor)}
    order by v.at desc limit ${limit}`;

export const expireVisits = (now: Date): Sql[] => [
  sql`delete from visits where at <= ${daysBefore(now, DAYS_REMEMBERED)}
    or artifact_id not in (select id from artifacts)`,
];
