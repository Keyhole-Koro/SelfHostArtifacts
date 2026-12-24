/** The issues for agents (signed by a device; mounted under /api/v1/issues). What it refuses says what to do instead. */
import {
  type HookSummary,
  hookSourceSchema,
  ISSUE_STATES,
  type IssueChangeResponse,
  type IssueDetail,
  type IssueListResponse,
  type IssueState,
  isClosed,
  issueCommentBody,
  issueCommentSchema,
  issueCreateSchema,
  issueFileSchema,
  issueImportSchema,
  issueUpdateSchema,
  MAX_ISSUE_LABELS,
  milestoneSchema,
  projectSchema,
  pullSchema,
  stateFrom,
  type TrackerSummary,
  trackerKeySchema,
} from "@artifact/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../core/app.ts";
import { Refusal } from "../core/refusal.ts";
import { jsonBody } from "../core/request.ts";
import { createIssue, updateIssue } from "./changes.ts";
import { checkWriter, commentFromComputer, editComment } from "./comments.ts";
import { wholeIssue } from "./detail.ts";
import { addIssueFile, pictureResponse } from "./files.ts";
import { askForHook, type HookRow, listHooks } from "./hooks.ts";
import { importIssues } from "./import.ts";
import { needIssue } from "./issues.ts";
import { listIssues, pulse } from "./lists.ts";
import { saveMilestone } from "./milestones.ts";
import { applyPulls } from "./pulls.ts";
import { type IssueRow, issueUrl, keyOf } from "./rows.ts";
import { findComment, issueById } from "./store.ts";
import { summaries } from "./summaries.ts";
import { needTracker, startTracker, type Tracker, trackerOf, trackersInFull } from "./trackers.ts";
import { hookSecret } from "./webhook.ts";

type C = Context<AppEnv>;

export const issuesApi = new Hono<AppEnv>();

/** "open" (the default) is every state but the closed ones; "all"; or some states' names. */
function statesOf(text = "open"): IssueState[] | undefined {
  const words = text
    .toLowerCase()
    .split(",")
    .map((word) => word.trim())
    .filter(Boolean);
  if (words.includes("all")) return undefined;
  return words.flatMap((word) => {
    if (word === "open") return ISSUE_STATES.filter((state) => !isClosed(state));
    if (word === "closed") return ISSUE_STATES.filter(isClosed);
    const state = stateFrom(word);
    if (state) return [state];
    throw new Refusal(400, "bad_state", `There is no state "${word}"; use open, all, or ${ISSUE_STATES.join(", ")}.`);
  });
}

issuesApi.get("/", async (c) => {
  const { work } = c.var;
  const q = c.req.query();
  const project = q["project"] ? ((await trackerOf(work, q["project"]))?.project ?? q["project"]) : undefined;
  const parent = q["parent"] ? await needIssue(work, q["parent"]) : undefined;
  const { rows, counts, more } = await listIssues(
    work,
    {
      project,
      states: statesOf(q["state"]),
      labels: q["label"]
        ?.split(",")
        .map((label) => label.trim())
        .filter(Boolean)
        .slice(0, MAX_ISSUE_LABELS),
      milestone: q["milestone"] === "none" ? null : q["milestone"],
      parent: parent?.id,
      deciding: q["deciding"] === "1",
      text: q["q"],
      since: q["since"],
    },
    { limit: Math.min(Math.max(Number(q["limit"] ?? 50) || 50, 1), 500) },
  );
  return c.json<IssueListResponse>({ issues: await summaries(work, rows), counts, more });
});

/** The answer to a change: the issue as it stands now. */
async function changed(c: C, row: IssueRow, notes: string[] = [], status: 200 | 201 = 200): Promise<Response> {
  const [issue] = await summaries(c.var.work, [row]);
  return c.json<IssueChangeResponse>({ issue: issue!, notes }, status);
}

issuesApi.post("/", async (c) => {
  const input = await jsonBody(c, issueCreateSchema);
  return changed(c, await createIssue(c.var.work, input), [], 201);
});

/** What a program that shows issues asks again and again, to read them only when something changed. */
issuesApi.get("/pulse", async (c) => c.json({ v: await pulse(c.var.work) }));

const trackerView = (c: C, { project, key, open, deciding, milestones, labels }: Tracker): TrackerSummary => ({
  project,
  key,
  url: `${c.var.config.origin}/issues?project=${encodeURIComponent(project)}`,
  open,
  deciding,
  milestones: milestones.map(({ name, due, closed_at, done, total }) => ({
    name,
    due,
    closed: closed_at !== null,
    done,
    total,
  })),
  labels,
});

issuesApi.get("/trackers", async (c) => {
  const trackers = await trackersInFull(c.var.work);
  return c.json({ trackers: trackers.map((tracker) => trackerView(c, tracker)) });
});

issuesApi.post("/trackers", async (c) => {
  const input = await jsonBody(c, z.object({ project: projectSchema, key: trackerKeySchema }));
  const { project, key } = await startTracker(c.var.work, input.project, input.key);
  return c.json({ project, key }, 201);
});

issuesApi.post("/milestones", async (c) => {
  const input = await jsonBody(c, milestoneSchema);
  const { project } = await needTracker(c.var.work, input.project);
  const { row, created } = await saveMilestone(c.var.work.db, { ...input, project });
  const { name, due, closed_at } = row;
  return c.json({ project, name, due, closed: closed_at !== null, created }, created ? 201 : 200);
});

issuesApi.post("/pulls", async (c) => {
  const { pulls } = await jsonBody(c, z.object({ pulls: z.array(pullSchema).min(1).max(100) }));
  const issues = await applyPulls(c.var.work, pulls);
  return c.json({ pulls: pulls.map(({ url }, n) => ({ url, issues: issues[n]! })) });
});

const hookView = async (c: C, hook: HookRow): Promise<HookSummary> => {
  const { id, source, project, approved_at, device_id, last_at, last_result } = hook;
  const { origin } = c.var.config;
  return {
    id,
    source,
    project,
    url: `${origin}/hooks/github/${id}`,
    approve_url: approved_at ? null : `${origin}/issues/settings#github`,
    ...(approved_at && device_id === c.var.device.id && { secret: await hookSecret(c.env.SESSION_SECRET, id) }),
    last_at,
    last_result,
  };
};

issuesApi.get("/hooks", async (c) => {
  const hooks = await listHooks(c.var.work.db);
  return c.json({ hooks: await Promise.all(hooks.map((hook) => hookView(c, hook))) });
});

issuesApi.post("/hooks", async (c) => {
  const input = await jsonBody(c, z.object({ source: hookSourceSchema, project: projectSchema }));
  const { project } = await needTracker(c.var.work, input.project);
  const { hook, asked } = await askForHook(c.var.work, input.source, project);
  return c.json(await hookView(c, hook), asked ? 201 : 200);
});

issuesApi.post("/files", async (c) => {
  const file = await jsonBody(c, issueFileSchema);
  const path = await addIssueFile(c.env, await needTracker(c.var.work, file.project), file);
  return c.json({ path, url: `${c.var.config.origin}${path}` }, 201);
});

issuesApi.get("/files/:name{[0-9a-f]{64}\\.[a-z]+}", async (c) => {
  const name = c.req.param("name");
  const object = await c.env.BLOBS.get(`blobs/${name.slice(0, 64)}`);
  if (
    !object ||
    !(await c.env.DB.prepare("select 1 from issue_files where sha256 = ?").bind(name.slice(0, 64)).first())
  )
    throw new Refusal(404, "not_found", "No issue has this picture.");
  return pictureResponse(object, name);
});

issuesApi.post("/import", async (c) => {
  const input = await jsonBody(c, issueImportSchema);
  return c.json(await importIssues(c.var.work, input, c.req.query("force") === "1"));
});

issuesApi.get("/:key", async (c) => {
  const { issue } = await wholeIssue(c.var.work, await needIssue(c.var.work, c.req.param("key")));
  return c.json<IssueDetail>(issue);
});

issuesApi.patch("/:key", async (c) => {
  const issue = await needIssue(c.var.work, c.req.param("key"));
  const { row, notes } = await updateIssue(c.var.work, issue, await jsonBody(c, issueUpdateSchema));
  return changed(c, row, notes);
});

issuesApi.post("/:key/comments", async (c) => {
  const { work } = c.var;
  const issue = await needIssue(work, c.req.param("key"));
  const id = await commentFromComputer(work, issue, await jsonBody(c, issueCommentSchema));
  const [now] = await summaries(work, [(await issueById(work.db, issue.id))!]);
  return c.json({ id, url: `${issueUrl(work.config.origin, keyOf(issue))}#c-${id}`, issue: now! }, 201);
});

/** An agent corrects what it wrote itself. */
issuesApi.patch("/:key/comments/:id", async (c) => {
  const { work } = c.var;
  const issue = await needIssue(work, c.req.param("key"));
  const { body } = await jsonBody(c, z.object({ body: issueCommentBody }));
  const comment = await findComment(work.db, issue.id, c.req.param("id"));
  if (!comment) throw new Refusal(404, "not_found", `${keyOf(issue)} has no such comment.`);
  checkWriter(work, comment);
  await editComment(work, issue, comment.id, body);
  return changed(c, (await issueById(work.db, issue.id))!);
});
