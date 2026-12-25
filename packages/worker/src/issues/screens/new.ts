import { issueCreateSchema, issueRef, OPEN_STATES, PRIORITY_NAMES, stateFrom } from "@artifact/shared";
import { Hono } from "hono";
import { projectChangeableBy, projectVisibleTo } from "../../access/access.ts";
import { fromForm, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import { all, sql } from "../../core/sql.ts";
import type { Reader } from "../../core/work.ts";
import { type Around, around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { siteScreen } from "../../site/screen.ts";
import { field, select } from "../../ui/forms.ts";
import { projectAddress } from "../../ui/frame.ts";
import { attributes, type Html, html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { projectSign } from "../../ui/looks.ts";
import { form, row } from "../../ui/parts.ts";
import { addressWith } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { createIssue } from "../changes.ts";
import { findIssue } from "../issues.ts";
import { labelsInUse, type UsedLabel } from "../labels.ts";
import { type MilestoneName, milestonesToChoose } from "../milestones.ts";
import { type IssueRow, keyOf } from "../rows.ts";
import { trackerCalled } from "../trackers.ts";
import { ISSUE_WORDS } from "./issue-words.ts";
import { canChange } from "./request.ts";
import { ISSUE_SCRIPT, writer } from "./writer.ts";

export const newScreen = new Hono<AppEnv>();

const readOnly = () => new Refusal(403, "read_only", "Only who can edit a project adds issues to it.");

/** The projects that keep issues, as far as whoever asks sees them, and whether they may add one there. */
const trackersFor = ({ db, actor }: Reader): Promise<{ project: string; key: string; may: number }[]> =>
  all(
    db,
    sql`select t.project, t.key, ${projectChangeableBy(actor, sql`t.project`)} as may from issue_trackers t
      where ${projectVisibleTo(actor, sql`t.project`)} order by t.project collate nocase`,
  );

/** The address can say what to begin with: ?project=…&state=…&milestone=…&label=…, or ?parent=HAR-3. */
newScreen.get("/new", passkeyed, async (c) => {
  const { work } = c.var;
  const url = new URL(c.req.url);
  const ref = issueRef(c.req.query("parent") ?? "");
  const [seen, parent] = await Promise.all([trackersFor(work), ref && findIssue(work, ref)]);
  if (!seen.length) return c.redirect("/issues", 302);
  const trackers = seen.filter(({ may }) => may);
  if (!trackers.length) throw readOnly();

  const above = parent && trackers.some(({ project }) => project === parent.project) ? parent : undefined;
  const wanted = above?.project ?? c.req.query("project");
  const tracker = trackers.find(({ project }) => project === wanted);
  if (!tracker && trackers.length === 1) return c.redirect(addressWith(url, { project: trackers[0]!.project }), 302);
  if (!tracker)
    return siteScreen(c, [], (_, screen, projects) => {
      const t = ISSUE_WORDS[screen.lang];
      const rows = trackers.map(({ project }) =>
        row({ href: addressWith(url, { project }), title: project, sign: projectSign(projects, project) }),
      );
      return {
        at: "home",
        heading: t.newIssue,
        centre: html`<section class="block begin"><h2>${t.inWhich}</h2><div class="rows">${rows}</div></section>`,
      };
    });
  const it = await around(c, tracker.project);
  if (it instanceof Response) return it;

  const { lang } = it.screen;
  const t = ISSUE_WORDS[lang];
  const { project } = tracker;
  const parentKey = above && keyOf(above);
  return c.html(
    await inside(it, {
      at: "issues",
      view: "new",
      title: t.newIssue,
      trail: [
        { label: KIND_WORDS[lang].issues, href: `${projectAddress(project)}/issues` },
        ...(parentKey ? [{ label: parentKey, href: `/issues/${parentKey}` }] : []),
        { label: parentKey ? t.newPart : t.newIssue },
      ],
      tools: false,
      queries: [milestonesToChoose(project), labelsInUse(project)],
      draw: ([milestones = [], labels = []]) => ({
        centre: begin(it, {
          tracker,
          above,
          milestones: milestones as MilestoneName[],
          labels: labels as UsedLabel[],
        }),
      }),
      scripts: [ISSUE_SCRIPT],
    }),
  );
});

interface Beginning {
  tracker: { project: string; key: string };
  /** What it will be a part of. */
  above: IssueRow | undefined;
  milestones: MilestoneName[];
  labels: UsedLabel[];
}

/** The fields stand as the issue will: what it is called, what it is about, and where it goes. */
function begin({ screen }: Around, { tracker, above, milestones, labels }: Beginning): Html {
  const { lang } = screen;
  const [t, k] = [ISSUE_WORDS[lang], KIND_WORDS[lang]];
  const { project, key } = tracker;
  const wanted = screen.url.searchParams;
  const called = attributes({
    name: "title",
    rows: 1,
    required: true,
    maxlength: 300,
    placeholder: t.title,
    "aria-label": t.title,
    "data-draft": `new-title:${key}`,
    autofocus: true,
  });
  const text = writer(screen, {
    label: t.description,
    says: t.description,
    project,
    draft: `new-body:${key}`,
    more: { rows: 8 },
    ends: null,
  });
  const choose = (name: string, label: string, options: { value: string; says: string }[], value = "") =>
    select({ name, options, value, more: { "aria-label": label } });
  const picked = [wanted.get("label")].flatMap((label) => (label ? [label] : []));
  const places = [
    choose(
      "state",
      t.state,
      OPEN_STATES.map((state) => ({ value: state, says: k.states[state] })),
      stateFrom(wanted.get("state") ?? "") ?? "todo",
    ),
    choose(
      "priority",
      t.priority,
      PRIORITY_NAMES.map((name, value) => ({ value: String(value), says: k.priorities[name] })),
    ),
    milestones.length > 0 &&
      choose(
        "milestone",
        t.milestone,
        [{ value: "", says: t.noMilestone }, ...milestones.map(({ name }) => ({ value: name, says: name }))],
        wanted.get("milestone") ?? "",
      ),
    labelMenu(t.labels, [...new Set([...picked, ...labels.map(({ label }) => label)])], picked, t.newLabel),
  ];
  const inner = html`<textarea class="title"${called}></textarea>${text}<div class="choose">${places}<button class="btn go">${t.create}</button></div>`;
  return html`<section class="block issue" data-block="new" aria-label="${t.newIssue}">${form(
    screen,
    "/issues/new",
    { project, parent: above && keyOf(above) },
    inner,
  )}</section>`;
}

/** The first of them, and a line for one that there is not yet. */
const labelMenu = (says: string, labels: readonly string[], picked: readonly string[], another: string): Html =>
  html`<details class="menu labels" data-menu><summary class="btn" data-labels="${says}"><span>${picked.join(", ") || says}</span>${icon("down", 16)}</summary><div class="pop">${labels
    .slice(0, 12)
    .map(
      (label) =>
        html`<label class="row"><input${attributes({ type: "checkbox", name: "labels", value: label, checked: picked.includes(label) })}><span class="t">${label}</span></label>`,
    )}${field({ name: "labels", more: { "aria-label": another, placeholder: another, maxlength: 40, autocomplete: "off" } })}</div></details>`;

newScreen.post("/new", passkeyed, fromForm, async (c) => {
  const { work } = c.var;
  const fields = await formFields(c);
  const project = fields.one("project") ?? "";
  if (!(await trackerCalled(work, project)) || !(await canChange(c, project))) throw readOnly();
  const input = checked(issueCreateSchema, {
    project,
    title: fields.one("title"),
    body: fields.one("body"),
    state: fields.one("state"),
    priority: fields.one("priority"),
    parent: fields.one("parent") || undefined,
    milestone: fields.one("milestone") || undefined,
    labels: fields.all("labels").filter((label) => label.trim()),
  });
  return c.redirect(`/issues/${keyOf(await createIssue(work, input))}`, 303);
});
