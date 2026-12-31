/** What the table of 0038_alarms.sql holds. In all of these an alarm is `a`, and its issue `i`. */
import type { Alarm } from "../core/app.ts";
import { first, type Sql, sql } from "../core/sql.ts";
import { NOT_BEGUN, OPEN, OPEN_QUESTION } from "../issues/rows.ts";
import { WAITS_FOR_OWNER } from "../issues/whose.ts";

/** An alarm that was made again keeps its time. */
export const raise = (issueId: string, since: string, { watched = false } = {}): Sql =>
  sql`insert into alarms (issue_id, since, watched) values (${issueId}, ${since}, ${watched ? 1 : 0})
    on conflict (issue_id) do update set watched = max(watched, excluded.watched)`;

export const lower = (issueId: string): Sql => sql`delete from alarms where issue_id = ${issueId}`;

/** Whether an issue is one; also of one that is closed, which is one again when it is opened. */
export const alarmOf = (db: D1Database, issueId: string): Promise<{ watched: number } | undefined> =>
  first(db, sql`select watched from alarms where issue_id = ${issueId}`);

/** Those that go on. "cross join" keeps D1 to this order: there are few alarms, and many issues. */
const GOING = sql`alarms a cross join issues i on i.id = a.issue_id cross join issue_trackers t on t.project = i.project
  where i.deleted_at is null and i.state in ${OPEN}`;
/** What waits for the owner comes first, then what has gone on longest. */
const FIRST = sql`order by waits desc, a.since, a.issue_id`;

/** For the line that every screen of the owner `u` has. */
export const ALARMS = sql`case when u.role = 'root' then (select json_group_array(json_object('key', key, 'title', title,
    'waits', waits)) from (select t.key || '-' || i.number as key, i.title, ${WAITS_FOR_OWNER} as waits from ${GOING} ${FIRST}))
  end`;

export interface AlarmRow extends Alarm {
  project: string;
  since: string;
  /** The first of the questions that wait for an answer. */
  asks: string | null;
  /** 1: somebody works on it. */
  begun: number;
}

/** For home, where they stand in full. */
export const alarmsQuery = (limit: number): Sql<AlarmRow> =>
  sql`select t.key || '-' || i.number as key, i.title, i.project, a.since, ${WAITS_FOR_OWNER} as waits,
      (select c.body from issue_comments c where c.issue_id = i.id and ${OPEN_QUESTION} order by c.created_at, c.n limit 1) as asks,
      i.state not in ${NOT_BEGUN} as begun
    from ${GOING} ${FIRST} limit ${limit}`;
