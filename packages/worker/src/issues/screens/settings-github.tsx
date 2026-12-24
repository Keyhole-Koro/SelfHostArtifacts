/** A part of the settings: the repositories on GitHub that move issues. */
import { hookSourceSchema } from "@artifact/shared";
import { Hono } from "hono";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import type { Work } from "../../core/work.ts";
import { CsrfField, Time } from "../../ui/layout.tsx";
import { approveHook, type HookRow, listHooks, makeHook, removeHook } from "../hooks.ts";
import { type Tracker, trackerCalled } from "../trackers.ts";
import { hookSecret, hookUrl } from "../webhook.ts";
import { ISSUES } from "../words.tsx";

export const githubSettings = new Hono<AppEnv>();

const t = ISSUES;

/** A hook, and what is entered on GitHub for it. */
type Hook = HookRow & { url: string; secret: string };

export async function hooksToEnter({ db, env, config }: Work): Promise<Hook[]> {
  const hooks = await listHooks(db);
  return Promise.all(
    hooks.map(async (hook) => ({
      ...hook,
      url: hookUrl(config.origin, hook.id),
      secret: await hookSecret(env.SESSION_SECRET, hook.id),
    })),
  );
}

export function GitHubSection({ hooks, trackers, csrf }: { hooks: Hook[]; trackers: Tracker[]; csrf: string }) {
  return (
    <section class="section" id="github" data-part="github">
      <div class="section-head">
        <div>
          <h2>GitHub</h2>
          <p>
            A pull request whose branch or title names an issue (HAR-12) moves it: opened to In Review, merged to Done.
            “Part of HAR-12” in its description leaves the issue open when it is merged. GitHub tells this site through
            a webhook, of a repository or of a whole organization; it moves the issues of the project you pick, and no
            others. <code>artifact issue connect</code> in a repository sets one up; or connect it here, and enter it on
            GitHub yourself.
          </p>
        </div>
      </div>
      <ul class="rows">
        {hooks
          .filter((hook) => !hook.approved_at)
          .map((hook) => (
            <AskedFor hook={hook} csrf={csrf} />
          ))}
        {hooks
          .filter((hook) => hook.approved_at)
          .map((hook) => (
            <Connected hook={hook} csrf={csrf} />
          ))}
      </ul>
      <form method="post" action="/issues/settings/hook" class="field-row" style="margin-top:var(--space-3)" data-send>
        <CsrfField token={csrf} />
        <input
          type="text"
          name="source"
          required
          maxlength={200}
          placeholder="my-org/app, or my-org for all of its repositories"
          aria-label="The repository, or whose repositories"
        />
        <select name="project" aria-label="Whose issues it moves">
          {trackers.map(({ project }) => (
            <option value={project}>{project}</option>
          ))}
          <option value="">{t.everyProject}</option>
        </select>
        <button type="submit">Connect</button>
      </form>
    </section>
  );
}

/** One that a computer asks for, until the owner says yes or no. */
const AskedFor = ({ hook, csrf }: { hook: Hook; csrf: string }) => (
  <li>
    <div class="main">
      <span class="title">{hook.source}</span> <span class="muted">→ {hook.project ?? t.everyProject}</span>
      <div class="desc" style="display:block">
        <strong>{hook.device_name ?? "A computer"}</strong> asks to connect it (<Time iso={hook.created_at} />
        ). Its pull requests will then move these issues. If neither you nor an agent of yours ran{" "}
        <code>artifact issue connect</code> just now, say no.
      </div>
    </div>
    <div class="side">
      <form class="inline" method="post" action="/issues/settings/hook/approve" data-send>
        <CsrfField token={csrf} />
        <input type="hidden" name="id" value={hook.id} />
        <button type="submit" class="primary">
          Connect
        </button>
      </form>
      <form class="inline" method="post" action="/issues/settings/hook/delete" data-send>
        <CsrfField token={csrf} />
        <input type="hidden" name="id" value={hook.id} />
        <button type="submit" class="danger">
          No
        </button>
      </form>
    </div>
  </li>
);

const Connected = ({ hook, csrf }: { hook: Hook; csrf: string }) => (
  <li>
    <div class="main">
      <span class="title">{hook.source}</span> <span class="muted">→ {hook.project ?? t.everyProject}</span>
      <div class="desc" style="display:block">
        {hook.last_at ? (
          <>
            Last heard <Time iso={hook.last_at} />: {hook.last_result}
          </>
        ) : (
          "Not heard from yet"
        )}
      </div>
      <details class="pick" open={!hook.last_at && !hook.device_id} data-fold={`hook-${hook.id}`}>
        <summary>What to enter on GitHub</summary>
        <p class="small muted" style="margin:0 0 var(--space-2)">
          Settings → Webhooks → Add webhook. Content type: application/json. Events: Pull requests and Pushes.
        </p>
        <p class="small" style="margin:0 0 var(--space-1)">
          Payload URL{" "}
          <button type="button" class="quiet" data-copy={hook.url} data-copied={t.copied}>
            {t.copy}
          </button>
        </p>
        <div class="link-box">{hook.url}</div>
        <p class="small" style="margin:var(--space-2) 0 0">
          Secret{" "}
          <button type="button" class="quiet" data-copy={hook.secret} data-copied={t.copied}>
            {t.copy}
          </button>
        </p>
      </details>
    </div>
    <div class="side">
      <form
        class="inline"
        method="post"
        action="/issues/settings/hook/delete"
        data-send
        data-confirm={`Stop listening to ${hook.source}? What GitHub sends there will be refused.`}
      >
        <CsrfField token={csrf} />
        <input type="hidden" name="id" value={hook.id} />
        <button type="submit" class="danger">
          {t.remove}
        </button>
      </form>
    </div>
  </li>
);

githubSettings.post("/settings/hook", onlyOwner, fromForm, async (c) => {
  const f = await formFields(c);
  const source = checked(hookSourceSchema, f.one("source"));
  const project = f.one("project") || null;
  if (project && !(await trackerCalled(c.var.work, project)))
    throw new Refusal(404, "not_found", "There is no such project.");
  await makeHook(c.var.work, source, project);
  return c.redirect("/issues/settings", 303);
});

githubSettings.post("/settings/hook/approve", onlyOwner, fromForm, async (c) => {
  await approveHook(c.var.work, (await formFields(c)).one("id") ?? "");
  return c.redirect("/issues/settings", 303);
});

githubSettings.post("/settings/hook/delete", onlyOwner, fromForm, async (c) => {
  await removeHook(c.var.work, (await formFields(c)).one("id") ?? "");
  return c.redirect("/issues/settings", 303);
});
