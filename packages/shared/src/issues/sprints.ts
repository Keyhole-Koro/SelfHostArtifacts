/**
 * Sprints: what a project does next, and what it does now. The owner decides the goal and what goes in, and starts it.
 * Agents propose both.
 */
import { z } from "zod";
import { oneLine, projectSchema } from "../manifest.ts";
import { issueKey } from "./fields.ts";
import type { IssueSummary } from "./views.ts";

const MAX_GOAL = 200;
const MAX_SPRINT_WHY = 200;
/** So many issues go into one at once. */
const MAX_ADDED = 50;

/** What is other once the sprint is over, in a sentence. */
export const sprintGoal = oneLine.pipe(z.string().max(MAX_GOAL, `a goal is at most ${MAX_GOAL} characters`));
export const sprintWhy = oneLine.pipe(
  z.string().max(MAX_SPRINT_WHY, `why it is to be done now is at most ${MAX_SPRINT_WHY} characters`),
);

/** What an agent proposes for the next sprint. */
export const sprintPlanSchema = z
  .object({
    project: projectSchema,
    goal: sprintGoal.pipe(z.string().min(1, "the goal is empty")).optional(),
    add: z
      .array(z.object({ key: issueKey, why: sprintWhy.optional() }))
      .max(MAX_ADDED, `at most ${MAX_ADDED} issues at once`)
      .optional(),
  })
  .refine(({ goal, add }) => goal !== undefined || !!add?.length, "name a goal, or issues to add");
export type SprintPlan = z.infer<typeof sprintPlanSchema>;

/** Not started yet, or the one in which the project is, or over since the next one was started. */
export type SprintState = "planned" | "running" | "ended";

/** The sprint that an issue is in. */
export interface IssueSprint {
  /** The first of a project is 1. */
  n: number;
  goal: string;
  state: SprintState;
  /** Why it is in it, in the words of whoever put it there. */
  why: string | null;
}

export interface SprintView {
  n: number;
  goal: string;
  state: SprintState;
  /** Goals that agents have proposed. */
  ideas: string[];
  started_at: string | null;
  ended_at: string | null;
  url: string;
  /** In the order in which they are taken up. */
  issues: IssueSummary[];
}

export interface SprintsResponse {
  project: string;
  /** Null: the owner has started none yet. */
  running: SprintView | null;
  /** Null: nothing was planned since the last one was started. */
  planned: SprintView | null;
  /** What could go into the next one: first what was put by for it, then what is urgent. */
  candidates: IssueSummary[];
}

/** What a proposal answers: the sprints as they are now, and what else there is to say about it. */
export interface SprintPlanResponse extends SprintsResponse {
  notes: string[];
}
