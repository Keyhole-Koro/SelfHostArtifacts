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
import type { AppEnv } from "../app-env.ts";
import { recordAuditEvent } from "../db/audit.ts";
import {
  addIssueComment,
  createIssue,
  editIssueComment,
  getIssueComment,
  saveMilestone,
  updateIssue,
} from "../db/issue-changes.ts";
import { addIssueFile, pictureResponse } from "../db/issue-files.ts";
import { addHook, type HookRow, hookOf, listHooks } from "../db/issue-hooks.ts";
import { importIssues } from "../db/issue-import.ts";
import { applyPulls } from "../db/issue-pulls.ts";
import {
  createTracker,
  type IssueActor,
  IssueProblem,
  type IssueRow,
  issueById,
  issueDetail,
  issueUrl,
  keyOf,
  listIssues,
  needIssue,
  pulse,
  summaries,
  type TrackerRow,
  trackerOf,
  trackerSummaries,
} from "../db/issues.ts";
import { getUser } from "../db/users.ts";
import { apiError } from "../lib/api-error.ts";
import { hookSecret } from "./hooks.ts";

export const issuesApi = new Hono<AppEnv>();

issuesApi.onError((e, c) => {
  if (e instanceof IssueProblem) return apiError(c, e.status, e.code, e.message);
  throw e;
});

async function read<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.output<S>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new IssueProblem(400, "bad_request", "The body must be JSON.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new IssueProblem(
      400,
      "bad_request",
      parsed.error.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; "),
    );
  return parsed.data;
}

const agent = (c: Context<AppEnv>): IssueActor => ({
  userId: null,
  deviceId: c.get("device").id,
  name: c.get("device").name,
});
const origin = (c: Context<AppEnv>) => c.get("config").origin;

async function changed(c: Context<AppEnv>, row: IssueRow, notes: string[] = [], status: 200 | 201 = 200) {
  const [issue] = await summaries(c.env.DB, origin(c), [row]);
  return c.json<IssueChangeResponse>({ issue: issue!, notes }, status);
}

async function needTracker(c: Context<AppEnv>, project: string): Promise<TrackerRow> {
  const tracker = await trackerOf(c.env.DB, project);
  if (!tracker) throw new IssueProblem(404, "no_tracker", `The project ${project} keeps no issues yet.`);
  return tracker;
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
      throw new IssueProblem(
        400,
        "bad_state",
        `There is no state "${w}"; use open, all, or ${ISSUE_STATES.join(", ")}.`,
      );
    return [s];
  });
}

issuesApi.get("/", async (c) => {
  const q = c.req.query();
  const project = q["project"] ? ((await trackerOf(c.env.DB, q["project"]))?.project ?? q["project"]) : undefined;
  const parent = q["parent"] ? await needIssue(c.env.DB, q["parent"]) : undefined;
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
  const input = await read(c, issueCreateSchema);
  return changed(c, await createIssue(c.env.DB, origin(c), input, agent(c)), [], 201);
});

/** What a program that shows issues asks again and again, to read them only when something changed. */
issuesApi.get("/pulse", async (c) => c.json({ v: await pulse(c.env.DB) }));

issuesApi.get("/trackers", async (c) => c.json({ trackers: await trackerSummaries(c.env.DB, origin(c)) }));

issuesApi.post("/trackers", async (c) => {
  const { project, key } = await read(c, z.object({ project: projectSchema, key: trackerKeySchema }));
  const tracker = await createTracker(c.env.DB, project, key);
  const device = c.get("device");
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "issue.tracker_create",
    targetType: "project",
    targetId: tracker.project,
    metadata: { key: tracker.key },
  });
  return c.json({ project: tracker.project, key: tracker.key }, 201);
});

issuesApi.post("/milestones", async (c) => {
  const input = await read(c, milestoneSchema);
  const { row, created } = await saveMilestone(c.env.DB, {
    ...input,
    project: (await needTracker(c, input.project)).project,
  });
  return c.json(
    { project: row.project, name: row.name, due: row.due, closed: row.closed_at !== null, created },
    created ? 201 : 200,
  );
});

issuesApi.post("/pulls", async (c) => {
  const { pulls } = await read(c, z.object({ pulls: z.array(pullSchema).min(1).max(100) }));
  const issues = await applyPulls(c.env.DB, pulls, (pull) => ({
    userId: null,
    deviceId: c.get("device").id,
    name: pull.by ?? "GitHub",
  }));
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

/** A computer asks that GitHub may tell of a repository. Asked again, it is the same request, or what the owner said yes to. */
issuesApi.post("/hooks", async (c) => {
  const input = await read(c, z.object({ source: hookSourceSchema, project: projectSchema }));
  const { project } = await needTracker(c, input.project);
  const device = c.get("device");
  const before = await hookOf(c.env.DB, input.source, project, device.id);
  if (before) return c.json(await hookView(c, before));
  const hook = await addHook(c.env.DB, input.source, project, device.id);
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "issue.hook_ask",
    targetType: "hook",
    targetId: hook.id,
    metadata: { source: hook.source, project },
  });
  return c.json(await hookView(c, hook), 201);
});

issuesApi.post("/files", async (c) => {
  const file = await read(c, issueFileSchema);
  const path = await addIssueFile(c.env, await needTracker(c, file.project), file);
  return c.json({ path, url: `${origin(c)}${path}` }, 201);
});

issuesApi.get("/files/:name{[0-9a-f]{64}\\.[a-z]+}", async (c) => {
  const name = c.req.param("name");
  const object = await c.env.BLOBS.get(`blobs/${name.slice(0, 64)}`);
  if (
    !object ||
    !(await c.env.DB.prepare("select 1 from issue_files where sha256 = ?").bind(name.slice(0, 64)).first())
  )
    throw new IssueProblem(404, "not_found", "No issue has this picture.");
  return pictureResponse(object, name);
});

issuesApi.post("/import", async (c) => {
  const input = await read(c, issueImportSchema);
  const report = await importIssues(c.env.DB, origin(c), input, agent(c), c.req.query("force") === "1");
  const device = c.get("device");
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "issue.import",
    targetType: "project",
    targetId: input.project,
    metadata: { from: input.from, issues: report.issues, comments: report.comments },
  });
  return c.json(report);
});

issuesApi.get("/:key", async (c) => {
  const row = await needIssue(c.env.DB, c.req.param("key"));
  const {
    events: _events,
    refs: _refs,
    comments_raw: _comments,
    ...detail
  } = await issueDetail(c.env.DB, origin(c), row);
  return c.json<IssueDetail>(detail);
});

issuesApi.patch("/:key", async (c) => {
  const issue = await needIssue(c.env.DB, c.req.param("key"));
  const { row, notes } = await updateIssue(c.env.DB, origin(c), issue, await read(c, issueUpdateSchema), agent(c));
  return changed(c, row, notes);
});

issuesApi.post("/:key/comments", async (c) => {
  const issue = await needIssue(c.env.DB, c.req.param("key"));
  const input = await read(c, issueCommentSchema);
  let actor = agent(c);
  if (input.ask && input.settles) throw new IssueProblem(400, "bad_request", "A comment asks or settles, not both.");
  if (input.decides && !input.as_me)
    throw new IssueProblem(
      400,
      "bad_request",
      "Only the owner decides. To record what they decided elsewhere, send settles.",
    );
  if (input.as_me) {
    const device = c.get("device");
    const user = device.userId ? await getUser(c.env.DB, device.userId) : null;
    if (!user)
      throw new IssueProblem(
        400,
        "nobody",
        "This computer belongs to nobody, so nobody can write through it. Pair it again.",
      );
    if (input.ask)
      throw new IssueProblem(400, "bad_request", "A question for the owner is asked by an agent, not by a person.");
    if (input.decides && user.role !== "root") throw new IssueProblem(403, "not_owner", "Only the owner decides.");
    actor = { userId: user.id, deviceId: device.id, name: user.name };
  }
  const settles = input.decides ? "decided" : input.settles ? "told" : undefined;
  const id = await addIssueComment(
    c.env.DB,
    origin(c),
    issue,
    { body: input.body, replyTo: input.reply_to, asks: input.ask, choices: input.choices, settles, asOf: input.as_of },
    actor,
  );
  // Through a computer one cannot tell the person from an agent on it for sure, so the log keeps who it came from.
  if (input.decides) {
    const device = c.get("device");
    await recordAuditEvent(c, {
      actorType: "device",
      actorId: device.id,
      actorLabel: device.name,
      action: "issue.decide",
      targetType: "issue",
      targetId: keyOf(issue),
    });
  }
  const [summary] = await summaries(c.env.DB, origin(c), [(await issueById(c.env.DB, issue.id))!]);
  return c.json({ id, url: `${issueUrl(origin(c), keyOf(issue))}#c-${id}`, issue: summary! }, 201);
});

/** An agent corrects what it wrote itself. */
issuesApi.patch("/:key/comments/:id", async (c) => {
  const issue = await needIssue(c.env.DB, c.req.param("key"));
  const { body } = await read(c, z.object({ body: issueCommentBody }));
  const comment = await getIssueComment(c.env.DB, issue.id, c.req.param("id"));
  if (!comment) throw new IssueProblem(404, "not_found", `${keyOf(issue)} has no such comment.`);
  if (comment.author_user !== null || comment.author_device !== c.get("device").id)
    throw new IssueProblem(403, "not_yours", "Only who wrote a comment can change it.");
  await editIssueComment(c.env.DB, origin(c), issue, comment.id, body);
  return changed(c, (await issueById(c.env.DB, issue.id))!);
});
