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

/** What can happen to an issue. How each of them reads is in words.tsx (happened). */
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
  | "settled";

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

export interface Rewrite {
  by: string;
  at: string;
  before: string;
  after: string;
}

/** What the description of an issue said before somebody rewrote it, and after: until the next rewrite, or to this day. */
export async function rewriteOf(db: D1Database, issue: IssueRow, eventId: string): Promise<Rewrite | undefined> {
  const [rewrite, next] = await all<EventRow>(
    db,
    sql`select * from issue_events where issue_id = ${issue.id} and kind = 'body'
        and (at, rowid) >= (select at, rowid from issue_events where id = ${eventId})
      order by at, rowid limit 2`,
  );
  if (rewrite?.id !== eventId) return undefined;
  const was = ({ detail }: EventRow): string => JSON.parse(detail!).was;
  return { by: rewrite.actor_name, at: rewrite.at, before: was(rewrite), after: next ? was(next) : issue.body };
}
