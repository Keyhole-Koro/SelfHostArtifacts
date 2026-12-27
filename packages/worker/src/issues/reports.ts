/**
 * What a program such as Agent Deck tells of the conversations on its computer that work on issues (`rolltop issue
 * work`). A report is about the conversations of the computer that signed it and no others, and changes nothing of an
 * issue: taking one up is `rolltop issue start`. How the records are kept and read is in work.ts.
 */
import {
  type IssueWorkAll,
  type IssueWorkAllResponse,
  type IssueWorkInput,
  type IssueWorkResponse,
  issueWorkOfAllSchema,
  MAX_WORK,
  stateFrom,
  WORK_ENDED,
  WORK_STATES,
  type WorkState,
} from "@rolltop/shared";
import { Refusal } from "../core/refusal.ts";
import { readAs } from "../core/request.ts";
import { allAfter } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { isSameName } from "../projects/projects.ts";
import { type IssueRow, keyOf, refKey } from "./rows.ts";
import { findIssues } from "./store.ts";
import {
  allWork,
  type WorkReport,
  withKey,
  workBy,
  workEnded,
  workEndedBut,
  workOn,
  workPulse,
  workWritten,
} from "./work.ts";

/** A report's own time counts up to so far ahead of the site's clock: beyond that it is the clock that is wrong. */
const AHEAD = 5 * 60_000;

/** The computer that tells: what it says is about its own conversations and no others. */
function teller({ actor }: Pick<Work, "actor">): string {
  if (actor.type === "device") return actor.id;
  throw new Refusal(403, "forbidden", "Only a paired computer tells which conversations work on an issue.");
}

const STATES_ARE = `${WORK_STATES.join(", ")} or ${WORK_ENDED}`;

/** The state that a report names, or "ended". Somebody who means the issue is told what changes that. */
function stateOf(text: string, key: string): WorkState | typeof WORK_ENDED {
  const state = text.trim().toLowerCase();
  if (state === WORK_ENDED || (WORK_STATES as readonly string[]).includes(state))
    return state as WorkState | typeof WORK_ENDED;
  const said = `"${text.slice(0, 40)}"`;
  if (stateFrom(text))
    throw new Refusal(
      400,
      "bad_state",
      `${said} is a state of the issue. This is the state of a conversation that works on it, as a program such as Agent Deck tells it: ${STATES_ARE}. To take the issue up: \`rolltop issue start ${key}\`; to set its state: \`rolltop issue edit ${key} --state …\`.`,
    );
  throw new Refusal(400, "bad_state", `There is no state ${said} of a conversation; it is ${STATES_ARE}.`);
}

/** When a program saw what it tells, by its own clock; null when it does not say. */
const toldAt = (at: number | undefined, now: Date): number | null =>
  at === undefined ? null : at > now.getTime() + AHEAD ? now.getTime() : at;

/** Null: what was told before stays. Empty: it is taken away. */
const kept = (value: string | null | undefined): string | null => (value === undefined ? null : (value ?? ""));

/**
 * A computer tells of one conversation: how it stands, or that it has ended. Neither changes the issue. The answer is
 * what the issue has from then on.
 */
export async function tellWork(
  work: Work,
  issue: IssueRow,
  report: IssueWorkInput,
  now = new Date(),
): Promise<IssueWorkResponse> {
  const device = teller(work);
  const key = keyOf(issue);
  const { session, name, agent, branch, deck, project } = report;
  const state = stateOf(report.state, key);
  // That a conversation has ended is taken from whichever folder it was in: nothing is noted by it.
  if (state !== WORK_ENDED && project !== undefined && !isSameName(project, issue.project))
    throw new Refusal(
      409,
      "other_project",
      `${key} is an issue of ${issue.project}, and this conversation is in ${project}: nothing was noted. If it does work on ${key}, leave the project out.`,
    );
  const told = toldAt(report.at, now);
  const its = { issue: issue.id, device, session, told };
  const change =
    state === WORK_ENDED
      ? workEnded(its)
      : workWritten(
          {
            ...its,
            state,
            name: kept(name),
            agent: kept(agent),
            branch: kept(branch),
            deck: kept(deck),
            late: "ignored",
          },
          now,
        );
  const [rows] = await allAfter(work.db, [change], [workOn(work, [issue.id], now)]);
  const there = workBy(rows, now)(issue);
  if (state !== WORK_ENDED && !there.some((record) => record.here && record.session === session))
    throw new Refusal(
      409,
      "too_many",
      `This computer has ${MAX_WORK} conversations on issues, and that is the most. End one (--state ended), or tell those that are still there, all at once: \`rolltop issue work --all --file -\`.`,
    );
  const others = new Set(there.filter((record) => !record.here && !record.stale).map((record) => record.computer));
  const notes =
    state === WORK_ENDED ? [] : [...others].map((computer) => `A conversation on ${computer} works on this issue too.`);
  return { key, work: there, notes };
}

/** As much of what a report names its issue or its conversation with as an answer repeats. */
const NAMED = 200;

/**
 * A computer tells all its conversations that work on issues, for one Deck: these are what it has from then on, and what
 * that Deck had told before and is not among them has ended. What is of another Deck on the same computer stays. One
 * that is of the wrong form, or that cannot be tied to its issue, is left out and named in the answer with the reason;
 * the others count. A program tells them every few hours so that none is forgotten: if one that it cannot say rightly
 * took the others with it, all of that computer would look silent, and be gone after some days.
 */
export async function tellAllWork(work: Work, all: IssueWorkAll, now = new Date()): Promise<IssueWorkAllResponse> {
  const device = teller(work);
  const deck = all.deck ?? null;
  const skipped: IssueWorkAllResponse["skipped"] = [];
  const sessions = all.sessions.flatMap((given) => {
    const read = readAs(issueWorkOfAllSchema, given);
    const key = "value" in read ? refKey(read.value.key) : given.key.trim().slice(0, NAMED);
    try {
      if ("value" in read) return [{ ...read.value, ref: read.value.key, key, state: stateOf(read.value.state, key) }];
      skipped.push({ key, session: given.session.slice(0, NAMED), code: "bad_request", message: read.wrong });
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      skipped.push({ key, session: given.session.slice(0, NAMED), code: "bad_state", message: e.message });
    }
    return [];
  });
  const found = await findIssues(
    work,
    sessions.map(({ ref }) => ref),
  );
  const issues = new Map(found.map((issue) => [keyOf(issue), issue]));
  const reports: (WorkReport & { key: string })[] = [];
  for (const { key, session, state, name, agent, branch, project, at } of sessions) {
    const issue = issues.get(key);
    const tied = issue && (project === undefined || isSameName(project, issue.project));
    if (!tied) skipped.push({ key, session, code: issue ? "other_project" : "not_found" });
    // One that has ended is told by leaving it out; named as ended, it is left out here.
    else if (state !== WORK_ENDED)
      reports.push({
        key,
        issue: issue.id,
        device,
        session,
        state,
        name: kept(name),
        agent: kept(agent),
        branch: kept(branch),
        deck: deck ?? "",
        told: toldAt(at, now),
        late: "counts",
      });
  }
  const still = reports.map(({ issue, session }): [string, string] => [issue, session]);
  const [rows, [pulse]] = await allAfter(
    work.db,
    [workEndedBut(device, deck, still), ...reports.map((report) => workWritten(report, now))],
    [allWork(work, now), workPulse(work)],
  );
  const list = withKey(rows, now);
  // What found no room among the computer's MAX_WORK was not written.
  for (const { key, session } of reports)
    if (!list.some((record) => record.here && record.key === key && record.session === session))
      skipped.push({ key, session, code: "too_many" });
  return { w: pulse?.w ?? "-", work: list, skipped };
}
