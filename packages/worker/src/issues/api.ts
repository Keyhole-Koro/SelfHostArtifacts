/** The issues for agents (signed by a device; mounted under /api/v1/issues). What it refuses says what to do instead. */
import {
  CLOSED_STATES,
  type HookSummary,
  hookSourceSchema,
  ISSUE_STATES,
  type IssueChangeResponse,
  type IssueCommentResponse,
  type IssueDetail,
  type IssueListResponse,
  type IssueNextResponse,
  type IssuePulse,
  type IssueState,
  type IssueTakesResponse,
  issueCommentEditSchema,
  issueCommentSchema,
  issueCreateSchema,
  issueDeckSchema,
  issueFileSchema,
  issueImportSchema,
  issueNextSchema,
  issueTakesSchema,
  issueUpdateSchema,
  issueWorkAllSchema,
  issueWorkSchema,
  MAX_ISSUE_LABELS,
  milestoneSchema,
  OPEN_STATES,
  projectSchema,
  pullSchema,
  type RunRuleSummary,
  runRuleSchema,
  stateFrom,
  type TrackerSummary,
  trackerKeySchema,
} from "@codesk/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { setDeck, setTakes } from "../accounts/store.ts";
import type { AppEnv } from "../core/app.ts";
import { Refusal } from "../core/refusal.ts";
import { jsonBody, limitOf } from "../core/request.ts";
import { noteOn } from "../fronts/note.ts";
import { projectAddress } from "../ui/frame.ts";
import { createIssue, updateIssue } from "./changes.ts";
import { checkWriter, commentFromComputer, editComment } from "./comments.ts";
import { wholeIssue } from "./detail.ts";
import { addUploaded, findPicture } from "./files.ts";
import { askForHook, type HookRow, listHooks } from "./hooks.ts";
import { importIssues } from "./import.ts";
import { needIssue } from "./issues.ts";
import { listIssues, pulse } from "./lists.ts";
import { saveMilestone } from "./milestones.ts";
import { applyPulls } from "./pulls.ts";
import { tellAllWork, tellWork } from "./reports.ts";
import { takeNext } from "./reviewed.ts";
import { type IssueRow, issueUrl, keyOf } from "./rows.ts";
import { askForRuns, listRunRules, pageOfRule, type RunRuleRow } from "./run-rules.ts";
import { pictureResponse } from "./screens/files.ts";
import { asItIs, findComment } from "./store.ts";
import { summaries } from "./summaries.ts";
import { needTracker, startTracker, type Tracker, trackerOf, trackersInFull } from "./trackers.ts";
import { hookSecret, hookUrl } from "./webhook.ts";
import { workList } from "./work.ts";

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
    if (word === "open") return OPEN_STATES;
    if (word === "closed") return CLOSED_STATES;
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
      reviewed: q["reviewed"] === undefined ? undefined : q["reviewed"] === "1",
      accepted: q["accepted"] === "1",
      text: q["q"],
      since: q["since"],
    },
    { limit: limitOf(c, 50, 500) },
  );
  const [issues, noted] = await Promise.all([summaries(work, rows), noteOn(work, project, "list")]);
  return c.json<IssueListResponse>({ issues, counts, more, ...noted });
});

/** The answer to a change: the issue as it stands now. */
async function changed(c: C, row: IssueRow, notes: string[] = [], status: 200 | 201 = 200): Promise<Response> {
  const { work } = c.var;
  const [[issue], noted] = await Promise.all([summaries(work, [row]), noteOn(work, row.project, "change")]);
  return c.json<IssueChangeResponse>({ issue: issue!, notes, ...noted }, status);
}

issuesApi.post("/", async (c) => {
  const input = await jsonBody(c, issueCreateSchema);
  return changed(c, await createIssue(c.var.work, input), [], 201);
});

/**
 * What a program that shows issues asks again and again, to read them only when something changed: `v` for the issues,
 * `w` for the conversations that work on them.
 */
issuesApi.get("/pulse", async (c) => c.json<IssuePulse>(await pulse(c.var.work)));

/** All conversations that work on issues. Before "/:key", for which "work" would be no issue. */
issuesApi.get("/work", async (c) => c.json(await workList(c.var.work)));

/** All of this computer's, for one Deck. */
issuesApi.post("/work", async (c) => c.json(await tellAllWork(c.var.work, await jsonBody(c, issueWorkAllSchema))));

/** Where one starts work on an issue on this computer. Only the computer itself says it. */
issuesApi.post("/deck", async (c) => {
  const { url } = await jsonBody(c, issueDeckSchema);
  const { id, name } = c.var.device;
  await setDeck(c.var.work.db, id, url);
  return c.json({ computer: name, deck: url });
});

/** The next issue that the owner has reviewed. From now on it is the work of whoever asks. */
issuesApi.post("/next", async (c) => {
  const { work } = c.var;
  const { taken, waiting } = await takeNext(work, await jsonBody(c, issueNextSchema));
  const issue = taken ? (await wholeIssue(work, taken)).issue : null;
  return c.json<IssueNextResponse>({ issue, waiting });
});

/** That this computer asks for the next one by itself, again and again. It says so once more while it does. */
issuesApi.post("/takes", async (c) => {
  const { projects } = await jsonBody(c, issueTakesSchema);
  const { id, name } = c.var.device;
  await setTakes(c.var.work.db, id, projects, new Date().toISOString());
  return c.json<IssueTakesResponse>({ computer: name, projects });
});

const trackerView = (c: C, { project, key, open, deciding, milestones, labels }: Tracker): TrackerSummary => ({
  project,
  key,
  url: `${c.var.config.origin}${projectAddress(project)}/issues`,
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
  const { name, due, closed_at, created } = await saveMilestone(c.var.work, { ...input, project });
  return c.json({ project, name, due, closed: closed_at !== null, created }, created ? 201 : 200);
});

issuesApi.post("/pulls", async (c) => {
  const { pulls } = await jsonBody(c, z.object({ pulls: z.array(pullSchema).min(1).max(100) }));
  const issues = await applyPulls(c.var.work, pulls);
  return c.json({ pulls: pulls.map(({ url }, n) => ({ url, issues: issues[n]! })) });
});

/** Where the owner says yes to what a computer asks for. */
const approveUrl = (c: C, project: string | null, section: "github" | "runs"): string =>
  `${c.var.config.origin}/projects/${encodeURIComponent(project ?? "")}#${section}`;

const hookView = async (c: C, hook: HookRow): Promise<HookSummary> => {
  const { id, source, project, approved_at, device_id, last_at, last_result } = hook;
  const { origin } = c.var.config;
  return {
    id,
    source,
    project,
    url: hookUrl(origin, id),
    approve_url: approved_at ? null : approveUrl(c, project, "github"),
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

const runRuleView = (c: C, rule: RunRuleRow): RunRuleSummary => {
  const { id, project, source, workflow, run_name, over_name, step_name, priority, question, approved_at } = rule;
  const [labels, choices] = [JSON.parse(rule.labels), JSON.parse(rule.choices)];
  const approve_url = approved_at ? null : approveUrl(c, project, "runs");
  const names = { run_name, over_name, step_name };
  const page = pageOfRule(rule);
  return { id, project, source, workflow, ...names, priority, labels, question, choices, page, approve_url };
};

/** The runs of workflows that make issues. */
issuesApi.get("/runs", async (c) => {
  const rules = await listRunRules(c.var.work.db);
  return c.json({ runs: rules.map((rule) => runRuleView(c, rule)) });
});

issuesApi.post("/runs", async (c) => {
  const input = await jsonBody(c, runRuleSchema);
  const { project } = await needTracker(c.var.work, input.project);
  const { rule, asked } = await askForRuns(c.var.work, { ...input, project });
  return c.json(runRuleView(c, rule), asked ? 201 : 200);
});

issuesApi.post("/files", async (c) => {
  const file = await jsonBody(c, issueFileSchema);
  const { project } = await needTracker(c.var.work, file.project);
  const path = await addUploaded(c.var.work, project, file);
  return c.json({ path, url: `${c.var.config.origin}${path}` }, 201);
});

issuesApi.get("/files/:name{[0-9a-f]{64}\\.[a-z]+}", async (c) => {
  const [sha256, kind] = c.req.param("name").split(".");
  const file = await findPicture(c.var.work, sha256!);
  if (!file) throw new Refusal(404, "not_found", "No issue has this picture.");
  return pictureResponse(file, kind!);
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
  const input = await jsonBody(c, issueCommentSchema);
  const id = await commentFromComputer(work, issue, input);
  const [[now], noted] = await Promise.all([
    summaries(work, [await asItIs(work.db, issue.id)]),
    // What a person wrote themselves is answered to them, and the note is for agents.
    input.as_me ? {} : noteOn(work, issue.project, "change"),
  ]);
  const url = `${issueUrl(work.config.origin, keyOf(issue))}#c-${id}`;
  return c.json<IssueCommentResponse>({ id, url, issue: now!, ...noted }, 201);
});

/** A program tells of a conversation that works on the issue, which changes nothing of the issue. */
issuesApi.post("/:key/work", async (c) => {
  const issue = await needIssue(c.var.work, c.req.param("key"));
  return c.json(await tellWork(c.var.work, issue, await jsonBody(c, issueWorkSchema)));
});

/** An agent corrects what it wrote itself. */
issuesApi.patch("/:key/comments/:id", async (c) => {
  const { work } = c.var;
  const issue = await needIssue(work, c.req.param("key"));
  const input = await jsonBody(c, issueCommentEditSchema);
  const comment = await findComment(work.db, issue.id, c.req.param("id"));
  if (!comment) throw new Refusal(404, "not_found", `${keyOf(issue)} has no such comment.`);
  checkWriter(work, comment);
  await editComment(work, issue, comment.id, input);
  return changed(c, await asItIs(work.db, issue.id));
});
