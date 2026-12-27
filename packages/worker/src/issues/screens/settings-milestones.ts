import { milestoneSchema } from "@rolltop/shared";
import { type Context, Hono } from "hono";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { checked, formFields } from "../../core/request.ts";
import { backTo } from "../../settings/frame.ts";
import { card, field, item, items } from "../../ui/forms.ts";
import { settingsAddress } from "../../ui/frame.ts";
import { type Html, html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { bar, day, form, title } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { deleteMilestone, saveMilestone } from "../milestones.ts";
import { type MilestoneWithCounts, needTracker, type Tracker } from "../trackers.ts";
import { ISSUE_SETTINGS_WORDS } from "./settings-words.ts";

/** A part of a project's settings: its milestones. */
export const milestoneSettings = new Hono<AppEnv>();

export function milestonesSection(screen: Screen, { project, milestones }: Tracker): Html {
  const t = ISSUE_SETTINGS_WORDS[screen.lang];
  const add = html`<div class="inline">${field({
    name: "name",
    label: t.name,
    more: { required: true, maxlength: 100 },
  })}${dueField(t.due)}<button class="btn">${t.add}</button></div>`;
  return html`<section id="milestones"><h3>${t.milestones}</h3><p>${title(t.milestonesAre)}</p>${items(
    milestones.map((milestone) => line(screen, milestone)),
    t.noMilestones,
  )}${form(screen, `${settingsAddress(project)}/milestones`, {}, add, { again: true })}</section>`;
}

const dueField = (label: string, due?: string | null, id?: string): Html =>
  field({ name: "due", label, value: due ?? "", id, more: { type: "date" } });

function line(screen: Screen, { id, project, name, due, closed_at, done, total }: MilestoneWithCounts): Html {
  const { lang, clock } = screen;
  const t = ISSUE_SETTINGS_WORDS[lang];
  const to = `${settingsAddress(project)}/milestones`;
  const list = `/p/${encodeURIComponent(project)}/issues?${new URLSearchParams({ "issues.milestone": name })}`;
  const change = html`${field({
    name: "rename",
    label: t.name,
    value: name,
    id: `name-${id}`,
    more: { required: true, maxlength: 100 },
  })}${dueField(t.due, due, `due-${id}`)}<button class="btn go">${t.save}</button>`;
  const end = html`<button class="btn">${closed_at ? t.reopen : t.close}</button>`;
  return item({
    sign: icon("flag", 18),
    title: html`<a href="${list}">${title(name)}</a>${closed_at && html` <span class="tag">${t.closed}</span>`}`,
    under: [total > 0 && html`${bar(done, total)}${t.done(done, total)}`, due && html`${t.dueOn} ${day(due, clock)}`],
    acts: card(
      { does: t.change, to: name },
      html`${form(screen, to, { name }, change)}${form(screen, to, { name, closed: closed_at ? 0 : 1 }, end)}${form(
        screen,
        `${to}/delete`,
        { id },
        html`<button class="btn">${t.remove}</button><small>${t.removes}</small>`,
      )}`,
    ),
  });
}

const trackerIn = async (c: Context<AppEnv>) => (await needTracker(c.var.work, c.req.param("name")!)).project;

/** Makes one, or changes the one of that name: also what it is called, when it is due, and whether it is closed. */
milestoneSettings.post("/:name/milestones", onlyOwner, fromForm, async (c) => {
  const [project, fields] = await Promise.all([trackerIn(c), formFields(c)]);
  const [name, rename, due, closed] = ["name", "rename", "due", "closed"].map((field) => fields.one(field));
  const asked = {
    project,
    name,
    rename: rename === name ? undefined : rename,
    due: due === undefined ? undefined : due || null,
    closed: closed === undefined ? undefined : closed === "1",
  };
  await saveMilestone(c.var.work, checked(milestoneSchema, asked, "bad_milestone"));
  return backTo(c, settingsAddress(project), closed === undefined ? "milestone" : closed === "1" ? "reached" : "again");
});

milestoneSettings.post("/:name/milestones/delete", onlyOwner, fromForm, async (c) => {
  const [project, fields] = await Promise.all([trackerIn(c), formFields(c)]);
  await deleteMilestone(c.var.work, fields.one("id") ?? "");
  return backTo(c, settingsAddress(project), "gone");
});
