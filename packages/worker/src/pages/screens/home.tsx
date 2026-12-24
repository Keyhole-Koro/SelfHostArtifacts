import { labelSchema } from "@artifact/shared";
import { Hono } from "hono";
import { raw } from "hono/html";
import { type Access, accessFor } from "../../access/lists.ts";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { openIssues } from "../../issues/store.ts";
import { canEditProject, getSpace } from "../../projects/spaces.ts";
import { CsrfField, formatTime, Page, Time } from "../../ui/layout.tsx";
import { PageTree, TREE_STYLES } from "../../ui/tree.tsx";
import { type ActivityRow, listActivity, projectTarget, watching } from "../activity.ts";
import { openThreadCounts } from "../comments.ts";
import { labelCounts, labelsOf } from "../labels.ts";
import { LIST } from "../list-words.tsx";
import {
  HOME_LABEL,
  homePages,
  listArtifacts,
  listProjectPages,
  listProjectStats,
  type ProjectStats,
} from "../lists.ts";
import { shareActive } from "../share.ts";
import type { ArtifactRow } from "../store.ts";
import { markdownPages, TEMPLATE_LABEL } from "../templates.ts";
import type { TreeRow } from "../tree.ts";
import { PANELS } from "../viewer-words.tsx";
import { parentChoices, TemplateChoice } from "./choices.tsx";
import { ACTIVITY_STYLES, ActivityLine } from "./feed.tsx";

export const homeScreen = new Hono<AppEnv>();

export const PROJECT_STYLES = `
.label-strip { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); margin: 0 0 var(--space-4); }
.label-strip .muted { margin-right: var(--space-1); }
.rows .chip { vertical-align: 1px; }
.up { display: inline-block; font-size: var(--text-sm); color: var(--text-2); margin-bottom: var(--space-2); }
.up:hover { color: var(--text); }
.spaces { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: var(--space-3); margin: 0 0 var(--space-6); }
.space { display: flex; flex-direction: column; gap: var(--space-1); padding: var(--space-4); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); color: var(--text); text-decoration: none; min-height: 112px; }
.space:hover { border-color: var(--accent); text-decoration: none; }
.space h2 { font-size: var(--text-md); font-weight: 650; overflow-wrap: anywhere; }
.space p { margin: 0; color: var(--text-2); font-size: var(--text-sm); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.space .meta { margin-top: auto; color: var(--text-2); font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
.space.loose { background: transparent; border-style: dashed; }
.section-title { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-4); margin: 0 0 var(--space-3); }
.section-title h2 { font-size: var(--text-md); }
.section-title a { font-size: var(--text-sm); }
.more-link { display: inline-block; margin-top: var(--space-4); font-size: var(--text-sm); }
.head-actions { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; margin: 0 0 var(--space-4); }
.head-actions form { margin: 0; }
.head-actions .grow { flex: 1; }
.new-page { margin: 0 0 var(--space-4); }
.new-page > summary { display: inline-flex; list-style: none; cursor: pointer; }
.new-page > summary::-webkit-details-marker { display: none; }
.new-page[open] > summary { margin-bottom: var(--space-3); }
.new-page form { display: grid; gap: var(--space-2); grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) auto; align-items: end; padding: var(--space-4); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); }
.new-page select { font: inherit; font-size: var(--text-sm); padding: 7px var(--space-2); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); width: 100%; }
.new-page label { margin: 0; }
@media (max-width: 640px) { .new-page form { grid-template-columns: 1fr; } }
.read-only { margin: 0 0 var(--space-4); color: var(--text-2); font-size: var(--text-sm); }
`;

/** `/?project=<name>` one project's pages; `/?project=` the pages without one. */
export function projectHref(project: string | null): string {
  return `/?project=${encodeURIComponent(project ?? "")}`;
}

/**
 * `/` is the list of projects (each leading to its front page) with what changed lately;
 * `/?all=1` every page, newest first; `/?label=x` the pages with a label (in a project with
 * `&project=`); `/?project=x` one project's pages as a tree; `/?project=` those without one.
 */
homeScreen.get("/", signedIn, async (c) => {
  const viewer = c.get("viewer");
  const t = LIST;
  const query = c.req.query("project");
  const selected = query === undefined ? undefined : query.trim() || null;
  const wanted = labelSchema.safeParse(c.req.query("label") ?? "");
  const label = wanted.success ? wanted.data : undefined;
  const all = c.req.query("all") === "1";
  const access = await accessFor(c.env.DB, viewer);
  const hidden = access.hiddenProjects;
  const blocked = typeof selected === "string" && hidden.has(selected);
  const [stats, homes] = await Promise.all([listProjectStats(c.env.DB), homePages(c.env.DB, access.hiddenPages)]);
  // Pages hidden by a restriction are not counted either.
  const projects = visibleProjects(stats, access);
  const total = projects.reduce((n, p) => n + p.count, 0);
  const front = (p: string | null) => (p && homes.get(p) ? `/a/${homes.get(p)!.id}` : projectHref(p));

  // The start: one card per project, then the latest changes.
  if (selected === undefined && !label && !all) {
    const [latest, inUse, open, issues] = await Promise.all([
      listArtifacts(c.env.DB, 40),
      labelCounts(c.env.DB, access),
      openThreadCounts(c.env.DB),
      openIssues(c.env.DB),
    ]);
    const recent = latest.filter((a) => access.sees(a)).slice(0, 12);
    const named = projects.filter((p) => p.project !== null).sort((a, b) => a.project!.localeCompare(b.project!));
    const loose = projects.find((p) => p.project === null);
    const spaces = await listSpaceDescriptions(c.env.DB);
    return c.html(
      <Page title="Artifacts" viewer={viewer}>
        <style>{raw(PROJECT_STYLES + TREE_STYLES)}</style>
        <div class="page-head">
          <div>
            <h1>{t.site}</h1>
            <p class="lead">{t.directoryLead(named.length, total)}</p>
          </div>
        </div>
        {total === 0 ? (
          <div class="card">
            <h2>{t.nothingYet}</h2>
            <p class="muted small" style="margin:var(--space-2) 0 0">
              {t.nothingBody(<code>artifact</code>)}
            </p>
          </div>
        ) : (
          <>
            <nav class="spaces" aria-label={t.projects}>
              {named.map((p) => (
                <a class="space" href={front(p.project)}>
                  <h2>{p.project}</h2>
                  {spaces.get(p.project!) && <p>{spaces.get(p.project!)}</p>}
                  <span class="meta">
                    {t.pages(p.count)}
                    {issues.has(p.project!) && ` · ${t.openIssues(issues.get(p.project!)!)}`} ·{" "}
                    {t.updated(<Time iso={p.updated_at} />)}
                  </span>
                </a>
              ))}
              {loose && (
                <a class="space loose" href={projectHref(null)}>
                  <h2>{t.noProject}</h2>
                  <p>{t.noProjectNote}</p>
                  <span class="meta">
                    {t.pages(loose.count)} · {t.updated(<Time iso={loose.updated_at} />)}
                  </span>
                </a>
              )}
            </nav>
            <section>
              <div class="section-title">
                <h2>{t.recent}</h2>
                <a href="/activity">{t.allActivity}</a>
              </div>
              <PageRows rows={recent} showProject open={open} />
              <a class="more-link" href="/?all=1">
                {t.allPages(total)}
              </a>
            </section>
            <LabelStrip labels={inUse} />
          </>
        )}
      </Page>,
    );
  }

  // One project as a tree (no label chosen), with what its space says about itself.
  if (selected !== undefined && !label) {
    const [allTree, space, open, inUse, issues] = await Promise.all([
      blocked ? Promise.resolve([] as TreeRow[]) : listProjectPages(c.env.DB, selected),
      typeof selected === "string" ? getSpace(c.env.DB, selected) : Promise.resolve(null),
      openThreadCounts(c.env.DB),
      labelCounts(c.env.DB, access, selected),
      blocked || selected === null ? undefined : openIssues(c.env.DB).then((all) => all.get(selected)),
    ]);
    const tree = allTree.filter((r) => !access.hiddenPages.has(r.id));
    const labels = await labelsOf(
      c.env.DB,
      tree.map((r) => r.id),
    );
    const home = typeof selected === "string" ? homes.get(selected) : undefined;
    const canWrite =
      typeof selected === "string" &&
      viewer.sessionKind === "full" &&
      (await canEditProject(c.env.DB, viewer, selected));
    const templates = canWrite
      ? (await markdownPages(c.env.DB, selected, TEMPLATE_LABEL)).filter((r) => !access.hiddenPages.has(r.id))
      : [];
    const [projectWatched, recentAll] =
      typeof selected === "string"
        ? await Promise.all([
            watching(c.env.DB, viewer.userId, [projectTarget(selected)]),
            listActivity(c.env.DB, { project: selected, limit: 30 }),
          ])
        : [new Set<string>(), [] as ActivityRow[]];
    const recent = recentAll.filter((a) => access.sees({ id: a.artifact_id, project: a.page_project })).slice(0, 8);
    const name = selected ?? t.noProject;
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
              {space?.description ? `${space.description} · ` : ""}
              {t.pages(tree.length)}
              {home && (
                <>
                  {" · "}
                  <a href={`/a/${home.id}`}>{t.front(name)}</a>
                </>
              )}
              {issues !== undefined && (
                <>
                  {" · "}
                  <a href={`/issues?project=${encodeURIComponent(name)}`}>{t.openIssues(issues)}</a>
                </>
              )}
              {typeof selected === "string" && viewer.role === "root" && (
                <>
                  {" · "}
                  <a href={`/projects/${encodeURIComponent(selected)}`}>
                    {space?.access === "members" ? t.members : t.everyone} · {t.settings}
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
              {typeof selected === "string" && viewer.sessionKind === "full" && (
                <form method="post" action="/watch">
                  <CsrfField token={viewer.csrf} />
                  <input type="hidden" name="project" value={selected} />
                  <input type="hidden" name="on" value={projectWatched.size ? "0" : "1"} />
                  <button
                    type="submit"
                    class={projectWatched.size ? "quiet" : undefined}
                    title={projectWatched.size ? t.stopTitle : t.watchTitle}
                  >
                    {projectWatched.size ? t.watching : t.watch}
                  </button>
                </form>
              )}
              <span class="grow" />
              <input id="filter" class="search" type="search" placeholder={t.filter} aria-label={t.filter} />
            </div>
            {canWrite ? (
              <details class="new-page" id="new" open={wantParent !== undefined}>
                <summary class="button primary">{t.newPage}</summary>
                <form method="post" action="/new">
                  <CsrfField token={viewer.csrf} />
                  <input type="hidden" name="project" value={selected as string} />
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
                    <TemplateChoice pages={templates} />
                  </div>
                  <button type="submit" class="primary">
                    {t.startWriting}
                  </button>
                </form>
              </details>
            ) : (
              typeof selected === "string" && viewer.sessionKind === "full" && <p class="read-only">{t.readOnly}</p>
            )}
            <LabelStrip labels={inUse} project={selected} />
            <div class="card">
              <PageTree rows={tree} meta id="artifacts" labels={labels} threads={open} project={selected} />
              <p class="empty muted small" id="no-match" hidden>
                {t.noMatch}
              </p>
            </div>
            {recent.length > 0 && typeof selected === "string" && (
              <section class="section">
                <div class="section-head">
                  <h2>{t.recentActivity}</h2>
                  <a href={`/activity?project=${encodeURIComponent(selected)}`} class="small">
                    {t.allActivity}
                  </a>
                </div>
                <ul class="feed">
                  {recent.map((a) => (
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
            <script nonce={c.get("nonce")}>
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

  // Every page, or the pages with a label: a flat list, newest first.
  const [found, inUse, open] = await Promise.all([
    blocked ? Promise.resolve([]) : listArtifacts(c.env.DB, 200, selected, label),
    labelCounts(c.env.DB, access, selected),
    openThreadCounts(c.env.DB),
  ]);
  const rows = found.filter((a) => access.sees(a));
  const clear = selected === undefined ? "/?all=1" : projectHref(selected);
  return c.html(
    <Page title={label ? `${t.labelTitle(label)} · Artifacts` : `${t.allTitle} · Artifacts`} viewer={viewer}>
      <style>{raw(PROJECT_STYLES + TREE_STYLES)}</style>
      <a class="up" href={selected === undefined ? "/" : projectHref(selected)}>
        {selected === undefined ? t.backToProjects : `← ${selected ?? t.noProject}`}
      </a>
      <div class="page-head">
        <div>
          <h1>{label ? t.labelTitle(label) : t.allTitle}</h1>
          <p class="lead">
            {label ? t.labelLead(rows.length, selected) : t.allLead(rows.length)}
            {label && (
              <>
                {" · "}
                <a href={clear} title={t.clearLabelTitle}>
                  {t.clearLabel}
                </a>
              </>
            )}
          </p>
        </div>
        {rows.length > 0 && (
          <input id="filter" class="search" type="search" placeholder={t.filter} aria-label={t.filter} />
        )}
      </div>
      <LabelStrip labels={inUse} project={selected} current={label} />
      {rows.length === 0 ? (
        <div class="card">
          <p class="muted small" style="margin:0">
            {t.noPageHere} <a href="/?all=1">{t.showAll}</a>
          </p>
        </div>
      ) : (
        <>
          <PageRows rows={rows} showProject={selected === undefined} id="artifacts" open={open} />
          <p class="empty muted small" id="no-match" hidden>
            {t.noMatch}
          </p>
          <script nonce={c.get("nonce")}>
            {raw(`
const input = document.getElementById("filter");
const items = [...document.querySelectorAll("#artifacts li[data-text]")];
const none = document.getElementById("no-match");
input.addEventListener("input", () => {
  const q = input.value.trim().toLowerCase();
  let shown = 0;
  for (const li of items) { li.hidden = q !== "" && !li.dataset.text.includes(q); if (!li.hidden) shown++; }
  none.hidden = shown > 0;
});`)}
          </script>
        </>
      )}
    </Page>,
  );
});

/** The projects a person can see a page of, with those pages counted (hidden ones are not). */
export function visibleProjects(stats: ProjectStats[], access: Access): ProjectStats[] {
  return stats
    .filter((p) => !p.project || !access.hiddenProjects.has(p.project))
    .map((p) => ({ ...p, count: p.count - (access.hiddenPerProject.get(p.project) ?? 0) }))
    .filter((p) => p.count > 0);
}

/** What each project says about itself (its space's description), by name. */
async function listSpaceDescriptions(db: D1Database): Promise<Map<string, string>> {
  const { results } = await db
    .prepare("select name, description from spaces where description is not null and description != ''")
    .all<{ name: string; description: string }>();
  return new Map(results.map((r) => [r.name, r.description]));
}

/** The labels in use, each a link to its pages (in the project, when one is given). */
function LabelStrip(props: { labels: { label: string; count: number }[]; project?: string | null; current?: string }) {
  const t = LIST;
  const shown = props.labels.filter((l) => l.label !== HOME_LABEL).sort((a, b) => a.label.localeCompare(b.label));
  if (shown.length === 0) return null;
  const within = props.project === undefined ? "" : `&project=${encodeURIComponent(props.project ?? "")}`;
  return (
    <nav class="label-strip" aria-label={t.labels}>
      <span class="muted small">{t.labels}</span>
      {shown.slice(0, 40).map((l) => (
        <a
          class={`chip${l.label === props.current ? " current" : ""}`}
          href={`/?label=${encodeURIComponent(l.label)}${within}`}
          title={t.labeled(l.label)}
        >
          {l.label} {l.count}
        </a>
      ))}
    </nav>
  );
}

/** Pages as rows: title, badges, labels, description and when they last changed. */
function PageRows(props: {
  rows: (ArtifactRow & { allow_connect: string[] })[];
  showProject?: boolean;
  id?: string;
  open?: Map<string, number>;
}) {
  const t = LIST;
  return (
    <ul class="rows links" id={props.id}>
      {props.rows.map((a) => (
        <li data-text={`${a.title} ${a.description ?? ""} ${a.project ?? ""}`.toLowerCase()}>
          <div class="main">
            <a class="title" href={`/a/${a.id}`}>
              {a.title}
            </a>{" "}
            {props.showProject && a.project && <span class="badge">{a.project}</span>}{" "}
            {a.allow_connect.length > 0 && (
              <span class="badge warn" title={t.externalTitle(a.allow_connect.join(", "))}>
                {t.external}
              </span>
            )}{" "}
            {shareActive(a) && (
              <span class="badge accent" title={t.publicTitle(formatTime(a.share_expires_at!))}>
                {t.publicBadge}
              </span>
            )}{" "}
            {(props.open?.get(a.id) ?? 0) > 0 && (
              <span class="badge" title={t.openTitle}>
                {t.threads(props.open!.get(a.id)!)}
              </span>
            )}
            {a.description && <div class="desc">{a.description}</div>}
          </div>
          <div class="side">
            <Time iso={a.updated_at} />
          </div>
        </li>
      ))}
    </ul>
  );
}
