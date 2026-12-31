/** What the owner sends from the screens of a sprint, and from that of an issue. */
import { sprintGoal } from "@codesk/shared";
import { type Context, Hono } from "hono";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { safeNext } from "../../core/internal-path.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, type Fields, formFields } from "../../core/request.ts";
import type { Work } from "../../core/work.ts";
import { type IssueRow, keyOf } from "../../issues/rows.ts";
import { KEY, theIssue } from "../../issues/screens/request.ts";
import { needTracker } from "../../issues/trackers.ts";
import { sprintAddress } from "../address.ts";
import { addToPlan, doNow, leaveOpen, move, nameDoer, putBy, setGoal, start, takeOut } from "../sprints.ts";

export const sprintForms = new Hono<AppEnv>();
type C = Context<AppEnv>;

const PLAN = "/p/:project/plan";

/** Back to the screen that the form was on. */
const backTo = (c: C, f: Fields, otherwise: string): Response => {
  const next = safeNext(f.one("back"), c.var.config.origin);
  return c.redirect(/^\/(?:p|issues)\//.test(next) ? next : otherwise, 303);
};

sprintForms.post(`${PLAN}/goal`, onlyOwner, fromForm, async (c) => {
  const f = await formFields(c);
  const { project } = await needTracker(c.var.work, c.req.param("project"));
  await setGoal(c.var.work, project, Number(f.one("n")), checked(sprintGoal, f.one("goal") ?? ""));
  return backTo(c, f, sprintAddress(project, "plan"));
});

/** `seen`: "HAR-3.7" for each issue of it, with the version that they had before them. */
sprintForms.post(`${PLAN}/start`, onlyOwner, fromForm, async (c) => {
  const f = await formFields(c);
  const { project } = await needTracker(c.var.work, c.req.param("project"));
  const seen = f.all("seen").map((one) => one.split(".") as [key: string, version: string]);
  await start(c.var.work, project, new Map(seen.map(([key, version]) => [key, Number(version)])));
  return backTo(c, f, sprintAddress(project));
});

/** What can be done with an issue, as the form names it. */
const DEEDS: Record<string, (work: Work, issue: IssueRow, f: Fields) => Promise<void>> = {
  in: async (work, issue) => void (await addToPlan(work, issue.project, [{ issue }])),
  out: takeOut,
  up: (work, issue) => move(work, issue, -1),
  down: (work, issue) => move(work, issue, 1),
  by: putBy,
  now: (work, issue, f) => doNow(work, issue, Number(f.one("version"))),
  leave: leaveOpen,
};

async function itsIssue(c: C): Promise<IssueRow> {
  const issue = await theIssue(c);
  if (issue) return issue;
  throw new Refusal(404, "not_found", "There is no such issue (any more).");
}

sprintForms.post(`/issues${KEY}/sprint`, onlyOwner, fromForm, async (c) => {
  const issue = await itsIssue(c);
  const f = await formFields(c);
  const what = f.one("what") ?? "";
  if (!Object.hasOwn(DEEDS, what)) throw new Refusal(400, "bad_request", "There is no such thing to do.");
  await DEEDS[what]!(c.var.work, issue, f);
  return backTo(c, f, `/issues/${keyOf(issue)}`);
});

/** Who does it; nobody: an agent. */
sprintForms.post(`/issues${KEY}/doer`, onlyOwner, fromForm, async (c) => {
  const issue = await itsIssue(c);
  const f = await formFields(c);
  await nameDoer(c.var.work, issue, f.one("doer") || null);
  return backTo(c, f, `/issues/${keyOf(issue)}`);
});
