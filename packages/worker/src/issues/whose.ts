/**
 * Whom an issue waits for. What is asked goes to whoever receives it (receiving.ts): they know what it is to become. But
 * what only the owner can decide is asked of the owner (`for_owner`), and so is whatever waits without a question.
 *
 * The owner can answer everything all the same. Only their lists leave to somebody else what is asked of them.
 */
import { isOwner, isOwnerInPerson, projectVisibleTo, whoSeesProject } from "../access/access.ts";
import { type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader } from "../core/work.ts";
import { type CommentRow, type IssueRow, OPEN, OPEN_QUESTION } from "./rows.ts";

/** Whether whoever asks is the one who receives it. */
export const isReceiver = ({ actor }: Pick<Reader, "actor">, { receiver }: Pick<IssueRow, "receiver">): boolean =>
  receiver === null ? isOwnerInPerson(actor) : actor.type === "user" && actor.id === receiver;

/** Whether they can answer a question about it. */
export const canAnswer = (
  { actor }: Pick<Reader, "actor">,
  issue: Pick<IssueRow, "receiver">,
  { for_owner }: Pick<CommentRow, "for_owner">,
): boolean => isOwner(actor) || (!for_owner && isReceiver({ actor }, issue));

/** The issue `i` has such an open question. */
const asks = (such: Sql): Sql =>
  sql`exists (select 1 from issue_comments c where c.issue_id = i.id and ${OPEN_QUESTION} and ${such})`;
const FOR_THEM = asks(sql`c.for_owner = 0`);
/** That the issue `i`, which waits, does so for the owner. */
const FOR_OWNER = sql`(i.receiver is null or ${asks(sql`c.for_owner = 1`)} or not ${FOR_THEM})`;

/** The issue `i`, which is open, waits for the owner: for an answer, or to be received. */
export const WAITS_FOR_OWNER = sql`((i.decision_at is not null and ${FOR_OWNER})
  or (i.state = 'in_review' and i.accepted_at is null and i.receiver is null))`;

/** The issue `i` of a query waits for an answer of whoever asks. Agents act for everybody. */
export function waitsFor(actor: Actor): Sql {
  if (isOwnerInPerson(actor)) return sql`(i.decision_at is not null and ${FOR_OWNER})`;
  if (actor.type === "user") return sql`(i.decision_at is not null and i.receiver = ${actor.id} and ${FOR_THEM})`;
  return sql`(i.decision_at is not null)`;
}

/** Of the open questions `c` of the issue `i`, those that whoever asks is to answer. */
export function askedOf(actor: Actor): Sql {
  if (isOwnerInPerson(actor)) return sql`(i.receiver is null or c.for_owner = 1)`;
  if (actor.type === "user") return sql`(i.receiver = ${actor.id} and c.for_owner = 0)`;
  return sql`true`;
}

/** Whoever asks is to receive the issue `i` of a query, which is in review. */
export const isTheirs = (actor: Actor): Sql =>
  sql`(case when i.receiver is null then ${isOwnerInPerson(actor) ? 1 : 0} else i.receiver is ${actor.type === "user" ? actor.id : null} end)`;

/**
 * How many issues wait for the person `u` of a query, for an answer or to be received. Each half has an index of its own:
 * this is asked for every screen. The "+" keeps D1 to those. To leave out what is in both, it would read the issues in the
 * order of their ids, which is every issue of the site.
 */
export const WAITING = sql`(select count(*) from (
    select +i.id from issues i where i.decision_at is not null and i.deleted_at is null and i.state in ${OPEN}
      and case when u.role = 'root' then ${FOR_OWNER} else i.receiver = u.id and ${FOR_THEM} and ${whoSeesProject(sql`i.project`)} end
    union select +i.id from issues i where i.state = 'in_review' and i.accepted_at is null and i.deleted_at is null
      and i.receiver is (case when u.role <> 'root' then u.id end) and ${whoSeesProject(sql`i.project`)}))`;

/** What whoever asks is to receive, by project. */
export interface ToReceiveIn {
  project: string;
  n: number;
}
const toReceive = (actor: Actor): Sql =>
  sql`i.state = 'in_review' and i.accepted_at is null and i.deleted_at is null
    and i.receiver is ${isOwner(actor) || actor.type !== "user" ? null : actor.id} and ${projectVisibleTo(actor, sql`i.project`)}`;
export const toReceiveByProject = ({ actor }: Pick<Reader, "actor">): Sql<ToReceiveIn> =>
  sql`select i.project, count(*) as n from issues i where ${toReceive(actor)} group by i.project order by n desc, i.project`;

/** How many issues wait for whoever asks, by project: for an answer or to be received. */
export const waitingByProject = (actor: Actor): Sql<{ project: string; waiting: number }> =>
  sql`select project, count(*) as waiting from (
      select +i.id, i.project from issues i where ${waitsFor(actor)} and i.deleted_at is null and i.state in ${OPEN}
      union select +i.id, i.project from issues i where ${toReceive(actor)})
    group by project`;

/** Of the issue `i` of a query: how much there is that only a person can tell of it, and nobody has tried yet (tries.ts). */
export const LEFT_TO_TRY = sql`(select count(*) from issue_tries y where y.issue_id = i.id and y.result is null)`;
