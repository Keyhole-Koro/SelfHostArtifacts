/** Writing an issue down, and changing it. What cannot be done is refused as a whole, and then nothing is written. */
import { type IssueCreate, type IssueState, type IssueUpdate, isClosed, STATE_NAMES } from "@codesk/shared";
import { isOwnerInPerson } from "../access/access.ts";
import { changeAlarm, URGENT } from "../alarms/alarms.ts";
import { raise } from "../alarms/store.ts";
import { randomId } from "../core/encoding.ts";
import { merge3 } from "../core/merge.ts";
import { Refusal } from "../core/refusal.ts";
import { batchIf, first, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { tick, withCount } from "./boxes.ts";
import { handOver, question } from "./comments.ts";
import { authorOf, event, type Stamp } from "./history.ts";
import { needIssues } from "./issues.ts";
import { addLabel, changeLabels, spelled } from "./labels.ts";
import { changeLinks, checkParent, link } from "./links.ts";
import { changeMilestone, needMilestone } from "./milestones.ts";
import { closedAsk, gist, openQuestions, settle, waitAgain } from "./questions.ts";
import { addRefs, changeRefs, followText } from "./refs.ts";
import { lapse } from "./reviewed.ts";
import { type EventRow, type IssueRow, keyOf } from "./rows.ts";
import { indexIssue } from "./search.ts";
import { checkFree, moveTo, stateFields, tryAnew } from "./states.ts";
import { asItIs } from "./store.ts";
import { trackerFor } from "./trackers.ts";
import { changeTries } from "./tries.ts";
import { type Change, changing, newIssue, tell, untilWritten } from "./writing.ts";

export async function createIssue(work: Work, input: IssueCreate): Promise<IssueRow> {
  const { db } = work;
  const id = randomId();
  await untilWritten(async () => {
    const { project, holds, begins } = await trackerFor(work, input.project, input.key);
    const done = await batchIf(db, holds, [...begins, ...(await planIssue(work, id, project, input))]);
    return done && { result: undefined };
  }, `The issues of ${input.project} are being started. Try again.`);
  return asItIs(db, id);
}

/** What writes a new issue down, in a project that keeps issues, or does with the first of them. */
export async function planIssue(
  work: Work,
  id: string,
  project: string,
  input: IssueCreate,
  by = authorOf(work),
): Promise<Sql[]> {
  const { db } = work;
  const { origins } = work.config;
  const { state = "todo", body = "", blocks = [], blocked_by = [], related = [], decision } = input;
  if (decision && isClosed(state)) throw new Refusal(400, "closed", "A closed issue waits for no decision.");
  const others = await needIssues(work, [
    ...blocks,
    ...blocked_by,
    ...related,
    ...(input.parent ? [input.parent] : []),
  ]);
  const parent = input.parent && others(input.parent);
  if (parent) await checkParent(db, project, parent);
  const milestone = input.milestone && (await needMilestone(db, project, input.milestone));
  const labels = await spelled(db, project, input.labels ?? []);

  const at = new Date().toISOString();
  const stamp: Stamp = { issueId: id, by, at };
  // One that is written down as already begun, or done, was put there by hand: older news of a pull request does not move it.
  const placed = state === "todo" || state === "backlog" ? undefined : { state };
  return [
    newIssue(id, project, sql`next`, {
      ...withCount(body),
      ...stateFields(state, at),
      title: input.title,
      priority: input.priority ?? 0,
      decision_at: decision ? at : null,
      parent: parent ? parent.id : null,
      milestone: milestone ? milestone.id : null,
      branch: input.branch || null,
      author_user: by.userId,
      author_device: by.deviceId,
      author_name: by.name,
      created_at: at,
      updated_at: at,
    }),
    sql`update issue_trackers set next = next + 1 where project = ${project}`,
    ...indexIssue(id),
    event(stamp, "created", placed),
    ...labels.map((label) => addLabel(id, label)),
    ...addRefs(origins, stamp, input.links),
    ...blocks.flatMap((ref) => link(stamp, "blocks", others(ref).id)),
    ...blocked_by.flatMap((ref) => link(stamp, "blocked_by", others(ref).id)),
    ...related.flatMap((ref) => link(stamp, "related", others(ref).id)),
    ...followText(origins, stamp, "", body),
    ...(decision ? question(origins, stamp, decision, input) : []),
    ...(input.priority === URGENT && isOwnerInPerson(work.actor) ? [raise(id, at, { told: true })] : []),
  ];
}

/** Returns the issue as it is then, and what else there is to say about the change. */
export async function updateIssue(
  work: Work,
  issue: IssueRow,
  update: IssueUpdate,
): Promise<{ row: IssueRow; notes: string[] }> {
  const notes = await changing(work, issue, (change) => planUpdate(work, change, update));
  return { row: await asItIs(work.db, issue.id), notes };
}

/** What each step finds wrong is told before what a later one would; the history tells what they do in this order too. */
async function planUpdate(work: Work, change: Change, update: IssueUpdate): Promise<string[]> {
  const { db } = work;
  const { issue, fields, statements } = change;
  const { notes, rewritten } = await changeBody(db, change, update);
  changeTitle(change, update);
  changePriority(change, update);
  const state = changeState(change, update);
  await changeAlarm(work, change, state);
  if (rewritten || fields.title !== undefined) changeReviewed(work, change, state);
  if (update.milestone !== undefined) await changeMilestone(db, change, update.milestone);
  await changeLabels(db, change, update);
  notes.push(...(await changeLinks(work, change, update)));
  notes.push(...(await changeRefs(work, change, update)));
  notes.push(...(await changeDecision(work, change, update, state)));
  report(work, change, update, state);
  await changeTries(db, change, update, state);

  if (fields.title !== undefined || fields.body !== undefined) statements.push(...indexIssue(issue.id));
  if (fields.body !== undefined) statements.push(...followText(work.config.origins, change, issue.body, fields.body));
  if (isClosed(issue.state) && !isClosed(state)) statements.push(waitAgain(issue.id, fields.decision_at));
  return notes;
}

/** What the owner has reviewed says something else now: they have to read it again, unless they wrote that themselves. */
function changeReviewed({ actor }: Work, change: Change, state: IssueState): void {
  if (change.issue.reviewed_at && state === "todo" && !isOwnerInPerson(actor)) lapse(change, "rewritten");
}

/** The description: written anew, and with task boxes ticked. `rewritten`: it says something else, and not only how far it is. */
async function changeBody(
  db: D1Database,
  change: Change,
  update: IssueUpdate,
): Promise<{ notes: string[]; rewritten: boolean }> {
  const { issue, fields } = change;
  const { base = issue.body, check = [], uncheck = [] } = update;
  const notes: string[] = [];
  let body = update.body ?? issue.body;
  if (body !== issue.body && base !== issue.body) {
    const merged = merge3(base, body, issue.body, { mine: "yours", theirs: "saved meanwhile" });
    if (merged.conflicts)
      throw new Refusal(
        409,
        "body_conflict",
        `Somebody changed the description of ${keyOf(issue)} since you read it, in the same place. Read it again and make your change to what it says now.`,
      );
    body = merged.text;
    notes.push("The description had changed since you read it; both changes are in it now.");
  }
  const rewritten = body !== issue.body;
  const ticks = check.length + uncheck.length > 0;
  if (ticks) body = tick(body, check, uncheck);
  if (body === issue.body) return { notes, rewritten: false };
  const now = withCount(body);
  Object.assign(fields, now);
  if (rewritten && !(await ofOneSitting(db, change))) tell(change, "body", { was: issue.body });
  if (ticks) tell(change, "boxes", { done: check, cleared: uncheck, of: [now.boxes_done, now.boxes] });
  return { notes, rewritten };
}

/** One person's edits of a description within this time are one line of the history, which keeps what it said before the first. */
const SITTING_MS = 30 * 60 * 1000;

/** Of a person only: the agents on one computer are one actor to this site, and one's text would hide the other's. */
async function ofOneSitting(db: D1Database, { issue, by, at }: Change): Promise<boolean> {
  if (by.userId === null) return false;
  const last = await first<Omit<EventRow, "detail">>(
    db,
    sql`select kind, at, actor_user, actor_device from issue_events where issue_id = ${issue.id}
      order by at desc, rowid desc limit 1`,
  );
  return (
    last?.kind === "body" &&
    last.actor_user === by.userId &&
    last.actor_device === by.deviceId &&
    Date.parse(at) - Date.parse(last.at) < SITTING_MS
  );
}

function changeTitle(change: Change, { title }: IssueUpdate): void {
  const { issue, fields } = change;
  if (title === undefined || title === issue.title) return;
  fields.title = title;
  tell(change, "title", { from: issue.title, to: title });
}

function changePriority(change: Change, { priority }: IssueUpdate): void {
  const { issue, fields } = change;
  if (priority === undefined || priority === issue.priority) return;
  fields.priority = priority;
  tell(change, "priority", { from: issue.priority, to: priority });
}

/** Where it stands, and on which branch the work is. Returns the state that it has then. */
function changeState(change: Change, { state, duplicate_of, report, branch, take }: IssueUpdate): IssueState {
  const { issue, fields, by } = change;
  // Whoever hands over what they made has it looked at. An issue that is closed is not opened by that.
  const looked = report !== undefined && !isClosed(issue.state) ? "in_review" : undefined;
  const to = state ?? (duplicate_of ? "canceled" : looked);
  if (by.userId === null && !take) checkFree(issue, to, branch);
  if (to && to !== issue.state) moveTo(change, to);
  if (branch !== undefined && (branch || null) !== issue.branch) {
    fields.branch = branch || null;
    if (branch) tell(change, "branch", { to: branch });
  }
  return to ?? issue.state;
}

/** What there is to look at, for whoever receives it. */
function report({ config }: Work, change: Change, { report, checked }: IssueUpdate, state: IssueState): void {
  if (report === undefined) return;
  if (state !== "in_review")
    throw new Refusal(
      400,
      "not_in_review",
      `A report is for an issue in review, and ${keyOf(change.issue)} is ${STATE_NAMES[state]}. Write a comment, or set it to in_review with the report.`,
    );
  change.statements.push(...handOver(config.origins, change, report, checked), tryAnew(change.issue.id));
}

/** What is to be decided: a question, nothing any more (null), or that the owner put it on top. */
async function changeDecision(
  { db, config }: Work,
  change: Change,
  { decision, choices, recommended, for_owner, waiting }: IssueUpdate,
  state: IssueState,
): Promise<string[]> {
  const { issue, fields, statements, at } = change;
  if (decision) {
    if (isClosed(state)) throw closedAsk(issue, state);
    fields.decision_at = issue.decision_at ?? at;
    statements.push(...question(config.origins, change, decision, { choices, recommended, for_owner }));
  } else if (decision === null) {
    const open = await openQuestions(db, issue.id);
    if (!open.length && !issue.decision_at) return [];
    fields.decision_at = null;
    statements.push(settle(open, at));
    if (!isClosed(state)) tell(change, "settled", {});
    if (open.length) return [`Settled: ${gist(open)}.`];
  } else if (waiting && !issue.decision_at && !isClosed(state)) {
    fields.decision_at = at;
    tell(change, "waiting", {});
  }
  return [];
}
