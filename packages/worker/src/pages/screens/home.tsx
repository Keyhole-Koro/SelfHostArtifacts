import { labelSchema } from "@artifact/shared";
import { type Context, Hono } from "hono";
import { raw } from "hono/html";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { formatTime, Page, Time } from "../../ui/layout.tsx";
import { TREE_STYLES } from "../../ui/tree.tsx";
import { openThreadCounts } from "../comments.ts";
import { LIST } from "../list-words.tsx";
import { type ArtifactWithVersion, listArtifacts, listLabels } from "../lists.ts";
import { shareActive } from "../share.ts";
import { LabelStrip, PROJECT_STYLES, projectHref } from "./list-parts.tsx";
import { projectScreen } from "./project.tsx";

export const homeScreen = new Hono<AppEnv>();

/**
 * `/?all=1` is every page, newest first; `/?label=x` the pages with a label (in a project with `&project=`);
 * `/?project=x` one project's pages as a tree; `/?project=` those without one. Without any of them it is home/screens.ts.
 */
homeScreen.get("/", signedIn, (c) => {
  const asked = c.req.query("project")?.trim();
  const project = asked === undefined ? undefined : asked || null;
  const label = labelSchema.safeParse(c.req.query("label") ?? "").data;
  if (label) return pagesScreen(c, project, label);
  if (project !== undefined) return projectScreen(c, project);
  return pagesScreen(c);
});

/** Every page, or the pages with a label: a flat list, newest first. */
async function pagesScreen(c: Context<AppEnv>, project?: string | null, label?: string) {
  const { work, viewer, nonce } = c.var;
  const t = LIST;
  const [rows, labels, open] = await Promise.all([
    listArtifacts(work, { project, label, limit: 200 }),
    listLabels(work, project),
    openThreadCounts(work.db),
  ]);
  const clear = project === undefined ? "/?all=1" : projectHref(project);
  return c.html(
    <Page title={label ? `${t.labelTitle(label)} · Artifacts` : `${t.allTitle} · Artifacts`} viewer={viewer}>
      <style>{raw(PROJECT_STYLES + TREE_STYLES)}</style>
      <a class="up" href={project === undefined ? "/" : projectHref(project)}>
        {project === undefined ? t.backToProjects : `← ${project ?? t.noProject}`}
      </a>
      <div class="page-head">
        <div>
          <h1>{label ? t.labelTitle(label) : t.allTitle}</h1>
          <p class="lead">
            {label ? t.labelLead(rows.length, project) : t.allLead(rows.length)}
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
      <LabelStrip labels={labels} project={project} current={label} />
      {rows.length === 0 ? (
        <div class="card">
          <p class="muted small" style="margin:0">
            {t.noPageHere} <a href="/?all=1">{t.showAll}</a>
          </p>
        </div>
      ) : (
        <>
          <PageRows rows={rows} showProject={project === undefined} id="artifacts" open={open} />
          <p class="empty muted small" id="no-match" hidden>
            {t.noMatch}
          </p>
          <script nonce={nonce}>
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
}

/** Pages as rows: title, badges, labels, description and when they last changed. */
function PageRows(props: {
  rows: ArtifactWithVersion[];
  showProject: boolean;
  id?: string;
  /** How many threads of each page are open. */
  open: Map<string, number>;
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
            {props.open.has(a.id) && (
              <span class="badge" title={t.openTitle}>
                {t.threads(props.open.get(a.id)!)}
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
