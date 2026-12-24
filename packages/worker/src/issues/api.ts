/** The issues for agents (signed by a device; mounted under /api/v1/issues). What it refuses says what to do instead. */

import {
  type HookSummary,
  hookSourceSchema,
  ISSUE_STATES,
  type IssueChangeResponse,
  type IssueDetail,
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
  trackerKeySchema,
} from "@artifact/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../core/app.ts";
import { Refusal } from "../core/refusal.ts";
import { jsonBody } from "../core/request.ts";
import { createIssue, updateIssue } from "./changes.ts";
import { checkWriter, commentFromComputer, editComment } from "./comments.ts";
import { addIssueFile, pictureResponse } from "./files.ts";
import { askForHook, type HookRow, listHooks } from "./hooks.ts";
import { importIssues } from "./import.ts";
import { needIssue } from "./issues.ts";
import { saveMilestone } from "./milestones.ts";
import { applyPulls } from "./pulls.ts";
import { type IssueRow, issueUrl, keyOf } from "./rows.ts";
import { findComment, issueById, issueDetail, listIssues, pulse, summaries, trackerSummaries } from "./store.ts";
import { needTracker, startTracker, trackerOf } from "./trackers.ts";
import { hookSecret } from "./webhook.ts";

export const issuesApi = new Hono<AppEnv>();

const origin = (c: Context<AppEnv>) => c.get("config").origin;

async function changed(c: Context<AppEnv>, row: IssueRow, notes: string[] = [], status: 200 | 201 = 200) {
  const [issue] = await summaries(c.env.DB, origin(c), [row]);
  return c.json<IssueChangeResponse>({ issue: issue!, notes }, status);
}

/** "open" (the default) is every state but the closed ones; "all"; or some states' names. */
function statesOf(text: string | undefined): IssueState[] | undefined {
  const words = (text ?? "open")
    .toLowerCase()
    .split(",")
    .map((w) => w.trim())
    .filter(Boolean);
  if (words.includes("all")) return undefined;
  return words.flatMap((w) => {
    if (w === "open") return ISSUE_STATES.filter((s) => !isClosed(s));
    if (w === "closed") return ISSUE_STATES.filter(isClosed);
    const s = stateFrom(w);
    if (!s)
      throw new Refusal(400, "bad_state", `There is no state "${w}"; use open, all, or ${ISSUE_STATES.join(", ")}.`);
    return [s];
  });
}

issuesApi.get("/", async (c) => {
  const q = c.req.query();
  const project = q["project"] ? ((await trackerOf(c.var.work, q["project"]))?.project ?? q["project"]) : undefined;
  const parent = q["parent"] ? await needIssue(c.var.work, q["parent"]) : undefined;
  return c.json(
    await listIssues(c.env.DB, origin(c), {
      project,
      states: statesOf(q["state"]),
      labels: q["label"]
        ?.split(",")
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, MAX_ISSUE_LABELS),
      milestone: q["milestone"] === "none" ? null : q["milestone"],
      parent: parent?.id,
      deciding: q["deciding"] === "1",
      text: q["q"],
      since: q["since"],
      limit: Math.min(Math.max(Number(q["limit"] ?? 50) || 50, 1), 500),
    }),
  );
});

issuesApi.post("/", async (c) => {
  const input = await jsonBody(c, issueCreateSchema);
  return changed(c, await createIssue(c.var.work, input), [], 201);
});

/** What a program that shows issues asks again and again, to read them only when something changed. */
issuesApi.get("/pulse", async (c) => c.json({ v: await pulse(c.env.DB) }));

issuesApi.get("/trackers", async (c) => c.json({ trackers: await trackerSummaries(c.env.DB, origin(c)) }));

issuesApi.post("/trackers", async (c) => {
  const { project, key } = await jsonBody(c, z.object({ project: projectSchema, key: trackerKeySchema }));
  const tracker = await startTracker(c.var.work, project, key);
  return c.json({ project: tracker.project, key: tracker.key }, 201);
});

issuesApi.post("/milestones", async (c) => {
  const input = await jsonBody(c, milestoneSchema);
  const { row, created } = await saveMilestone(c.env.DB, {
    ...input,
    project: (await needTracker(c.var.work, input.project)).project,
  });
  return c.json(
    { project: row.project, name: row.name, due: row.due, closed: row.closed_at !== null, created },
    created ? 201 : 200,
  );
});

issuesApi.post("/pulls", async (c) => {
  const { pulls } = await jsonBody(c, z.object({ pulls: z.array(pullSchema).min(1).max(100) }));
  const issues = await applyPulls(c.var.work, pulls);
  return c.json({ pulls: pulls.map((pull, k) => ({ url: pull.url, issues: issues[k]! })) });
});

const hookView = async (c: Context<AppEnv>, h: HookRow): Promise<HookSummary> => ({
  id: h.id,
  source: h.source,
  project: h.project,
  url: `${origin(c)}/hooks/github/${h.id}`,
  approve_url: h.approved_at ? null : `${origin(c)}/issues/settings#github`,
  ...(h.approved_at && h.device_id === c.get("device").id
    ? { secret: await hookSecret(c.env.SESSION_SECRET, h.id) }
    : {}),
  last_at: h.last_at,
  last_result: h.last_result,
});

issuesApi.get("/hooks", async (c) =>
  c.json({ hooks: await Promise.all((await listHooks(c.env.DB)).map((h) => hookView(c, h))) }),
);

issuesApi.post("/hooks", async (c) => {
  const input = await jsonBody(c, z.object({ source: hookSourceSchema, project: projectSchema }));
  const { project } = await needTracker(c.var.work, input.project);
  const { hook, asked } = await askForHook(c.var.work, input.source, project);
  return c.json(await hookView(c, hook), asked ? 201 : 200);
});

issuesApi.post("/files", async (c) => {
  const file = await jsonBody(c, issueFileSchema);
  const path = await addIssueFile(c.env, await needTracker(c.var.work, file.project), file);
  return c.json({ path, url: `${origin(c)}${path}` }, 201);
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
  const row = await needIssue(c.var.work, c.req.param("key"));
  const {
    events: _events,
    refs: _refs,
    comments_raw: _comments,
    ...detail
  } = await issueDetail(c.env.DB, origin(c), row);
  return c.json<IssueDetail>(detail);
});

issuesApi.patch("/:key", async (c) => {
  const issue = await needIssue(c.var.work, c.req.param("key"));
  const { row, notes } = await updateIssue(c.var.work, issue, await jsonBody(c, issueUpdateSchema));
  return changed(c, row, notes);
});

issuesApi.post("/:key/comments", async (c) => {
  const issue = await needIssue(c.var.work, c.req.param("key"));
  const input = await jsonBody(c, issueCommentSchema);
  const id = await commentFromComputer(c.var.work, issue, input);
  const [summary] = await summaries(c.env.DB, origin(c), [(await issueById(c.env.DB, issue.id))!]);
  return c.json({ id, url: `${issueUrl(origin(c), keyOf(issue))}#c-${id}`, issue: summary! }, 201);
});

/** An agent corrects what it wrote itself. */
issuesApi.patch("/:key/comments/:id", async (c) => {
  const issue = await needIssue(c.var.work, c.req.param("key"));
  const { body } = await jsonBody(c, z.object({ body: issueCommentBody }));
  const comment = await findComment(c.env.DB, issue.id, c.req.param("id"));
  if (!comment) throw new Refusal(404, "not_found", `${keyOf(issue)} has no such comment.`);
  checkWriter(c.var.work, comment);
  await editComment(c.var.work, issue, comment.id, body);
  return changed(c, (await issueById(c.env.DB, issue.id))!);
});
