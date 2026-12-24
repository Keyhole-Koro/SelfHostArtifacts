/** The settings of issues, for the owner. */
import { projectSchema, trackerKeySchema } from "@artifact/shared";
import { Hono } from "hono";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import { listProjects } from "../../pages/lists.ts";
import { CsrfField, Time } from "../../ui/layout.tsx";
import { type IssueRow, keyOf } from "../rows.ts";
import { issueEvenDeleted } from "../store.ts";
import { startTracker, type Tracker, trackersInFull } from "../trackers.ts";
import { restoreIssue, trashedIssues } from "../trash.ts";
import { ISSUES } from "../words.tsx";
import { IssuePage, query, send } from "./page.tsx";
import { GitHubSection, githubSettings, hooksToEnter } from "./settings-github.tsx";
import { MilestonesSection, milestoneSettings } from "./settings-milestones.tsx";
import { StartTracker } from "./start.tsx";

export const settingsScreen = new Hono<AppEnv>();
settingsScreen.route("/", milestoneSettings);
settingsScreen.route("/", githubSettings);

const t = ISSUES;

settingsScreen.get("/settings", onlyOwner, async (c) => {
  const { work, viewer, config } = c.var;
  const { csrf } = viewer;
  const [trackers, projects, trash, hooks] = await Promise.all([
    trackersInFull(work),
    listProjects(work),
    trashedIssues(work.db),
    hooksToEnter(work),
  ]);
  const without = projects.flatMap(({ project }) =>
    project && !trackers.some((tracker) => tracker.project === project) ? [project] : [],
  );
  return send(
    c,
    <IssuePage c={c} title={`${t.title} · Settings`}>
      <p class="crumbs">
        <a href="/issues">← {t.title}</a>
      </p>
      <h1>{t.title} · Settings</h1>
      <div id="live">
        <TrackersSection trackers={trackers} without={without} csrf={csrf} />
        {trackers.map((tracker) => (
          <MilestonesSection tracker={tracker} csrf={csrf} />
        ))}
        <GitHubSection hooks={hooks} trackers={trackers} csrf={csrf} />
        <div data-part="trash">
          {trash.length > 0 && <TrashSection issues={trash} days={config.trashDays} csrf={csrf} />}
        </div>
      </div>
    </IssuePage>,
  );
});

/** `without`: the projects that keep no issues yet. */
const TrackersSection = ({ trackers, without, csrf }: { trackers: Tracker[]; without: string[]; csrf: string }) => (
  <section class="section" data-part="trackers">
    <div class="section-head">
      <div>
        <h2>Projects that keep issues</h2>
      </div>
    </div>
    {trackers.length > 0 && (
      <ul class="rows">
        {trackers.map(({ project, key, open }) => (
          <li>
            <div class="main">
              <a class="title" href={`/issues${query({ project })}`}>
                {project}
              </a>{" "}
              <span class="badge">{key}</span>
            </div>
            <div class="side">{t.lead(open)}</div>
          </li>
        ))}
      </ul>
    )}
    <div style="margin-top:var(--space-4)">
      <StartTracker csrf={csrf} projects={without} />
    </div>
  </section>
);

const TrashSection = ({ issues, days, csrf }: { issues: IssueRow[]; days: number; csrf: string }) => (
  <section class="section">
    <div class="section-head">
      <div>
        <h2>Deleted issues</h2>
        <p>Gone for good {days} days after they were deleted.</p>
      </div>
    </div>
    <ul class="rows">
      {issues.map((issue) => (
        <li>
          <div class="main">
            <span class="ikey">{keyOf(issue)}</span> {issue.title}
          </div>
          <div class="side">
            <Time iso={issue.deleted_at!} />
            <form class="inline" method="post" action="/issues/settings/restore" data-send>
              <CsrfField token={csrf} />
              <input type="hidden" name="id" value={issue.id} />
              <button type="submit" class="quiet">
                Bring back
              </button>
            </form>
          </div>
        </li>
      ))}
    </ul>
  </section>
);

settingsScreen.post("/settings/tracker", onlyOwner, fromForm, async (c) => {
  const f = await formFields(c);
  const project = checked(projectSchema, f.one("project"));
  const tracker = await startTracker(c.var.work, project, checked(trackerKeySchema, f.one("key")));
  return c.redirect(`/issues${query({ project: tracker.project })}`, 303);
});

settingsScreen.post("/settings/restore", onlyOwner, fromForm, async (c) => {
  const issue = await issueEvenDeleted(c.var.work.db, (await formFields(c)).one("id") ?? "");
  if (!issue) throw new Refusal(404, "not_found", "There is no such issue any more.");
  await restoreIssue(c.var.work, issue);
  return c.redirect(`/issues/${keyOf(issue)}`, 303);
});
