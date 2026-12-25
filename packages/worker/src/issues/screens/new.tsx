import { issueCreateSchema, issueRef, OPEN_STATES, STATE_NAMES, stateFrom } from "@artifact/shared";
import { Hono } from "hono";
import { fromForm, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import { CsrfField } from "../../ui/layout.tsx";
import { createIssue } from "../changes.ts";
import { findIssue } from "../issues.ts";
import { keyOf } from "../rows.ts";
import { type Tracker, trackerCalled, trackersInFull } from "../trackers.ts";
import { ISSUES } from "../words.tsx";
import { LabelPick } from "./label-pick.tsx";
import { IssuePage, query, send } from "./page.tsx";
import { type C, canChange } from "./request.ts";
import { startPage } from "./start.tsx";
import { Writer } from "./writer.tsx";

export const newScreen = new Hono<AppEnv>();

const t = ISSUES;

newScreen.get("/new", passkeyed, async (c) => {
  const { work } = c.var;
  const all = await trackersInFull(work);
  const trackers = all.filter(({ changeable }) => changeable);
  if (!all.length) return startPage(c);
  if (!trackers.length) throw new Refusal(403, "read_only", t.readOnly);
  const ref = issueRef(c.req.query("parent") ?? "");
  const parent = ref && (await findIssue(work, ref));
  const under = parent && trackers.some(({ project }) => project === parent.project) ? parent : undefined;
  const wanted = under?.project ?? c.req.query("project");
  const tracker =
    trackers.find(({ project }) => project === wanted) ?? (trackers.length === 1 ? trackers[0] : undefined);
  return send(
    c,
    <IssuePage c={c} title={t.newIssue}>
      <div style="max-width:720px;margin:0 auto">
        <p class="crumbs">
          <a href={`/issues${query({ project: all.length > 1 ? tracker?.project : undefined })}`}>← {t.title}</a>
        </p>
        <h1>{under ? `${t.newIssue}: ${t.partOf.toLowerCase()} ${keyOf(under)}` : t.newIssue}</h1>
        {trackers.length > 1 && !under && <ProjectPick trackers={trackers} chosen={tracker} />}
        {tracker && <NewIssue c={c} tracker={tracker} parent={under && keyOf(under)} />}
      </div>
    </IssuePage>,
  );
});

const ProjectPick = ({ trackers, chosen }: { trackers: Tracker[]; chosen?: Tracker }) => (
  <form method="get" action="/issues/new" class="filters" data-filters>
    <select name="project" aria-label="Project" required>
      {!chosen && <option value="">In which project?</option>}
      {trackers.map((tracker) => (
        <option value={tracker.project} selected={tracker === chosen}>
          {tracker.project}
        </option>
      ))}
    </select>
    <noscript>
      <button type="submit">Choose</button>
    </noscript>
  </form>
);

/** The address can say what to begin with: ?state=…&milestone=…&label=…. */
function NewIssue({ c, tracker, parent }: { c: C; tracker: Tracker; parent?: string }) {
  const { state: wanted = "", milestone, label } = c.req.query();
  const state = stateFrom(wanted) ?? "todo";
  const milestones = tracker.milestones.filter(({ closed_at }) => !closed_at);
  return (
    <form method="post" action="/issues/new" class="new-issue" data-send>
      <CsrfField token={c.var.viewer.csrf} />
      <input type="hidden" name="project" value={tracker.project} />
      {parent && <input type="hidden" name="parent" value={parent} />}
      <input
        type="text"
        name="title"
        required
        maxlength={300}
        placeholder={t.issueTitle}
        aria-label={t.issueTitle}
        data-draft={`new-title:${tracker.key}`}
        autofocus
      />
      <Writer
        name="body"
        project={tracker.project}
        label={t.description}
        placeholder={t.description}
        rows={8}
        draft={`new-body:${tracker.key}`}
        submit={
          <button type="submit" class="primary">
            {t.create}
          </button>
        }
      >
        <div class="field-row" style="flex-wrap:wrap">
          <select name="state" aria-label={t.state}>
            {OPEN_STATES.map((one) => (
              <option value={one} selected={one === state}>
                {STATE_NAMES[one]}
              </option>
            ))}
          </select>
          <select name="priority" aria-label={t.priority}>
            {t.priorities.map((name, priority) => (
              <option value={String(priority)}>{name}</option>
            ))}
          </select>
          {milestones.length > 0 && (
            <select name="milestone" aria-label={t.milestone}>
              <option value="">{t.noMilestone}</option>
              {milestones.map(({ name }) => (
                <option value={name} selected={name === milestone}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </div>
        <LabelPick labels={tracker.labels} chosen={label ? [label] : []} />
      </Writer>
    </form>
  );
}

newScreen.post("/new", passkeyed, fromForm, async (c) => {
  const f = await formFields(c);
  const project = f.one("project") ?? "";
  const tracker = await trackerCalled(c.var.work, project);
  if (!tracker || !(await canChange(c, tracker.project))) throw new Refusal(403, "read_only", t.readOnly);
  const input = checked(issueCreateSchema, {
    project,
    title: f.one("title"),
    body: f.one("body"),
    state: f.one("state"),
    priority: f.one("priority"),
    parent: f.one("parent") || undefined,
    milestone: f.one("milestone") || undefined,
    labels: f.all("labels").filter((l) => l.trim()),
  });
  return c.redirect(`/issues/${keyOf(await createIssue(c.var.work, input))}`, 303);
});
