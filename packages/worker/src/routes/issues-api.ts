/** The issues for agents (signed by a device; mounted under /api/v1/issues). What it refuses says what to do instead. */
import {
  ISSUE_STATES,
  isClosed,
  issueCommentBody,
  issueCommentSchema,
  issueCreateSchema,
  issueFileSchema,
  issueImportSchema,
  issueUpdateSchema,
  milestoneSchema,
  projectSchema,
  pullSchema,
  stateFrom,
  trackerKeySchema,
  type IssueChangeResponse,
  type IssueDetail,
  type IssueState,
} from "@artifact/shared";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app-env.ts";
import { recordAuditEvent } from "../db/audit.ts";
import { addIssueFile, pictureResponse } from "../db/issue-files.ts";
import { importIssues } from "../db/issue-import.ts";
import { applyPull } from "../db/issue-pulls.ts";
import {
  IssueProblem,
  addIssueComment,
  createIssue,
  createTracker,
  editIssueComment,
  getIssueComment,
  issueById,
  issueDetail,
  issueUrl,
  keyOf,
  listIssues,
  needIssue,
  saveMilestone,
  summaries,
  trackerOf,
  trackerSummaries,
  updateIssue,
  type IssueActor,
  type IssueRow,
} from "../db/issues.ts";
import { getUser } from "../db/users.ts";
import { apiError } from "../lib/api-error.ts";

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
  if (!parsed.success) throw new IssueProblem(400, "bad_request", parsed.error.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; "));
  return parsed.data;
}

const agent = (c: Context<AppEnv>): IssueActor => ({ userId: null, deviceId: c.get("device").id, name: c.get("device").name });
const origin = (c: Context<AppEnv>) => c.get("config").origin;

async function changed(c: Context<AppEnv>, row: IssueRow, notes: string[] = [], status: 200 | 201 = 200) {
  const [issue] = await summaries(c.env.DB, origin(c), [row]);
  return c.json<IssueChangeResponse>({ issue: issue!, notes }, status);
}

/** "open" (the default) is every state but the closed ones; "all"; or some states' names. */
function statesOf(text: string | undefined): IssueState[] | undefined {
  const words = (text ?? "open").split(",").map((w) => w.trim()).filter(Boolean);
  if (words.includes("all")) return undefined;
  return words.flatMap((w) => {
    if (w === "open") return ISSUE_STATES.filter((s) => !isClosed(s));
    if (w === "closed") return ISSUE_STATES.filter(isClosed);
    const s = stateFrom(w);
    if (!s) throw new IssueProblem(400, "bad_state", `There is no state "${w}"; use open, all, or ${ISSUE_STATES.join(", ")}.`);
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
      labels: q["label"]?.split(",").map((l) => l.trim()).filter(Boolean),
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

issuesApi.get("/trackers", async (c) => c.json({ trackers: await trackerSummaries(c.env.DB, origin(c)) }));

issuesApi.post("/trackers", async (c) => {
  const { project, key } = await read(c, z.object({ project: projectSchema, key: trackerKeySchema }));
  const tracker = await createTracker(c.env.DB, project, key);
  const device = c.get("device");
  await recordAuditEvent(c, { actorType: "device", actorId: device.id, actorLabel: device.name, action: "issue.tracker_create", targetType: "project", targetId: tracker.project, metadata: { key: tracker.key } });
  return c.json({ project: tracker.project, key: tracker.key }, 201);
});

issuesApi.post("/milestones", async (c) => {
  const input = await read(c, milestoneSchema);
  const tracker = await trackerOf(c.env.DB, input.project);
  if (!tracker) throw new IssueProblem(404, "no_tracker", `The project ${input.project} keeps no issues yet.`);
  const { row, created } = await saveMilestone(c.env.DB, { ...input, project: tracker.project });
  return c.json({ project: row.project, name: row.name, due: row.due, closed: row.closed_at !== null, created }, created ? 201 : 200);
});

issuesApi.post("/pulls", async (c) => {
  const { pulls } = await read(c, z.object({ pulls: z.array(pullSchema).min(1).max(100) }));
  const results = [];
  for (const pull of pulls) results.push({ url: pull.url, issues: await applyPull(c.env.DB, pull, { userId: null, deviceId: c.get("device").id, name: pull.by ?? "GitHub" }) });
  return c.json({ pulls: results });
});

issuesApi.post("/files", async (c) => {
  const path = await addIssueFile(c.env, await read(c, issueFileSchema));
  return c.json({ path, url: `${origin(c)}${path}` }, 201);
});

issuesApi.get("/files/:name{[0-9a-f]{64}\\.[a-z]+}", async (c) => {
  const name = c.req.param("name");
  const object = await c.env.BLOBS.get(`blobs/${name.slice(0, 64)}`);
  if (!object || !(await c.env.DB.prepare("select 1 from issue_files where sha256 = ?").bind(name.slice(0, 64)).first())) throw new IssueProblem(404, "not_found", "No issue has this picture.");
  return pictureResponse(object, name);
});

issuesApi.post("/import", async (c) => {
  const input = await read(c, issueImportSchema);
  const report = await importIssues(c.env.DB, origin(c), input, agent(c), c.req.query("force") === "1");
  const device = c.get("device");
  await recordAuditEvent(c, {
    actorType: "device", actorId: device.id, actorLabel: device.name, action: "issue.import", targetType: "project", targetId: input.project,
    metadata: { from: input.from, issues: report.issues, comments: report.comments },
  });
  return c.json(report);
});

issuesApi.get("/:key", async (c) => {
  const row = await needIssue(c.env.DB, c.req.param("key"));
  const { events: _events, refs: _refs, ...detail } = await issueDetail(c.env.DB, origin(c), row);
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
  let decides = false;
  if (input.as_me) {
    const device = c.get("device");
    const user = device.userId ? await getUser(c.env.DB, device.userId) : null;
    if (!user) throw new IssueProblem(400, "nobody", "This computer belongs to nobody, so nobody can write through it. Pair it again.");
    if (input.ask) throw new IssueProblem(400, "bad_request", "A question for the owner is asked by an agent, not by a person.");
    decides = input.decides === true;
    if (decides && user.role !== "root") throw new IssueProblem(403, "not_owner", "Only the owner decides.");
    if (decides && !issue.decision_at) throw new IssueProblem(409, "nothing_asked", `${keyOf(issue)} waits for no decision (any more).`);
    actor = { userId: user.id, deviceId: device.id, name: user.name };
    // Through a computer one cannot tell the person from an agent on it for sure, so the log keeps who it came from.
    if (decides) await recordAuditEvent(c, { actorType: "device", actorId: device.id, actorLabel: device.name, action: "issue.decide", targetType: "issue", targetId: keyOf(issue) });
  }
  const id = await addIssueComment(c.env.DB, origin(c), issue, { body: input.body, replyTo: input.reply_to, asks: input.ask, choices: input.choices, answers: decides }, actor);
  const [summary] = await summaries(c.env.DB, origin(c), [(await issueById(c.env.DB, issue.id))!]);
  return c.json({ id, url: `${issueUrl(origin(c), keyOf(issue))}#c-${id}`, issue: summary! }, 201);
});

/** An agent corrects what it wrote itself. */
issuesApi.patch("/:key/comments/:id", async (c) => {
  const issue = await needIssue(c.env.DB, c.req.param("key"));
  const { body } = await read(c, z.object({ body: issueCommentBody }));
  const comment = await getIssueComment(c.env.DB, c.req.param("id"));
  if (!comment || comment.issue_id !== issue.id) throw new IssueProblem(404, "not_found", `${keyOf(issue)} has no such comment.`);
  if (comment.author_user !== null || comment.author_device !== c.get("device").id) throw new IssueProblem(403, "not_yours", "Only who wrote a comment can change it.");
  await editIssueComment(c.env.DB, origin(c), issue.id, comment.id, body);
  return changed(c, (await issueById(c.env.DB, issue.id))!);
});

