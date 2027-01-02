/** The history of issues: every change leaves a line in it, and that of a new description keeps the old one. */
import { randomId } from "../core/encoding.ts";
import { all, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { type EventRow, ISSUES_BY_KEY, type IssueRow } from "./rows.ts";

/**
 * Whom the history names: a person, an agent by its computer, a person who writes through their computer (both ids), or
 * somebody on GitHub, of whom this site knows no more than a name.
 */
export interface Author {
  userId: string | null;
  deviceId: string | null;
  name: string;
}

export function authorOf({ actor }: Pick<Work, "actor">): Author {
  if (actor.type === "user") return { userId: actor.id, deviceId: null, name: actor.name };
  if (actor.type === "device") return { userId: null, deviceId: actor.id, name: actor.name };
  throw new Error(`No issue is changed by ${actor.type}.`);
}

/** Somebody on GitHub, whether GitHub itself tells of them or an agent does. */
export const onGitHub = ({ actor }: Pick<Work, "actor">, login = "GitHub"): Author => ({
  userId: null,
  deviceId: actor.type === "device" ? actor.id : null,
  name: login.slice(0, 100),
});

/** What all that is written down about an issue has in common: which issue it is, who does it, and when. */
export interface Stamp {
  readonly issueId: string;
  readonly by: Author;
  readonly at: string;
}

/** What can happen to an issue. How each of them reads is in screens/happened.ts. */
export type Happening =
  | "created"
  | "imported"
  | "title"
  | "body"
  | "boxes"
  | "state"
  | "priority"
  | "labels"
  | "milestone"
  | "branch"
  | "parent"
  | "link"
  | "unlink"
  | "ref"
  | "unref"
  | "pull"
  | "commit"
  | "comment_deleted"
  | "unanswered"
  | "waiting"
  | "settled"
  | "left_to_owner"
  | "reviewed"
  | "unreviewed"
  | "taken"
  | "receiver"
  | "accepted"
  | "unaccepted"
  | "returned"
  | "tries"
  | "tried"
  | "untried"
  | "sprint"
  | "put_by"
  | "doer";

const COLUMNS = sql`id, issue_id, at, actor_user, actor_device, actor_name, kind, detail`;

/** A line for the history of an issue. */
export const event = ({ issueId, by, at }: Stamp, kind: Happening, detail?: object): Sql =>
  sql`insert into issue_events (${COLUMNS}) values (${randomId()}, ${issueId}, ${at}, ${by.userId}, ${by.deviceId},
    ${by.name}, ${kind}, ${detail ? JSON.stringify(detail) : null})`;

/** One that names another issue. The database fills in its key, which a new issue has only once it is written. */
export const eventNaming = ({ issueId, by, at }: Stamp, other: string, kind: Happening, detail: object): Sql =>
  sql`insert into issue_events (${COLUMNS}) select ${randomId()}, ${issueId}, ${at}, ${by.userId}, ${by.deviceId},
    ${by.name}, ${kind}, json_set(${JSON.stringify(detail)}, '$.issue', t.key || '-' || i.number)
    from ${ISSUES_BY_KEY} where i.id = ${other}`;

/** When an agent did something: the person whose agent that is. */
export interface AgentOf {
  agent_of: string | null;
  agent_of_id: string | null;
}

export interface HistoryRow extends EventRow, AgentOf {}

/** The lines `e` of the history. What comes after it says which. */
export const HISTORY = sql`select e.*, u.name as agent_of, u.id as agent_of_id from issue_events e
  left join devices d on d.id = e.actor_device left join users u on u.id = d.user_id`;

export interface Rewrite {
  event: HistoryRow;
  before: string;
  after: string;
}

/** What the description of an issue said before somebody rewrote it, and after: until the next rewrite, or to this day. */
export async function rewriteOf(db: D1Database, issue: IssueRow, eventId: string): Promise<Rewrite | undefined> {
  const [event, next] = await all<HistoryRow>(
    db,
    sql`${HISTORY} where e.issue_id = ${issue.id} and e.kind = 'body'
        and (e.at, e.rowid) >= (select at, rowid from issue_events where id = ${eventId})
      order by e.at, e.rowid limit 2`,
  );
  if (event?.id !== eventId) return undefined;
  const was = ({ detail }: EventRow): string => JSON.parse(detail!).was;
  return { event, before: was(event), after: next ? was(next) : issue.body };
}
