/** What is said on an issue: comments, the questions among them, and what the owner decided. */
import { type IssueCommentEdit, type IssueCommentInput, isAChoice, isClosed, NO_CHOICE } from "@codesk/shared";
import type { Role } from "../core/app.ts";
import { audit } from "../core/audit.ts";
import { randomId } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { batch, first, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { authorOf, type Stamp } from "./history.ts";
import { needComment } from "./issues.ts";
import {
  type Answered,
  askAgain,
  checkAnswers,
  checkAsked,
  checkOwner,
  closedAsk,
  openQuestions,
  settle,
  toSettle,
  waitAgain,
  waitWithout,
} from "./questions.ts";
import { followText } from "./refs.ts";
import { type CommentRow, choicesOf, type IssueRow, keyOf } from "./rows.ts";
import { indexComment, unindexComment } from "./search.ts";
import { asUntried, putBack } from "./states.ts";
import { findComment } from "./store.ts";
import { changing, tell } from "./writing.ts";

interface NewComment {
  id: string;
  body: string;
  /** The first comment of the thread that it stands in. */
  thread?: string;
  asks?: Choosing;
  answers?: boolean;
  reports?: boolean;
  checked?: string | undefined;
}

/** What one can pick from, which of it whoever asks would take, and whether only the owner can decide it. */
type Choosing = Pick<IssueCommentInput, "choices" | "recommended" | "for_owner">;

/** The same as a row keeps it. */
const picks = ({
  choices,
  recommended,
  for_owner,
}: Choosing = {}): Pick<CommentRow, "choices" | "recommended" | "for_owner"> => ({
  choices: choices?.length ? JSON.stringify(choices) : null,
  recommended: recommended ?? null,
  for_owner: for_owner ? 1 : 0,
});

const newComment = (origins: readonly string[], { issueId, by, at }: Stamp, comment: NewComment): Sql[] => {
  const { id, body, thread, asks, answers, reports, checked } = comment;
  const { choices, recommended, for_owner } = picks(asks);
  return [
    sql`insert into issue_comments (id, issue_id, reply_to, author_user, author_device, author_name, body, asks, choices,
        recommended, for_owner, answers, reports, checked, created_at)
      values (${id}, ${issueId}, ${thread ?? null}, ${by.userId}, ${by.deviceId}, ${by.name}, ${body}, ${asks ? 1 : 0},
        ${choices}, ${recommended}, ${for_owner}, ${answers ? 1 : 0}, ${reports ? 1 : 0}, ${checked ?? null}, ${at})`,
    ...indexComment(id),
    ...followText(origins, { issueId, at }, "", body),
  ];
};

/** A question, as a part of a change that lets the issue wait for the answer. */
export const question = (
  origins: readonly string[],
  stamp: Stamp,
  body: string,
  asks: Choosing,
  id = randomId(),
): Sql[] => newComment(origins, stamp, { id, body, asks });

/** Something said, as a part of a larger change. */
export const remark = (origins: readonly string[], stamp: Stamp, body: string, id = randomId()): Sql[] =>
  newComment(origins, stamp, { id, body });

/**
 * What an agent says that it has made, for whoever receives the issue (receiving.ts), as a part of a larger change.
 * `checked`: who else has looked at it, and what came of that.
 */
export const handOver = (origins: readonly string[], stamp: Stamp, body: string, checked?: string): Sql[] =>
  newComment(origins, stamp, { id: randomId(), body, reports: true, checked });

/** A reply to a reply stands with it under the comment that both are about. */
const threadOf = ({ reply_to, id }: CommentRow): string => reply_to ?? id;

/** Says something beside whatever else happens to the issue: it does not wait for its turn among the changes. */
export async function addComment(
  work: Work,
  issue: IssueRow,
  { body, replyTo }: { body: string; replyTo?: string },
  by = authorOf(work),
): Promise<string> {
  const { db, config } = work;
  const [id, at] = [randomId(), new Date().toISOString()];
  const thread = replyTo ? threadOf(await needComment(db, issue, replyTo)) : undefined;
  await batch(db, [
    sql`update issues set updated_at = ${at} where id = ${issue.id}`,
    ...newComment(config.origins, { issueId: issue.id, by, at }, { id, body, thread }),
  ]);
  return id;
}

/** Asks for a decision, of whoever receives the issue or of the owner alone (whose.ts). */
async function ask(
  work: Work,
  issue: IssueRow,
  { body, replyTo, ...asks }: { body: string; replyTo?: string } & Choosing,
): Promise<string> {
  const id = randomId();
  await changing(work, issue, async (change) => {
    const { issue, fields, statements, at } = change;
    if (isClosed(issue.state)) throw closedAsk(issue, issue.state);
    const thread = replyTo ? threadOf(await needComment(work.db, issue, replyTo)) : undefined;
    fields.decision_at = issue.decision_at ?? at;
    statements.push(...newComment(work.config.origins, change, { id, body, thread, asks }));
  });
  return id;
}

/** Settles a question. `told`: an agent writes down what the owner decided elsewhere; without a question, all are settled. */
export async function answer(
  work: Work,
  issue: IssueRow,
  { body, told, ...answered }: Answered & { body: string; told?: boolean },
  by = authorOf(work),
): Promise<string> {
  const { db, config } = work;
  const id = randomId();
  await changing(work, issue, async (change) => {
    const { issue, statements, at } = change;
    if (!told) checkAsked(work, issue);
    if (!told && isClosed(issue.state)) throw closedAsk(issue, issue.state);
    const all = told && !answered.replyTo;
    const settled = all ? await openQuestions(db, issue.id) : await toSettle(db, issue, answered);
    if (!told) checkAnswers(work, issue, settled);
    const thread = all || !settled[0] ? undefined : threadOf(settled[0]);
    statements.push(
      ...newComment(config.origins, { ...change, by }, { id, body, thread, answers: !told }),
      settle(settled, at),
      waitAgain(issue.id),
    );
  });
  return id;
}

/** What a computer sends: an agent says it, or (`as_me`) the person whose computer it is. */
export async function commentFromComputer(work: Work, issue: IssueRow, input: IssueCommentInput): Promise<string> {
  const { body, reply_to: replyTo, as_of: asOf, choices, recommended, for_owner, as_me, decides, settles } = input;
  if (input.ask && settles) throw new Refusal(400, "bad_request", "A comment asks or settles, not both.");
  if (decides && !as_me)
    throw new Refusal(
      400,
      "bad_request",
      "Only the owner decides. To record what they decided elsewhere, send settles.",
    );
  const agent = authorOf(work);
  const person = as_me ? await personOf(work.db, agent.deviceId) : undefined;
  if (person && input.ask)
    throw new Refusal(400, "bad_request", "A question for the owner is asked by an agent, not by a person.");
  if (input.ask) return ask(work, issue, { body, replyTo, choices, recommended, for_owner });
  const by = person ? { ...agent, userId: person.id, name: person.name } : agent;
  if (!decides && !settles) return addComment(work, issue, { body, replyTo }, by);
  if (!person || !decides) return answer(work, issue, { body, replyTo, asOf, told: true }, by);
  checkOwner(person.role);
  const id = await answer(work, issue, { body, replyTo, asOf }, by);
  // Through a computer one cannot tell the person from an agent on it for sure, so the log keeps who it came from.
  await audit(work, "issue.decide", { type: "issue", id: keyOf(issue) });
  return id;
}

/** The person whose computer it is. */
async function personOf(db: D1Database, deviceId: string | null): Promise<{ id: string; name: string; role: Role }> {
  const person = await first<{ id: string; name: string; role: Role }>(
    db,
    sql`select u.id, u.name, u.role from devices d join users u on u.id = d.user_id where d.id = ${deviceId}`,
  );
  if (person) return person;
  throw new Refusal(400, "nobody", "This computer belongs to nobody, so nobody can write through it. Pair it again.");
}

/** Whoever acts wrote it: a person, wherever they did, or an agent on the computer that asks. */
export const wrote = ({ actor }: Pick<Work, "actor">, { author_user, author_device }: CommentRow): boolean =>
  actor.type === "device"
    ? author_user === null && author_device === actor.id
    : actor.type === "user" && author_user === actor.id;

export function checkWriter(work: Work, comment: CommentRow): void {
  if (!wrote(work, comment)) throw new Refusal(403, "not_yours", "Only who wrote a comment can change it.");
}

/** Changes what a comment says, and what a question lets one pick from. One that was decided stays as it was then. */
export const editComment = (
  work: Work,
  issue: IssueRow,
  id: string,
  { body, choices, recommended, for_owner }: IssueCommentEdit,
): Promise<void> =>
  changing(work, issue, async (change) => {
    const comment = await findComment(work.db, issue.id, id);
    if (!comment) throw new Refusal(404, "not_found", `${keyOf(issue)} has no such comment (any more).`);
    if (comment.settled_at)
      throw new Refusal(409, "settled", "That question was decided as it is. Ask another one instead of changing it.");
    if ((choices || recommended || for_owner) && !comment.asks)
      throw new Refusal(
        400,
        "no_question",
        "That comment asks nothing, so there is nothing to choose. Ask in a new one.",
      );
    const there = { choices: choicesOf(comment), recommended: comment.recommended ?? undefined };
    // Other choices come with what is recommended of them.
    const asks = choices ? { choices, recommended } : { ...there, ...(recommended && { recommended }) };
    if (!isAChoice(asks)) {
      const has = there.choices.map((choice) => JSON.stringify(choice)).join(", ");
      throw new Refusal(400, "bad_request", `${NO_CHOICE}. The question has ${has || "none yet: send them with it"}.`);
    }
    const now = { body: body ?? comment.body, ...picks({ ...asks, for_owner: for_owner ?? comment.for_owner === 1 }) };
    if (Object.entries(now).every(([field, value]) => comment[field as keyof typeof now] === value)) return;
    change.statements.push(
      sql`update issue_comments set body = ${now.body}, choices = ${now.choices}, recommended = ${now.recommended},
          for_owner = ${now.for_owner}, edited_at = ${change.at}
        where id = ${id}`,
      ...indexComment(id),
      ...followText(work.config.origins, change, comment.body, now.body),
    );
  });

/**
 * Deletes a comment; the replies to it stay, as comments of their own. A question that is gone waits for nobody, and one
 * whose answer is gone waits again. An issue that went back with this alone is where it was, if nothing has happened on it
 * since (tries.ts). `ifLast`: only as long as nothing has.
 */
export const deleteComment = (work: Work, issue: IssueRow, id: string, { ifLast = false } = {}): Promise<void> =>
  changing(work, issue, async (change) => {
    const comment = await findComment(work.db, issue.id, id);
    if (!comment) return;
    if (ifLast && change.issue.updated_at !== comment.created_at)
      throw new Refusal(409, "gone_on", `Something has happened on ${keyOf(issue)} since. Read it first.`, {
        issue: keyOf(issue),
      });
    const sent = await first<{ was: string; tried_at: string }>(
      work.db,
      sql`select was, tried_at from issue_tries where issue_id = ${issue.id} and comment_id = ${id} and was is not null`,
    );
    if (sent?.tried_at === change.issue.updated_at) putBack(change, sent.was);
    change.statements.push(
      ...withoutComment(work.config.origins, change, comment),
      ...(comment.asks && !comment.settled_at ? [waitWithout(comment)] : []),
      ...(comment.answers ? askAgain(comment) : []),
    );
    // Who does it is told anyway.
    const author = wrote(work, comment) ? undefined : comment.author_name;
    tell(change, comment.answers ? "unanswered" : "comment_deleted", { author });
  });

/** That a comment is gone, as a part of a larger change. What was not right by it, nobody has said any more (tries.ts). */
export const withoutComment = (
  origins: readonly string[],
  stamp: Omit<Stamp, "by">,
  { id, body }: CommentRow,
): Sql[] => [
  unindexComment(id),
  sql`update issue_comments set reply_to = null where reply_to = ${id}`,
  asUntried(sql`issue_id = ${stamp.issueId} and comment_id = ${id}`),
  sql`delete from issue_comments where id = ${id}`,
  ...followText(origins, stamp, body, ""),
];
