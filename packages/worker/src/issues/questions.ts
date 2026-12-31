/**
 * What has to be decided: by whoever receives the issue, or by the owner alone (whose.ts). It is asked in a comment, and
 * each question is settled by itself. The issue's decision_at tells since when it waits, so that "waiting for you" cannot
 * go stale the way a label does.
 */
import { type IssueState, isClosed, STATE_NAMES } from "@codesk/shared";
import { isOwner } from "../access/access.ts";
import type { Role } from "../core/app.ts";
import { Refusal } from "../core/refusal.ts";
import { all, among, first, type Sql, sql } from "../core/sql.ts";
import { shortened } from "../core/text.ts";
import type { Work } from "../core/work.ts";
import { needComment } from "./issues.ts";
import { asOf, CLOSED, type CommentRow, type IssueRow, keyOf, OPEN_QUESTION } from "./rows.ts";
import { findComment } from "./store.ts";
import { canAnswer, isReceiver } from "./whose.ts";
import { changing, tell } from "./writing.ts";

export function checkOwner(role: Role): void {
  if (role !== "root") throw new Refusal(403, "not_owner", "Only the owner decides.");
}

/** Whether they are asked anything about the issue at all. */
export function checkAsked(work: Work, issue: IssueRow): void {
  if (isOwner(work.actor) || isReceiver(work, issue)) return;
  throw new Refusal(403, "not_asked", `Somebody else decides what ${keyOf(issue)} asks.`, { issue: keyOf(issue) });
}

/** The same of these questions. Without one, the issue waits for the owner. */
export function checkAnswers(work: Work, issue: IssueRow, questions: readonly CommentRow[]): void {
  checkAsked(work, issue);
  if (questions.length ? questions.every((one) => canAnswer(work, issue, one)) : isOwner(work.actor)) return;
  throw new Refusal(403, "for_owner", "Only the owner can decide this one.");
}

export const closedAsk = (issue: IssueRow, state: IssueState): Refusal =>
  new Refusal(
    400,
    "closed",
    `${keyOf(issue)} is ${STATE_NAMES[state]}, and a closed issue waits for no decision. Open it again first, or ask in another one.`,
    { issue: keyOf(issue), state },
  );

/** An open issue waits since its oldest question that is not settled. Without one, since `otherwise`. */
export const waitAgain = (issueId: string, otherwise: string | null = null): Sql =>
  sql`update issues set decision_at = case when state not in ${CLOSED} then coalesce((select min(c.created_at)
      from issue_comments c where c.issue_id = issues.id and ${OPEN_QUESTION}), ${otherwise}) end
    where id = ${issueId}`;

/** The same once a question is gone. An issue that the owner had put on top before it was asked stays there. */
export const waitWithout = ({ issue_id, created_at }: CommentRow): Sql =>
  sql`${waitAgain(issue_id)} and decision_at >= ${created_at}`;

/** The same once the owner takes an answer back: what it had settled is asked again. */
export const askAgain = ({ issue_id, created_at, reply_to }: CommentRow): Sql[] => [
  sql`update issue_comments set settled_at = null where issue_id = ${issue_id} and settled_at = ${created_at}`,
  // An answer that stands in no thread was to no question, but to an issue that waited without one.
  reply_to
    ? waitAgain(issue_id)
    : sql`update issues set decision_at = coalesce(decision_at, ${created_at})
        where id = ${issue_id} and state not in ${CLOSED}`,
];

export const openQuestions = (db: D1Database, issueId: string): Promise<CommentRow[]> =>
  all(
    db,
    sql`select c.* from issue_comments c where c.issue_id = ${issueId} and ${OPEN_QUESTION} order by c.created_at, c.n`,
  );

export const settle = (questions: CommentRow[], at: string): Sql =>
  sql`update issue_comments set settled_at = ${at} where id in ${among(questions.map(({ id }) => id))}`;

/** Names questions, in a few of their words. */
export const gist = (questions: CommentRow[]): string =>
  questions.map(({ id, body }) => `"${shortened(body, 80)}" (${id})`).join(", ");

/** What is answered. */
export interface Answered {
  /** The question, or a reply to it. Without one, the owner had put the issue on top themselves. */
  replyTo?: string;
  /** The question's text as it was read (IssueQuestion), so that an answer never falls on one that was rewritten. */
  asOf?: string;
}

/** The question that is answered, if there is one. */
export async function toSettle(db: D1Database, issue: IssueRow, { replyTo, asOf }: Answered): Promise<CommentRow[]> {
  if (replyTo) return [await questionFor(db, issue, replyTo, asOf)];
  const open = await openQuestions(db, issue.id);
  if (open.length)
    throw new Refusal(
      409,
      "which_question",
      `Say which question this is about (reply_to). ${keyOf(issue)} asks: ${gist(open)}.`,
    );
  if (!issue.decision_at)
    throw new Refusal(409, "nothing_asked", `${keyOf(issue)} waits for no decision (any more).`, {
      issue: keyOf(issue),
    });
  return [];
}

async function questionFor(db: D1Database, issue: IssueRow, id: string, read?: string): Promise<CommentRow> {
  const named = await needComment(db, issue, id);
  // What replies to a question is about that question.
  const question = (!named.asks && named.reply_to && (await findComment(db, issue.id, named.reply_to))) || named;
  if (!question.asks)
    throw new Refusal(
      400,
      "no_question",
      "That comment asks nothing. Reply to it without deciding, or name the question.",
    );
  if (question.settled_at)
    throw new Refusal(409, "settled", "That question is settled already. Read what was decided first.", {
      issue: keyOf(issue),
      decided: await decidedOn(db, question),
    });
  if (read !== undefined && read !== asOf(question))
    throw new Refusal(
      409,
      "question_changed",
      "The question was changed after you read it. Read it again before you decide.",
    );
  return question;
}

/** What settled a question: the answer is of the same moment. None, if somebody found that there was nothing to decide. */
const decidedOn = async (db: D1Database, { issue_id, settled_at }: CommentRow): Promise<string | null> =>
  (
    await first<{ body: string }>(
      db,
      sql`select body from issue_comments where issue_id = ${issue_id} and created_at = ${settled_at} and asks = 0
      order by n limit 1`,
    )
  )?.body ?? null;

/** Takes a question off the list of whoever is asked, or an issue that the owner put on theirs, without an answer. */
export const nothingToDecide = (work: Work, issue: IssueRow, answered: Answered): Promise<void> =>
  changing(work, issue, async (change) => {
    checkAsked(work, change.issue);
    if (isClosed(change.issue.state)) throw closedAsk(change.issue, change.issue.state);
    const settled = await toSettle(work.db, change.issue, answered);
    checkAnswers(work, change.issue, settled);
    change.statements.push(settle(settled, change.at), waitAgain(issue.id));
    tell(change, "settled", {});
  });

/** Whoever receives the issue leaves a question to the owner. */
export const leaveToOwner = (work: Work, issue: IssueRow, id: string): Promise<void> =>
  changing(work, issue, async (change) => {
    checkAsked(work, change.issue);
    const question = await questionFor(work.db, change.issue, id);
    checkAnswers(work, change.issue, [question]);
    if (question.for_owner || !change.issue.receiver) return;
    change.statements.push(sql`update issue_comments set for_owner = 1 where id = ${question.id}`);
    tell(change, "left_to_owner", {});
  });
