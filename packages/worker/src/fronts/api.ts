import {
  type FrontChangeResponse,
  type FrontChangeSummary,
  type FrontResponse,
  frontChangeSchema,
  projectSchema,
} from "@artifact/shared";
import { Hono } from "hono";
import type { AppEnv } from "../core/app.ts";
import { checked, jsonBody } from "../core/request.ts";
import type { Work } from "../core/work.ts";
import { projectNamed } from "../projects/projects.ts";
import { projectByName } from "../projects/store.ts";
import { changeFront } from "./agents.ts";
import { fill } from "./blocks/index.ts";
import { check } from "./check.ts";
import { knownIn, needFront } from "./fronts.ts";
import { GUIDE, hintFor } from "./guide.ts";
import { partName } from "./steps.ts";
import { type ChangeRow, dayOf, fitting, historyOf, openWishes } from "./store.ts";
import { tellChanges, tellRows } from "./told.ts";

/** The fronts of projects for agents. At /api/v1/fronts. */
export const frontsApi = new Hono<AppEnv>();

/** How many lines of the history an agent reads. */
const HISTORY = 10;

frontsApi.get("/", async (c) => {
  const work = c.var.work;
  const project = await projectNamed(work.db, checked(projectSchema, c.req.query("project")));
  const front = await needFront(work, project);
  const [settings, changes, wishes, { filled }, known, fits] = await Promise.all([
    projectByName(work.db, project),
    historyOf(work.db, project, HISTORY),
    openWishes(work.db, project),
    fill(front.shape, { reader: work, project, picked: {} }),
    knownIn(work.db, project, [front.shape]),
    fitting(work.db, project),
  ]);
  const wrong = check(front.shape, known);
  const hint = hintFor(front, fits);
  return c.json<FrontResponse>({
    project,
    url: frontUrl(work, project),
    ...(settings?.description ? { about: settings.description } : {}),
    change: front.n,
    standard: front.standard,
    now: front.counts,
    at_last_change: changes[0]?.counts ?? null,
    shape: front.shape,
    ...(wrong.length ? { wrong } : {}),
    ...(hint ? { hint } : {}),
    shows: tellRows(front.shape, filled),
    wishes: wishes.map(({ id, text, created_at }) => ({ wish: id, text, since: created_at })),
    history: changes.map(told),
    guide: GUIDE,
  });
});

frontsApi.post("/", async (c) => {
  const work = c.var.work;
  const asked = await jsonBody(c, frontChangeSchema);
  const project = await projectNamed(work.db, asked.project);
  const done = await changeFront(work, { ...asked, project });
  const { n, base, became, marked, because, before, after, stays, withdrew } = done;
  const { filled } = await fill(after, { reader: work, project, picked: {} });
  return c.json<FrontChangeResponse>({
    project,
    url: frontUrl(work, project) + (became === "waits" ? `?idea=${n}` : ""),
    change: n,
    base,
    became,
    ...(marked ? { marked } : {}),
    ...(because ? { because } : {}),
    ...(withdrew ? { withdrew: { change: withdrew.n, what: withdrew.what } } : {}),
    changed: tellChanges(before, after),
    ...(stays.length ? { stays: stays.map(partName) } : {}),
    shows: tellRows(after, filled),
  });
});

const frontUrl = (work: Work, project: string): string => `${work.config.origin}/p/${encodeURIComponent(project)}`;

function told(change: ChangeRow): FrontChangeSummary {
  const { n, state, what, why, asked, answer, undoes, author_name, author_device } = change;
  return {
    change: n,
    state,
    what,
    ...(why ? { why } : {}),
    ...(asked ? { asked } : {}),
    ...(answer ? { answer } : {}),
    ...(undoes ? { undoes } : {}),
    by: author_name,
    by_agent: author_device !== null,
    at: dayOf(change),
  };
}
