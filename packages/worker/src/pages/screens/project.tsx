import type { Context } from "hono";
import { raw } from "hono/html";
import type { AppEnv } from "../../core/app.ts";
import { CsrfField, Page, Time } from "../../ui/layout.tsx";
import { PageTree, TREE_STYLES } from "../../ui/tree.tsx";
import { LIST } from "../list-words.tsx";
import { readProject } from "../reading.ts";
import { PANELS } from "../viewer-words.tsx";
import { parentChoices, TemplateChoice } from "./choices.tsx";
import { ACTIVITY_STYLES, ActivityLine } from "./feed.tsx";
import { LabelStrip, PROJECT_STYLES } from "./list-parts.tsx";

/** The pages of a project as a tree, with what it says about itself; or the pages in none (`asked` null). */
export async function projectScreen(c: Context<AppEnv>, asked: string | null) {
  const { work, viewer, nonce } = c.var;
  const t = LIST;
  const { tree, labels, openThreads, labelsInUse, project } = await readProject(
    work,
    asked,
    viewer.sessionKind === "full",
  );
  const home = project?.home;
  const name = asked ?? t.noProject;
  const wantParent = c.req.query("parent");
  return c.html(
    <Page title={`${name} · Artifacts`} viewer={viewer}>
      <style>{raw(PROJECT_STYLES + TREE_STYLES + ACTIVITY_STYLES)}</style>
      <a class="up" href="/">
        {t.backToProjects}
      </a>
      <div class="page-head">
        <div>
          <h1>{home ? t.projectPages(name) : name}</h1>
          <p class="lead">
            {project?.description ? `${project.description} · ` : ""}
            {t.pages(tree.length)}
            {home && (
              <>
                {" · "}
                <a href={`/a/${home.id}`}>{t.front(name)}</a>
              </>
            )}
            {project?.openIssues !== undefined && (
              <>
                {" · "}
                <a href={`/issues?project=${encodeURIComponent(name)}`}>{t.openIssues(project.openIssues)}</a>
              </>
            )}
            {project && viewer.role === "root" && (
              <>
                {" · "}
                <a href={`/projects/${encodeURIComponent(name)}`}>
                  {project.membersOnly ? t.members : t.everyone} · {t.settings}
                </a>
              </>
            )}
          </p>
        </div>
      </div>
      {tree.length === 0 ? (
        <div class="card">
          <p class="muted small" style="margin:0">
            {t.noPageHere} <a href="/">{t.showAll}</a>
          </p>
        </div>
      ) : (
        <>
          <div class="head-actions">
            {project?.may.join && (
              <form method="post" action="/watch">
                <CsrfField token={viewer.csrf} />
                <input type="hidden" name="project" value={name} />
                <input type="hidden" name="on" value={project.watched ? "0" : "1"} />
                <button
                  type="submit"
                  class={project.watched ? "quiet" : undefined}
                  title={project.watched ? t.stopTitle : t.watchTitle}
                >
                  {project.watched ? t.watching : t.watch}
                </button>
              </form>
            )}
            <span class="grow" />
            <input id="filter" class="search" type="search" placeholder={t.filter} aria-label={t.filter} />
          </div>
          {project?.may.change ? (
            <details class="new-page" id="new" open={wantParent !== undefined}>
              <summary class="button primary">{t.newPage}</summary>
              <form method="post" action="/new">
                <CsrfField token={viewer.csrf} />
                <input type="hidden" name="project" value={name} />
                <div>
                  <label for="new-title">{t.newTitle}</label>
                  <input id="new-title" name="title" type="text" required maxlength={200} />
                </div>
                <div>
                  <label for="new-parent">{t.under}</label>
                  <select id="new-parent" name="parent">
                    <option value="-" selected={!home && !wantParent}>
                      {t.top(name)}
                    </option>
                    {parentChoices(tree, "").map((o) => (
                      <option value={o.id} selected={wantParent ? o.id === wantParent : o.id === home?.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label for="new-template">{PANELS.template}</label>
                  <TemplateChoice pages={project.templates} />
                </div>
                <button type="submit" class="primary">
                  {t.startWriting}
                </button>
              </form>
            </details>
          ) : (
            project?.may.join && <p class="read-only">{t.readOnly}</p>
          )}
          <LabelStrip labels={labelsInUse} project={asked} />
          <div class="card">
            <PageTree rows={tree} meta id="artifacts" labels={labels} threads={openThreads} project={asked} />
            <p class="empty muted small" id="no-match" hidden>
              {t.noMatch}
            </p>
          </div>
          {project && project.recent.length > 0 && (
            <section class="section">
              <div class="section-head">
                <h2>{t.recentActivity}</h2>
                <a href={`/activity?project=${encodeURIComponent(name)}`} class="small">
                  {t.allActivity}
                </a>
              </div>
              <ul class="feed">
                {project.recent.map((a) => (
                  <li>
                    <ActivityLine a={a} />
                    <span class="when">
                      <Time iso={a.at} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <script nonce={nonce}>
            {raw(`
const input = document.getElementById("filter");
const items = [...document.querySelectorAll("#artifacts li")].reverse();
const none = document.getElementById("no-match");
input.addEventListener("input", () => {
  const q = input.value.trim().toLowerCase();
  let shown = 0;
  // A page stays when it or a page under it matches; the children come first in this order.
  for (const li of items) {
    const own = li.querySelector(":scope > .node, :scope > details > summary > .node").dataset.text.includes(q);
    const below = [...li.querySelectorAll(":scope > details > ul > li")].some((x) => !x.hidden);
    li.hidden = q !== "" && !own && !below;
    if (q !== "" && !li.hidden) { const d = li.querySelector(":scope > details"); if (d) d.open = true; }
    if (!li.hidden) shown++;
  }
  none.hidden = shown > 0;
});`)}
          </script>
        </>
      )}
    </Page>,
  );
}
