import { suggestKey, trackerKeySchema } from "@artifact/shared";
import { Hono } from "hono";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { checked, formFields } from "../../core/request.ts";
import type { Work } from "../../core/work.ts";
import { projectNamed } from "../../projects/projects.ts";
import { backTo } from "../../settings/frame.ts";
import { field } from "../../ui/forms.ts";
import { settingsAddress } from "../../ui/frame.ts";
import { type Html, html } from "../../ui/html.ts";
import { form, more, title } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { startTracker, trackersInFull } from "../trackers.ts";
import { githubSettings } from "./settings-github.ts";
import { milestoneSettings, milestonesSection } from "./settings-milestones.ts";
import { ISSUE_SETTINGS_WORDS } from "./settings-words.ts";

/** What the owner sets about the issues of a project, as sections of the project's settings, and what their forms do. */
export const issueSettings = new Hono<AppEnv>();
issueSettings.route("/", milestoneSettings);
issueSettings.route("/", githubSettings);

export { githubSection } from "./settings-github.ts";

export async function issuesSection(work: Work, screen: Screen, project: string): Promise<Html> {
  const tracker = (await trackersInFull(work)).find((one) => one.project === project);
  const t = ISSUE_SETTINGS_WORDS[screen.lang];
  const at = settingsAddress(project);
  if (!tracker) {
    const key = field({
      name: "key",
      label: t.key,
      value: suggestKey(project),
      more: { required: true, maxlength: 10, pattern: "[A-Za-z][A-Za-z0-9]{1,9}", autocapitalize: "characters" },
    });
    const start = html`<div class="inline">${key}<button class="btn">${t.start}</button></div>`;
    return html`<section id="issues"><h3>${t.issues}</h3><p>${title(t.notYet)}</p>${form(screen, `${at}/issues`, {}, start)}</section>`;
  }
  const list = more(`/p/${encodeURIComponent(project)}/issues`, t.toList);
  return html`<section id="issues"><h3>${t.issues}</h3><p>${title(t.are(tracker.key))}${t.open(tracker.open)}${list}</p></section>${milestonesSection(screen, tracker)}`;
}

issueSettings.post("/:name/issues", onlyOwner, fromForm, async (c) => {
  const project = await projectNamed(c.env.DB, c.req.param("name"));
  await startTracker(c.var.work, project, checked(trackerKeySchema, (await formFields(c)).one("key"), "bad_key"));
  return backTo(c, settingsAddress(project), "started");
});
