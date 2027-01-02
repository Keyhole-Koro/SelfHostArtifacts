import { hookSourceSchema, PRIORITY_NAMES } from "@codesk/shared";
import { type Context, Hono } from "hono";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { checked, formFields } from "../../core/request.ts";
import type { Work } from "../../core/work.ts";
import { projectNamed } from "../../projects/projects.ts";
import { backTo } from "../../settings/frame.ts";
import { copyLine, field, item, items, select, sure } from "../../ui/forms.ts";
import { settingsAddress } from "../../ui/frame.ts";
import { type Html, html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { form, time, title, withCommand } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../../ui/words.ts";
import { approveHook, type HookRow, listHooks, makeHook, removeHook } from "../hooks.ts";
import { approveRuns, listRunRules, pageOfRule, type RunRuleRow, removeRuns } from "../run-rules.ts";
import { needTracker, trackerCalled } from "../trackers.ts";
import { hookSecret, hookUrl } from "../webhook.ts";
import { ISSUE_SETTINGS_WORDS } from "./settings-words.ts";

/** A part of a project's settings: the repositories on GitHub that move its issues. */
export const githubSettings = new Hono<AppEnv>();

/**
 * Those of this project, and those that move the issues of every project; and the workflows whose runs make issues here.
 * None before there are issues.
 */
export async function githubSection(work: Work, screen: Screen, project: string): Promise<Html | null> {
  const [tracker, hooks, rules] = await Promise.all([
    trackerCalled(work, project),
    listHooks(work.db),
    listRunRules(work.db),
  ]);
  if (!tracker) return null;
  const t = ISSUE_SETTINGS_WORDS[screen.lang];
  const lines = hooks
    .filter((hook) => hook.project === null || hook.project === project)
    .map((hook) => (hook.approved_at ? connected(work, screen, project, hook) : askedFor(screen, project, hook)));
  const runs = rules.filter((rule) => rule.project === project).map((rule) => runsLine(screen, project, rule));
  const connect = html`${field({
    name: "source",
    label: t.source,
    hint: title(t.sourceIs),
    more: { required: true, maxlength: 200, autocapitalize: "none", spellcheck: "false" },
  })}<div class="inline">${select({
    name: "of",
    label: t.moves,
    options: [
      { value: "this", says: t.thisProject },
      { value: "all", says: t.everyProject },
    ],
  })}<button class="btn">${t.connect}</button></div>`;
  return html`<section id="github"><h3>GitHub</h3><p>${title(t.githubDoes(tracker.key))}</p><p>${withCommand("codesk issue connect", t.githubBy)}</p>${items(
    await Promise.all(lines),
  )}${form(screen, `${settingsAddress(project)}/hooks`, {}, connect)}</section>${runs.length > 0 && html`<section id="runs"><h3>${t.runs}</h3>${items(runs)}</section>`}`;
}

/** One that a computer asks for, until the owner says yes or no. */
function askedFor(screen: Screen, project: string, { id, source, device_name, created_at }: HookRow): Html {
  const t = ISSUE_SETTINGS_WORDS[screen.lang];
  const to = `${settingsAddress(project)}/hooks`;
  return item({
    sign: icon("branch", 18),
    title: source,
    under: [t.asked, time(created_at, screen.clock)],
    more: html`<p>${title(t.asks(device_name ?? t.computer))}</p><div class="inline">${form(screen, `${to}/refuse`, { id }, html`<button class="btn">${t.refuse}</button>`)}${form(
      screen,
      `${to}/approve`,
      { id },
      html`<button class="btn go">${t.connect}</button>`,
    )}</div>`,
  });
}

/** A workflow whose runs make issues, or are to: the owner sees all of what they say yes to. */
function runsLine(screen: Screen, project: string, rule: RunRuleRow): Html {
  const t = ISSUE_SETTINGS_WORDS[screen.lang];
  const to = `${settingsAddress(project)}/runs`;
  const { id, source, workflow, run_name, over_name, step_name, question, device_name, approved_at, created_at } = rule;
  const urgent = PRIORITY_NAMES[rule.priority]!;
  const [labels, choices]: string[][] = [JSON.parse(rule.labels), JSON.parse(rule.choices)];
  const page = pageOfRule(rule);
  const does = html`<p>${title(t.runsMake)}</p><p><code>${run_name}</code></p>${
    labels!.length > 0 && html`<p>${title(t.labelled(labels!))}</p>`
  }${
    urgent === "urgent"
      ? html`<p><b>${title(t.runsAlarm)}</b></p>`
      : urgent !== "none" && html`<p>${title(t.runsPriority(KIND_WORDS[screen.lang].priorities[urgent]))}</p>`
  }${
    step_name !== null && html`<p>${title(t.runsStep)}</p><p><code>${step_name}</code></p>`
  }<p>${title((step_name === null ? t.runsAsk : t.runsAskStuck)(question, choices!))}</p>${
    over_name !== null && html`<p>${title(t.runsOver)}</p><p><code>${over_name}</code></p>`
  }${
    page &&
    html`<p>${title(t.runsPage)}</p><p><code>${page.workflow}</code></p><p>${title(t.runsPageIs(page.title, page.hosts))}</p>`
  }`;
  const called = html`<code>${workflow}</code>`;
  if (approved_at)
    return item({
      sign: icon("issues", 18),
      title: called,
      under: [source, html`${t.runsSince} ${time(approved_at, screen.clock)}`],
      acts: sure(screen, { does: t.runsStop, to: workflow, says: t.runsEnd, action: `${to}/end`, values: { id } }),
      more: html`${does}<p>${title(t.runsNeed)}</p>`,
    });
  return item({
    sign: icon("issues", 18),
    title: called,
    under: [source, t.runsAsked, time(created_at, screen.clock)],
    more: html`<p>${title(t.runsAskedBy(device_name ?? t.computer))}</p>${does}<div class="inline">${form(screen, `${to}/refuse`, { id }, html`<button class="btn">${t.refuse}</button>`)}${form(
      screen,
      `${to}/approve`,
      { id },
      html`<button class="btn go">${t.allow}</button>`,
    )}</div>`,
  });
}

async function connected(work: Work, screen: Screen, project: string, hook: HookRow): Promise<Html> {
  const { env, config } = work;
  const { id, source, last_at, last_result, device_id, device_revoked_at } = hook;
  const { lang, clock } = screen;
  const t = ISSUE_SETTINGS_WORDS[lang];
  const f = FRAME_WORDS[lang];
  const secret = await hookSecret(env.SESSION_SECRET, id);
  // Whoever made it here enters it on GitHub now. The command does that by itself.
  const isNew = !last_at && !device_id;
  return item({
    sign: icon("branch", 18),
    title: source,
    under: [
      hook.project ? t.thisProject : t.everyProject,
      last_at ? html`${t.heard} ${time(last_at, clock)}: ${last_result}` : t.notHeard,
    ],
    acts: sure(screen, {
      does: t.end,
      to: source,
      says: t.ends(source),
      action: `${settingsAddress(project)}/hooks/end`,
      values: { id },
    }),
    more: html`${device_revoked_at && html`<p>${title(t.known(hook.device_name ?? t.computer))}</p>`}<details class="fold"${isNew && html` open`}><summary>${t.enter}${icon("down", 16)}</summary><p>${title(t.where)}</p><h4>${t.address}</h4>${copyLine(hookUrl(config.origin, id), f)}<h4>${t.secret}</h4>${copyLine(secret, f, t.hidden)}</details>`,
  });
}

const trackerIn = async (c: Context<AppEnv>) => (await needTracker(c.var.work, c.req.param("name")!)).project;
/** One that is there no more ends as well, whatever became of the project's issues. */
const projectIn = (c: Context<AppEnv>) => projectNamed(c.env.DB, c.req.param("name")!);
const idIn = async (c: Context<AppEnv>) => (await formFields(c)).one("id") ?? "";

githubSettings.post("/:name/hooks", onlyOwner, fromForm, async (c) => {
  const [project, fields] = await Promise.all([trackerIn(c), formFields(c)]);
  const source = checked(hookSourceSchema, fields.one("source"), "bad_source");
  await makeHook(c.var.work, source, fields.one("of") === "all" ? null : project);
  return backTo(c, settingsAddress(project), "connected", source);
});

githubSettings.post("/:name/hooks/approve", onlyOwner, fromForm, async (c) => {
  const source = await approveHook(c.var.work, await idIn(c));
  return backTo(c, settingsAddress(await projectIn(c)), "connected", source);
});

githubSettings.post("/:name/hooks/refuse", onlyOwner, fromForm, async (c) => {
  await removeHook(c.var.work, await idIn(c));
  return backTo(c, settingsAddress(await projectIn(c)), "refused");
});

githubSettings.post("/:name/hooks/end", onlyOwner, fromForm, async (c) => {
  await removeHook(c.var.work, await idIn(c));
  return backTo(c, settingsAddress(await projectIn(c)), "ended");
});

githubSettings.post("/:name/runs/approve", onlyOwner, fromForm, async (c) => {
  const workflow = await approveRuns(c.var.work, await idIn(c));
  return backTo(c, settingsAddress(await projectIn(c)), "runs", workflow);
});

githubSettings.post("/:name/runs/refuse", onlyOwner, fromForm, async (c) => {
  await removeRuns(c.var.work, await idIn(c));
  return backTo(c, settingsAddress(await projectIn(c)), "refused");
});

githubSettings.post("/:name/runs/end", onlyOwner, fromForm, async (c) => {
  await removeRuns(c.var.work, await idIn(c));
  return backTo(c, settingsAddress(await projectIn(c)), "noRuns");
});
