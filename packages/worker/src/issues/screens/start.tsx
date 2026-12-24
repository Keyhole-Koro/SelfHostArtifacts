import { suggestKey } from "@artifact/shared";
import { listProjects } from "../../pages/lists.ts";
import { CsrfField } from "../../ui/layout.tsx";
import { ISSUES } from "../words.tsx";
import { IssuePage, send } from "./page.tsx";
import type { C } from "./request.ts";

const t = ISSUES;

/** Before the first issue. */
export async function startPage(c: C) {
  const viewer = c.get("viewer");
  const owner = viewer.role === "root" && viewer.sessionKind === "full";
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
