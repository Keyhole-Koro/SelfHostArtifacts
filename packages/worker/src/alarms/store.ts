/** What the table of 0038_alarms.sql holds. In all of these an alarm is `a`, and its issue `i`. */
import { issueRef } from "@codesk/shared";
import type { Alarm } from "../core/app.ts";
import { all, first, type Sql, sql } from "../core/sql.ts";
import { issuesNamed, NOT_BEGUN, OPEN, OPEN_QUESTION } from "../issues/rows.ts";
import { WAITS_FOR_OWNER } from "../issues/whose.ts";

/** An alarm that was made again keeps its time. `told`: whoever makes it knows of it, and need not hear it ring. */
export const raise = (issueId: string, since: string, { watched = false, told = false } = {}): Sql =>
  sql`insert into alarms (issue_id, since, watched, told)
    values (${issueId}, ${since}, ${watched ? 1 : 0}, ${told ? since : null})
    on conflict (issue_id) do update set watched = max(watched, excluded.watched)`;

export const lower = (issueId: string): Sql => sql`delete from alarms where issue_id = ${issueId}`;

/** Whether an issue is one; also of one that is closed, which is one again when it is opened. */
export const alarmOf = (db: D1Database, issueId: string): Promise<{ watched: number } | undefined> =>
  first(db, sql`select watched from alarms where issue_id = ${issueId}`);

/** Those that go on. "cross join" keeps D1 to this order: there are few alarms, and many issues. */
const GOING = sql`alarms a cross join issues i on i.id = a.issue_id cross join issue_trackers t on t.project = i.project
  where i.deleted_at is null and i.state in ${OPEN}`;
const firstAsked = (column: Sql): Sql => sql`(select ${column} from issue_comments c where c.issue_id = i.id
  and ${OPEN_QUESTION} order by c.created_at, c.n limit 1)`;
const ASKS = firstAsked(sql`c.body`);
/** What the runs said last of how far it is (issues/runs.ts). */
const lastStep = (column: Sql): Sql => sql`(select ${column} from issue_runs r where r.issue_id = i.id
  and r.step is not null and r.over_at is null order by r.step_n desc limit 1)`;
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
  /** How far it is, as the check says that has found it, and the address of the pull request that it is about. */
  step: string | null;
  pull: string | null;
  /** 1: that step is what the owner is asked, so that the pull request is where they go. */
  at_pull: number;
  /** The owner wants to hear nothing of it before. */
  quiet_until: string | null;
  /** 1: a browser of an owner rings for it. */
  heard: number;
}

/** For home, where they stand in full. */
export const alarmsQuery = (limit: number): Sql<AlarmRow> =>
  sql`select t.key || '-' || i.number as key, i.title, i.project, a.since, ${WAITS_FOR_OWNER} as waits,
      ${ASKS} as asks, a.quiet_until, i.state not in ${NOT_BEGUN} as begun,
      ${lastStep(sql`r.step`)} as step, ${lastStep(sql`r.pull`)} as pull,
      coalesce(${lastStep(sql`r.asks`)} = ${firstAsked(sql`c.id`)}, 0) as at_pull,
      exists (select 1 from bells b join users o on o.id = b.user_id where o.role = 'root') as heard
    from ${GOING} ${FIRST} limit ${limit}`;

/** What is known of an alarm to say whether it rings now (ring.ts). */
export interface RingRow extends Pick<AlarmRow, "key" | "title" | "project" | "since" | "waits" | "asks"> {
  issue_id: string;
  /** When the newest thing about it happened that is worth a ring: that it was found, asked, or handed over. */
  newest: string;
  told: string | null;
  rang_at: string | null;
  times: number;
  seen_at: string | null;
  quiet_until: string | null;
}

export const ringing = (db: D1Database): Promise<RingRow[]> =>
  all(
    db,
    sql`select a.*, t.key || '-' || i.number as key, i.title, i.project, ${WAITS_FOR_OWNER} as waits, ${ASKS} as asks,
      max(a.since, case when not ${WAITS_FOR_OWNER} then '' when i.decision_at is null then coalesce((
          select max(e.at) from issue_events e where e.issue_id = i.id and e.kind = 'state'), '')
        else coalesce((select max(c.created_at) from issue_comments c where c.issue_id = i.id and ${OPEN_QUESTION}),
          i.decision_at) end) as newest
      from ${GOING} ${FIRST}`,
  );

export const hasRung = ({ issue_id, newest, told, times }: RingRow, now: string): Sql =>
  sql`update alarms set told = ${newest}, rang_at = ${now}, times = ${newest === told ? times + 1 : 1}
    where issue_id = ${issue_id}`;

/** The owner has these before their eyes. Writes nothing when they had them already since they rang. */
export const seen = (keys: readonly string[], now: string): Sql =>
  sql`update alarms set seen_at = ${now} where rang_at is not null and coalesce(seen_at, '') < rang_at
    and issue_id in (select i.id from ${issuesNamed(keys.map((key) => issueRef(key)!))})`;

export const hush = (issueId: string, until: string): Sql =>
  sql`update alarms set quiet_until = ${until} where issue_id = ${issueId}`;
