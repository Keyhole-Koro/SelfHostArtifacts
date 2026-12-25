import { projectSchema, suggestKey, trackerKeySchema } from "@artifact/shared";
import { Hono } from "hono";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { checked, formFields } from "../../core/request.ts";
import { listProjects } from "../../pages/lists.ts";
import { settingsAddress } from "../../ui/frame.ts";
import { CsrfField } from "../../ui/layout.tsx";
import { listHooks } from "../hooks.ts";
import { startTracker } from "../trackers.ts";
import { ISSUES } from "../words.tsx";
import { IssuePage, query, send } from "./page.tsx";
import { type C, isOwnerHere } from "./request.ts";

const t = ISSUES;

export const startForm = new Hono<AppEnv>();

startForm.post("/settings/tracker", onlyOwner, fromForm, async (c) => {
  const f = await formFields(c);
  const project = checked(projectSchema, f.one("project"));
  const tracker = await startTracker(c.var.work, project, checked(trackerKeySchema, f.one("key")));
  return c.redirect(`/issues${query({ project: tracker.project })}`, 303);
});

/** The settings of issues are among those of their project. Links to where they were lead there. */
startForm.get("/settings", onlyOwner, async (c) => {
  const waiting = (await listHooks(c.env.DB)).find((hook) => hook.project && !hook.approved_at);
  const project = c.req.query("project") ?? waiting?.project;
  return c.redirect(project ? settingsAddress(project) : "/settings", 302);
});

/** Before the first issue. */
export async function startPage(c: C) {
  const { viewer } = c.var;
  const owner = isOwnerHere(c);
  const projects = owner ? (await listProjects(c.var.work)).flatMap((p) => (p.project ? [p.project] : [])) : [];
  return send(
    c,
    <IssuePage c={c} title={t.title}>
      <div class="card narrow" style="max-width:560px">
        <h1>{t.noneYet}</h1>
        <p class="muted">{t.noneYetBody}</p>
        {owner && <StartTracker csrf={viewer.csrf} projects={projects} />}
      </div>
    </IssuePage>,
  );
}

export function StartTracker(props: { csrf: string; projects: string[] }) {
  return (
    <form method="post" action="/issues/settings/tracker" class="stack" data-send>
      <CsrfField token={props.csrf} />
      <h2>{t.startTitle}</h2>
      <p class="muted small" style="margin:0">
        {t.startBody}
      </p>
      <div class="field-row">
        <input
          type="text"
          name="project"
          list="projects"
          required
          placeholder="Project"
          aria-label="Project"
          maxlength={64}
          data-suggest-key
        />
        <input
          type="text"
          name="key"
          required
          placeholder="HAR"
          aria-label="Key"
          maxlength={10}
          style="flex:0 0 110px;text-transform:uppercase"
        />
        <button type="submit" class="primary">
          Start
        </button>
      </div>
      <datalist id="projects">
        {props.projects.map((p) => (
          <option value={p} data-key={suggestKey(p)}></option>
        ))}
      </datalist>
    </form>
  );
}
