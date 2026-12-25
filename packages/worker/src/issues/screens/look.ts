/** A look at the issues: what the address of a list asks for, and what there is to show for it, however it is shown. */
import { type IssueState, type IssueSummary, isClosed, OPEN_STATES, stateFrom } from "@artifact/shared";
import type { Work } from "../../core/work.ts";
import { type Counts, listIssues, type Overview, openOf, overview } from "../lists.ts";
import { summaries } from "../summaries.ts";
import type { Tracker } from "../trackers.ts";
import type { C } from "./request.ts";

export interface Look {
  /** The project whose issues they are; without it, those of all. */
  tracker?: Tracker;
  board: boolean;
  text?: string;
  label?: string;
  /** By name; "none": those in no milestone. */
  milestone?: string;
  /** Only those in one state, or only what waits for a decision: all of them, a page at a time. */
  only?: IssueState | "deciding";
  page: number;
}

export function lookOf(c: C, trackers: Tracker[]): Look {
  const asked = (name: string) => c.req.query(name) || undefined;
  const project = asked("project")?.toLowerCase();
  const state = asked("state") ?? "";
  const only = state === "deciding" ? state : stateFrom(state);
  return {
    tracker:
      trackers.find((one) => one.project.toLowerCase() === project) ??
      (trackers.length === 1 ? trackers[0] : undefined),
    board: asked("view") === "board",
    text: asked("q")?.trim().slice(0, 200) || undefined,
    label: asked("label"),
    milestone: asked("milestone"),
    only,
    page: only ? Math.min(Math.max(Math.trunc(Number(asked("page"))) || 1, 1), 1000) : 1,
  };
}

/** How many issues a page has, how many of the backlog and of what is closed the first look has, and how many decisions. */
const MANY = 100;
const FEW = 20;
const DECISIONS = 10;

export interface Found {
  issues: IssueSummary[];
  /** How many there are in each state, also in those that are left out. */
  counts: Counts;
  /** The first that wait for a decision, with their descriptions, and how many there are. They may be in `issues` too. */
  waiting: { issue: IssueSummary; body: string }[];
  waits: number;
  /** There is another page. */
  more: boolean;
}

export async function find(work: Work, look: Look): Promise<Found> {
  const { rows, waiting, ...found } = await rowsFor(work, look);
  const each = [...new Map([...rows, ...waiting].map((row) => [row.id, row])).values()];
  const views = await summaries(work, each);
  const viewOf = new Map(each.map(({ id }, n) => [id, views[n]!]));
  return {
    ...found,
    issues: rows.map(({ id }) => viewOf.get(id)!),
    waiting: waiting.map(({ id, body }) => ({ issue: viewOf.get(id)!, body })),
  };
}

async function rowsFor(work: Work, look: Look): Promise<Overview & { more: boolean }> {
  const { tracker, text, label, milestone, only, page } = look;
  const filter = {
    project: tracker?.project,
    text,
    labels: label ? [label] : undefined,
    milestone: milestone === "none" ? null : milestone,
  };
  if (!only) {
    const first = await overview(work, filter, { active: MANY, backlog: FEW, closed: FEW, waiting: 7 });
    return { ...first, more: false };
  }
  if (only === "deciding") {
    const { rows, counts, more } = await listIssues(
      work,
      { ...filter, states: OPEN_STATES, deciding: true },
      { limit: DECISIONS, skip: (page - 1) * DECISIONS, order: "waiting", texts: "waiting" },
    );
    return { rows: [], counts, waiting: rows, waits: openOf(counts), more };
  }
  const { rows, counts, more } = await listIssues(
    work,
    { ...filter, states: [only] },
    { limit: MANY, skip: (page - 1) * MANY, order: isClosed(only) ? "closed" : "state" },
  );
  return { rows, counts, waiting: [], waits: 0, more };
}
