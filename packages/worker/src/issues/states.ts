/** Where an issue stands, and who works on it. */
import { type IssueState, isClosed } from "@codesk/shared";
import { Refusal } from "../core/refusal.ts";
import { type Sql, sql } from "../core/sql.ts";
import { type IssueRow, keyOf } from "./rows.ts";
import { type Change, type Fields, tell } from "./writing.ts";

const isBegun = (state: IssueState): boolean => state === "in_progress" || state === "in_review";

/** An issue is in one of these while what was made for it is there to be tried (tries.ts). While it is worked on, that changes. */
export const MADE = sql`('in_review', 'done')`;
export const isMade = (state: IssueState): boolean => state === "in_review" || state === "done";

/** Nobody has said how these were. */
export const asUntried = (those: Sql): Sql =>
  sql`update issue_tries set result = null, tried_at = null, tried_by = null, comment_id = null, was = null where ${those}`;
/** What was not right is to be tried anew: it was made again since. */
export const tryAnew = (issueId: string): Sql => asUntried(sql`issue_id = ${issueId} and result = 'bad'`);

/** What being in a state from `at` on does to the fields of an issue. */
export const stateFields = (
  to: IssueState,
  at: string,
  { started_at, closed_at }: Pick<Fields, "started_at" | "closed_at"> = {},
): Fields => ({
  state: to,
  started_at: started_at ?? (isBegun(to) ? at : null),
  closed_at: isClosed(to) ? (closed_at ?? at) : null,
  // That the owner has reviewed it holds until somebody begins it, or puts it off (reviewed.ts).
  ...(to !== "todo" && { reviewed_at: null }),
  // That somebody received it is about what was made until then (receiving.ts).
  ...(to !== "done" && { accepted_at: null, accepted_by: null }),
});

/** How an issue stands, to put it there again when what moved it is taken back. */
type Standing = Pick<IssueRow, "state" | "accepted_at" | "accepted_by" | "closed_at" | "decision_at">;
export const standingOf = ({ state, accepted_at, accepted_by, closed_at, decision_at }: IssueRow): string =>
  JSON.stringify({ state, accepted_at, accepted_by, closed_at, decision_at } satisfies Standing);
/** `was`: what `standingOf` has told. */
export function putBack(change: Change, was: string): void {
  const { issue, fields, at } = change;
  const before = JSON.parse(was) as Standing;
  Object.assign(fields, stateFields(before.state, at, issue), before);
  tell(change, "state", { from: issue.state, to: before.state });
}

/** `pull`: the address of the pull request or commit that moves it; without one, somebody says so. */
export function moveTo(change: Change, to: IssueState, pull?: string): void {
  const { issue, at } = change;
  Object.assign(change.fields, stateFields(to, at, issue));
  // A closed issue waits for nobody. Its open questions stay, and wait again when it is opened again (waitAgain).
  if (isClosed(to)) change.fields.decision_at = null;
  if (isMade(to) && !isMade(issue.state)) change.statements.push(tryAnew(issue.id));
  tell(change, "state", { from: issue.state, to, by: pull });
}

/**
 * Refuses an agent that would start an issue on which somebody works already, on a branch that it does not name, or that
 * would take the issue to another branch.
 */
export function checkFree(issue: IssueRow, to: IssueState | undefined, branch: string | null | undefined): void {
  if (!issue.branch) return;
  const taken = branch
    ? branch !== issue.branch && isBegun(issue.state)
    : to === "in_progress" && issue.state === "in_progress";
  if (!taken) return;
  throw new Refusal(
    409,
    "taken",
    `${keyOf(issue)} is already ${issue.state === "in_review" ? "in review" : "in progress"} on the branch ${issue.branch}. Leave it to whoever works there. If that is you, name that branch; to take it over all the same, say so (take, or --take).`,
  );
}
