/**
 * What only a person can tell of what was made: how it is in their hand, on their phone. The agent that hands it over names
 * it (`tries`), and whoever receives the issue tries it and says that it is right, or what is not.
 *
 * It waits for them as long as what was made is there to be tried, which is also when the issue is done: that something was
 * merged tells nothing of a phone. That it waits holds nothing up, so it is not among what the numbers at a project count
 * (whose.ts); the project has a place of its own for it (screens/tries.ts).
 *
 * As with what is received, only they themselves say how it was, on a screen: an agent that could would try its own work.
 */
import { type IssueState, type IssueUpdate, MAX_ISSUE_TRIES, STATE_NAMES } from "@codesk/shared";
import { projectVisibleTo } from "../access/access.ts";
import { randomId } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { all, first, type Sql, sql } from "../core/sql.ts";
import type { Reader, Work } from "../core/work.ts";
import { firstLine } from "../render/markdown.ts";
import { remark, withoutComment } from "./comments.ts";
import { waitAgain } from "./questions.ts";
import { checkReceiver, handBack } from "./receiving.ts";
import { type IssueRow, keyOf } from "./rows.ts";
import { asUntried, isMade, MADE, putBack, standingOf } from "./states.ts";
import { findComment } from "./store.ts";
import { isTheirs } from "./whose.ts";
import { type Change, changing, tell } from "./writing.ts";

export interface TryRow {
  id: string;
  issue_id: string;
  place: number;
  title: string;
  expect: string;
  device: string | null;
  url: string | null;
  created_at: string;
  /** Null: nobody has tried it yet. */
  result: "good" | "bad" | null;
  tried_at: string | null;
  tried_by: string | null;
  /** The comment that says what is not right. */
  comment_id: string | null;
  /** How the issue stood until it went back with that (standingOf). Null: it did not. */
  was: string | null;
}

/** What there is to try of an issue, in the order in which they do, and who has. */
export const triesQuery = (issueId: string): Sql<TryRow & { by: string | null }> =>
  sql`select y.*, u.name as "by" from issue_tries y left join users u on u.id = y.tried_by
    where y.issue_id = ${issueId} order by y.place, y.id`;

// --- What an agent names ---

/** What makes it the same thing to try: all that somebody is told of it. */
const said = ({ title, expect, device, url }: { [K in "title" | "expect" | "device" | "url"]?: string | null }) =>
  JSON.stringify([title, expect, device ?? null, url ?? null]);

/**
 * Names all that there is to try. What was there in the same words stays as it is, with what was said of it, and what is not
 * named any more is gone. But what was not right stays until it was made again (tryAnew): a merge would end the issue with
 * nobody left to mend that.
 */
export async function changeTries(
  db: D1Database,
  change: Change,
  { tries, report }: IssueUpdate,
  state: IssueState,
): Promise<void> {
  if (!tries) return;
  const { issueId, issue, statements, at } = change;
  if (tries.length && !isMade(state))
    throw new Refusal(
      400,
      "not_in_review",
      `${keyOf(issue)} is ${STATE_NAMES[state]}, so there is nothing to try yet. Name it with the report, when you hand over what you have made.`,
    );
  const had = await all(db, triesQuery(issueId));
  const asked = new Set(tries.map(said));
  const kept = new Map(had.filter((one) => asked.has(said(one))).map((one) => [said(one), one]));
  const gone = had.filter((one) => kept.get(said(one)) !== one);
  const come = tries.filter((one) => !kept.has(said(one)));
  const isHandedOver = report !== undefined || (isMade(state) && !isMade(issue.state));
  const wrong = gone.find(({ result }) => result === "bad");
  if (wrong && !isHandedOver)
    throw new Refusal(
      409,
      "not_right",
      `“${wrong.title}” was not right, so it stays as it is until that is mended. Name what there is to try then with the report. Nothing was changed.`,
    );
  for (const { id } of gone) statements.push(sql`delete from issue_tries where id = ${id}`);
  for (const [place, one] of tries.entries()) {
    const there = kept.get(said(one));
    if (!there)
      statements.push(
        sql`insert into issue_tries (id, issue_id, place, title, expect, device, url, created_at)
          values (${randomId()}, ${issueId}, ${place}, ${one.title}, ${one.expect}, ${one.device ?? null},
            ${one.url ?? null}, ${at})`,
      );
    else if (there.place !== place)
      statements.push(sql`update issue_tries set place = ${place} where id = ${there.id}`);
  }
  const off = gone.filter(({ title, result }) => !result && !come.some((one) => one.title === title));
  if (come.length || off.length)
    tell(change, "tries", { added: come.map(({ title }) => title), removed: off.map(({ title }) => title) });
}

// --- What they say of it ---

/** Finds it, for somebody who may say how it was. */
async function needTry(work: Work, issue: IssueRow, id: string): Promise<TryRow> {
  checkReceiver(work, issue);
  const one = await first<TryRow>(work.db, sql`select * from issue_tries where id = ${id} and issue_id = ${issue.id}`);
  if (one) return one;
  throw new Refusal(404, "no_try", `${keyOf(issue)} does not have that to try (any more).`, { issue: keyOf(issue) });
}

/** They have received it: nobody gives it back any more, and it may be merged at any moment. */
const isReceived = ({ state, accepted_at }: Pick<IssueRow, "state" | "accepted_at">): boolean =>
  state === "done" || accepted_at !== null;

/** What was tried, as the first line of what was not right: whoever reads that has nothing else beside it. */
const quoted = ({ device, title }: TryRow): string => `> ${device ? `${device}: ` : ""}${title}`;
/** What they wrote, without that line, and the beginning of it. */
export const wordsOfWrong = (comment: string): string => comment.replace(/^> .*\n+/, "");
export const beginningOfWrong = (comment: string): string => firstLine(wordsOfWrong(comment), 120);

/** What has come of it: it is right; it is not, and the issue is still in review; or the issue went back with that. */
export type Tried = "right" | "wrong" | "returned";
interface Answer {
  is: Tried;
  /** What they have written. */
  comment: string | null;
}

/**
 * They have tried it. `wrong`: what is not right, which is a comment like any other and reaches who works on the issue as
 * one. An issue that they have received goes back with that, as there is nothing else left to press. Before that it stays in
 * review: they go on with what else there is to try, and then give it back.
 */
export const tried = (work: Work, issue: IssueRow, id: string, wrong?: string): Promise<Answer> =>
  changing(work, issue, async (change) => {
    const { issue: now, fields, statements, at, by } = change;
    const one = await needTry(work, now, id);
    const result = wrong === undefined ? "good" : "bad";
    const words = wrong === undefined ? undefined : `${quoted(one)}\n\n${wrong}`;
    // Pressed twice it is the same. Other words from another device are not: those would be lost without a word.
    const isSame =
      one.result === result &&
      (words === undefined ||
        (one.comment_id !== null && (await findComment(work.db, now.id, one.comment_id))?.body === words));
    if (isSame) return { is: result === "good" ? "right" : one.was ? "returned" : "wrong", comment: one.comment_id };
    if (one.result)
      throw new Refusal(409, "tried", "They have said already how that was. Take it back first.", {
        issue: keyOf(now),
      });
    if (!isMade(now.state))
      throw new Refusal(
        409,
        "not_made",
        `${keyOf(now)} is ${STATE_NAMES[now.state]}: what was made is changed again.`,
        {
          issue: keyOf(now),
          state: now.state,
        },
      );
    const comment = words === undefined ? null : randomId();
    const goesBack = result === "bad" && isReceived(now);
    if (comment) statements.push(...remark(work.config.origins, change, words!, comment));
    statements.push(
      sql`update issue_tries set result = ${result}, tried_at = ${at}, tried_by = ${by.userId}, comment_id = ${comment},
          was = ${goesBack ? standingOf(now) : null}
        where id = ${id}`,
    );
    tell(change, "tried", { title: one.title, result });
    if (!goesBack) return { is: result === "good" ? "right" : "wrong", comment };
    await handBack(work, change);
    statements.push(waitAgain(now.id, fields.decision_at));
    return { is: "returned", comment };
  });

/**
 * They take that back, and it is to be tried again. An issue that went back with it is as it was before, if nobody has gone
 * on by then. Nothing was made again by that, so what else was not right stays so. `comment`: what they see that they have
 * written. Another device may have said something else since.
 */
export const untried = (work: Work, issue: IssueRow, id: string, comment?: string): Promise<void> =>
  changing(work, issue, async (change) => {
    const { issue: now, statements } = change;
    const one = await needTry(work, now, id);
    const wentBack = !isMade(now.state);
    if (!one.result && !wentBack) return;
    if ((comment && comment !== one.comment_id) || (wentBack && (!one.was || now.updated_at !== one.tried_at)))
      throw new Refusal(409, "gone_on", `Something has happened on ${keyOf(now)} since. Read it first.`, {
        issue: keyOf(now),
      });
    if (wentBack) putBack(change, one.was!);
    const written = one.comment_id && (await findComment(work.db, now.id, one.comment_id));
    if (written) statements.push(...withoutComment(work.config.origins, change, written));
    statements.push(asUntried(sql`id = ${id}`));
    tell(change, "untried", { title: one.title });
  });

// --- What is left to try in a project ---

/**
 * What is left for whoever asks: of a project, or of all that they see. It is counted on every screen of a project, and there
 * is little of it on a site: `cross join` has D1 begin with that (issue_tries_open), and not with all issues of the project.
 */
const LEFT = sql`issue_tries y indexed by issue_tries_open cross join issues i on i.id = y.issue_id`;
const isLeft = ({ actor }: Pick<Reader, "actor">): Sql =>
  sql`y.result is null and i.state in ${MADE} and i.deleted_at is null and ${isTheirs(actor)}
    and ${projectVisibleTo(actor, sql`i.project`)}`;

/** Something to try, as the one who does has it in their list. */
export interface ToTry extends TryRow {
  /** The issue that it is of. */
  key: string;
  of: string;
  state: IssueState;
  accepted_at: string | null;
}

/** So many are in the list at most. Once some of them are tried, others come. */
const MOST = 20 * MAX_ISSUE_TRIES;

/** First what holds something up, as it is in review, then what has waited longest. */
export const toTryQuery = (reader: Pick<Reader, "actor">, project: string): Sql<ToTry> =>
  sql`select y.*, t.key || '-' || i.number as key, i.title as "of", i.state, i.accepted_at
    from ${LEFT} join issue_trackers t on t.project = i.project where i.project = ${project} and ${isLeft(reader)}
    order by i.state <> 'in_review', y.created_at, i.number, y.place limit ${MOST}`;

export const howManyToTry = (reader: Pick<Reader, "actor">, project: string): Sql<{ n: number }> =>
  sql`select count(*) as n from ${LEFT} where i.project = ${project} and ${isLeft(reader)}`;

export interface ToTryIn {
  project: string;
  n: number;
}
export const toTryByProject = (reader: Pick<Reader, "actor">): Sql<ToTryIn> =>
  sql`select i.project, count(*) as n from ${LEFT} where ${isLeft(reader)} group by i.project order by n desc, i.project`;
