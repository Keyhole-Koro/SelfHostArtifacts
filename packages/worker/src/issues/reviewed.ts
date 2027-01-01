/**
 * Issues that the owner has reviewed (`reviewed_at`): they have read them, and whichever agent is free takes one up by
 * itself, without being told to (`codesk issue next`). Only the owner themselves says so, on a screen: what a computer
 * sends, an agent may have made up, and one that reviews what it has written itself would ask nobody any more.
 *
 * It holds for one time, and for what they have read. So it ends when the issue leaves "todo", as somebody has begun it or
 * put it off (states.ts), and when anybody else rewrites its title or its description (changes.ts). An agent that puts
 * back what it could not do is not given it again, until the owner has looked at what it says then.
 */
import { type IssueSummary, isToBegin, STATE_NAMES } from "@codesk/shared";
import { isOwner } from "../access/access.ts";
import { Refusal } from "../core/refusal.ts";
import { first, NOTHING, type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader, Work } from "../core/work.ts";
import { isSameName } from "../projects/projects.ts";
import { firstIssues } from "./lists.ts";
import { openQuestions } from "./questions.ts";
import { ISSUE, ISSUES_BY_KEY, type IssueRow, keyOf } from "./rows.ts";
import { moveTo } from "./states.ts";
import { asItIs } from "./store.ts";
import { summaries } from "./summaries.ts";
import { listTrackers } from "./trackers.ts";
import { staleBefore } from "./work.ts";
import { type Change, changing, tell } from "./writing.ts";

// --- The owner has reviewed it ---

/** `version`: that of the issue as they have read it. One in the backlog comes up next with this. */
export const review = (work: Work, issue: IssueRow, version: number): Promise<void> =>
  changing(work, issue, (change) => asReviewed(work, change, version));

/** The same as a part of a larger change. */
export async function asReviewed(work: Work, change: Change, version: number): Promise<void> {
  const { issue: now, fields, at } = change;
  if (now.reviewed_at) return;
  const about = { issue: keyOf(now), state: now.state };
  if (!isToBegin(now.state))
    throw new Refusal(
      409,
      "begun",
      `${keyOf(now)} is ${STATE_NAMES[now.state]} already: no agent has to take it up.`,
      about,
    );
  if (now.version !== version)
    throw new Refusal(
      409,
      "changed_since",
      `${keyOf(now)} has changed since you read it. Read it again before an agent takes it up.`,
      about,
    );
  if (now.state !== "todo") moveTo(change, "todo");
  fields.reviewed_at = at;
  // A person was to do it.
  if (now.doer) fields.doer = null;
  // They had put it on their list to look at it, and now they have. What an agent asks still waits for its answer.
  if (now.decision_at && !(await openQuestions(work.db, now.id)).length) fields.decision_at = null;
  tell(change, "reviewed", {});
}

/** They take that back. When somebody has begun it meanwhile, there is nothing to take back. */
export const unreview = (work: Work, issue: IssueRow): Promise<void> =>
  changing(work, issue, async (change) => {
    if (change.issue.reviewed_at) lapse(change);
  });

/** From now on no agent takes it up by itself. `why`, when the owner has not said so themselves. */
export function lapse(change: Change, why?: "rewritten"): void {
  change.fields.reviewed_at = null;
  tell(change, "unreviewed", { why });
}

// --- An agent takes it up ---

/** What a reviewed issue still waits for: nothing, when it can be begun. */
export type Obstacle = "decision" | "blockers" | "parts";
export function obstacles({
  decision_since,
  blocked_by,
  parts,
}: Pick<IssueSummary, "decision_since" | "blocked_by" | "parts">): Obstacle[] {
  const all: [Obstacle, boolean][] = [
    ["decision", decision_since !== null],
    ["blockers", blocked_by.length > 0],
    ["parts", parts !== null && parts.done < parts.total],
  ];
  return all.filter(([, isThere]) => isThere).map(([what]) => what);
}

/** So many are looked at to find one that can be begun. */
const LOOKS = 100;

/**
 * The first reviewed issue that can be begun, which is in progress from now on, on a branch of its own. Several computers
 * ask at the same time: each issue goes to one of them. `projects`: only those of these. `request`: what the computer calls
 * its question. When the answer is lost on the way, it asks again with the same name and is given the same issue. Without
 * that nobody would work on it, and nobody would know.
 */
export async function takeNext(
  work: Work,
  { projects: named, request }: { projects?: readonly string[] | undefined; request?: string | undefined } = {},
): Promise<{ taken: IssueRow | undefined; waiting: IssueSummary[] }> {
  const projects =
    named &&
    (await listTrackers(work))
      .map(({ project }) => project)
      .filter((project) => named.some((name) => isSameName(name, project)));
  const [rows, before] = await Promise.all([
    firstIssues(work, { projects, states: ["todo"], reviewed: true }, { limit: LOOKS, order: "reviewed" }),
    request === undefined ? undefined : takenFor(work, request),
  ]);
  const known = await summaries(work, rows);
  const waiting = known.filter((issue) => obstacles(issue).length);
  if (before) return { taken: before, waiting };
  for (const [n, row] of rows.entries()) {
    if (waiting.includes(known[n]!)) continue;
    if (await changing(work, row, async (change) => begin(change, work.actor, request)))
      return { taken: await asItIs(work.db, row.id), waiting };
  }
  return { taken: undefined, waiting };
}

/** What this computer was given last, if that was for `request` and is in progress still. */
const takenFor = ({ db, actor }: Work, request: string): Promise<IssueRow | undefined> =>
  first(
    db,
    sql`select ${ISSUE} from ${ISSUES_BY_KEY} where i.deleted_at is null and i.state = 'in_progress'
      and i.id = (select d.took from devices d where d.id = ${computerOf(actor)} and d.took_for = ${request})`,
  );

const computerOf = (actor: Actor): string | null => (actor.type === "device" ? actor.id : null);

/** False: another computer was faster, or the owner has taken it back. */
function begin(change: Change, actor: Actor, request: string | undefined): boolean {
  const { issue, fields, statements } = change;
  if (!issue.reviewed_at || issue.decision_at) return false;
  tell(change, "taken", {});
  moveTo(change, "in_progress");
  const branch = branchFor(issue);
  if (branch !== issue.branch) {
    fields.branch = branch;
    tell(change, "branch", { to: branch });
  }
  if (request !== undefined)
    statements.push(sql`update devices set took = ${issue.id}, took_for = ${request} where id = ${computerOf(actor)}`);
  return true;
}

/** The name of a branch is no longer than this, so that a list has room for it. */
const BRANCH = 48;

/** The branch for work on an issue: its own, or its key with those words of its title that a branch's name can hold. */
export function branchFor(issue: Pick<IssueRow, "tracker_key" | "number" | "title" | "branch">): string {
  if (issue.branch) return issue.branch;
  const plain = issue.title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  let name = keyOf(issue).toLowerCase();
  for (const word of plain.match(/[a-z0-9]+/g) ?? []) {
    if (name.length + 1 + word.length > BRANCH) break;
    name += `-${word}`;
  }
  return name;
}

// --- The computers that do so ---

/** A computer that takes up what is reviewed in a project by itself. */
export interface Taker {
  name: string;
  /** It said so within the last hours, as it does again and again. One that sleeps or is off does not. */
  awake: number;
}

const takers = (
  project: Sql | string,
  now: Date,
): Sql<Taker> => sql`select d.name, d.takes_at > ${staleBefore(now)} as awake
  from devices d where d.revoked_at is null
    and exists (select 1 from json_each(d.takes) j where j.value = ${project} collate nocase)
  order by awake desc, d.name, d.id`;

/** Those of a project. Only the owner is told: nobody else can review an issue. */
export const takersQuery = ({ actor }: Pick<Reader, "actor">, project: string, now = new Date()): Sql<Taker> =>
  isOwner(actor) ? takers(project, now) : NOTHING;

/** The same for the issue `i` of a query, as JSON that takersIn() reads. */
export const takersOfRow = ({ actor }: Pick<Reader, "actor">, now = new Date()): Sql =>
  isOwner(actor)
    ? sql`(select json_group_array(json_object('name', name, 'awake', awake)) from (${takers(sql`i.project`, now)}))`
    : sql`null`;
export const takersIn = (value: string | null | undefined): Taker[] => (value ? (JSON.parse(value) as Taker[]) : []);
