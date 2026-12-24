/** A part of the settings: the milestones of a project. */
import { milestoneSchema } from "@artifact/shared";
import { Hono } from "hono";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import { CsrfField } from "../../ui/layout.tsx";
import { deleteMilestone, saveMilestone } from "../milestones.ts";
import { type MilestoneWithCounts, type Tracker, trackerCalled } from "../trackers.ts";
import { query } from "./page.tsx";

export const milestoneSettings = new Hono<AppEnv>();

export const MilestonesSection = ({ tracker, csrf }: { tracker: Tracker; csrf: string }) => (
  <section class="section" data-part={`milestones-${tracker.key}`}>
    <div class="section-head">
      <div>
        <h2>Milestones of {tracker.project}</h2>
        <p>A goal that several issues lead to.</p>
      </div>
    </div>
    <ul class="rows">
      {tracker.milestones.map((milestone) => (
        <Milestone milestone={milestone} csrf={csrf} />
      ))}
    </ul>
    <form
      method="post"
      action="/issues/settings/milestone"
      class="field-row"
      style="margin-top:var(--space-3)"
      data-send
    >
      <CsrfField token={csrf} />
      <input type="hidden" name="project" value={tracker.project} />
      <input
        type="text"
        name="name"
        required
        maxlength={100}
        placeholder="A new milestone"
        aria-label="A new milestone"
      />
      <input
        type="date"
        name="due"
        aria-label="Due"
        style="flex:0 1 160px;font:inherit;padding:6px var(--space-2);border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--surface);color:var(--text)"
      />
      <button type="submit">Add</button>
    </form>
  </section>
);

function Milestone({ milestone, csrf }: { milestone: MilestoneWithCounts; csrf: string }) {
  const { id, project, name, body, due, closed_at, done, total } = milestone;
  return (
    <li>
      <div class="main">
        <a class="title" href={`/issues${query({ project, milestone: name })}`}>
          {name}
        </a>{" "}
        {closed_at && <span class="badge">closed</span>}
        <div class="desc">
          {done} of {total} done{due ? ` · due ${due}` : ""}
          {body ? ` · ${body.slice(0, 200)}` : ""}
        </div>
      </div>
      <div class="side">
        <form class="inline" method="post" action="/issues/settings/milestone" data-send>
          <CsrfField token={csrf} />
          <input type="hidden" name="project" value={project} />
          <input type="hidden" name="name" value={name} />
          <input type="hidden" name="closed" value={closed_at ? "0" : "1"} />
          <button type="submit" class="quiet">
            {closed_at ? "Open again" : "Close"}
          </button>
        </form>
        <form
          class="inline"
          method="post"
          action="/issues/settings/milestone/delete"
          data-send
          data-confirm={`Delete the milestone “${name}”? Its issues stay.`}
        >
          <CsrfField token={csrf} />
          <input type="hidden" name="id" value={id} />
          <button type="submit" class="danger">
            Delete
          </button>
        </form>
      </div>
    </li>
  );
}

milestoneSettings.post("/settings/milestone", onlyOwner, fromForm, async (c) => {
  const f = await formFields(c);
  const closed = f.one("closed");
  const input = checked(milestoneSchema, {
    project: f.one("project"),
    name: f.one("name"),
    due: f.one("due") || undefined,
    closed: closed === undefined ? undefined : closed === "1",
  });
  if (!(await trackerCalled(c.var.work, input.project)))
    throw new Refusal(404, "not_found", "There is no such project.");
  await saveMilestone(c.var.work.db, input);
  return c.redirect("/issues/settings", 303);
});

milestoneSettings.post("/settings/milestone/delete", onlyOwner, fromForm, async (c) => {
  await deleteMilestone(c.var.work, (await formFields(c)).one("id") ?? "");
  return c.redirect("/issues/settings", 303);
});
