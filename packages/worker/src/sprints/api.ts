/** The sprints for agents (signed by a device; mounted under /api/v1/sprints): they read them, and propose what goes in. */
import { type SprintPlanResponse, type SprintsResponse, type SprintView, sprintPlanSchema } from "@codesk/shared";
import { Hono } from "hono";
import type { AppEnv } from "../core/app.ts";
import { Refusal } from "../core/refusal.ts";
import { jsonBody } from "../core/request.ts";
import type { Work } from "../core/work.ts";
import { firstIssues } from "../issues/lists.ts";
import { summaries } from "../issues/summaries.ts";
import { needTracker } from "../issues/trackers.ts";
import { sprintAddress } from "./address.ts";
import { propose } from "./sprints.ts";
import { ideasOf, type SprintRow, sprintsOf, stateOf } from "./store.ts";

/** So many issues of a sprint are told, and so many that could go into the next one. */
const IN_ONE = 200;
const CANDIDATES = 30;

export const sprintsApi = new Hono<AppEnv>();

sprintsApi.get("/", async (c) => {
  const name = c.req.query("project");
  if (!name) throw new Refusal(400, "no_project", "Say of which project (project=…).");
  const { project } = await needTracker(c.var.work, name);
  return c.json<SprintsResponse>(await sprintsIn(c.var.work, project));
});

/** An agent proposes the goal of the next sprint, or issues for it. The owner starts it on the site. */
sprintsApi.post("/plan", async (c) => {
  const { work } = c.var;
  const plan = await jsonBody(c, sprintPlanSchema);
  const { project } = await needTracker(work, plan.project);
  const notes = await propose(work, { ...plan, project });
  return c.json<SprintPlanResponse>({ ...(await sprintsIn(work, project)), notes });
});

async function sprintsIn(work: Work, project: string): Promise<SprintsResponse> {
  const { planned, running } = await sprintsOf(work, project);
  const [isRunning, isPlanned, candidates] = await Promise.all([
    running && view(work, running),
    planned && view(work, planned),
    firstIssues(work, { project, sprint: null }, { limit: CANDIDATES, order: "free" }).then((rows) =>
      summaries(work, rows),
    ),
  ]);
  return { project, running: isRunning ?? null, planned: isPlanned ?? null, candidates };
}

async function view(work: Work, sprint: SprintRow): Promise<SprintView> {
  const { id, project, n, goal, started_at, ended_at } = sprint;
  const rows = await firstIssues(work, { project, sprint: id }, { limit: IN_ONE, order: "place" });
  return {
    n,
    goal,
    state: stateOf(sprint),
    ideas: ideasOf(sprint),
    started_at,
    ended_at,
    url: `${work.config.origin}${sprintAddress(project, started_at ? "sprint" : "plan")}`,
    issues: await summaries(work, rows),
  };
}
