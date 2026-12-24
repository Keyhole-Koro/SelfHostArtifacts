import { DESIGN_LABEL } from "@artifact/shared";
import { type Context, Hono } from "hono";
import { raw } from "hono/html";
import { whoSees } from "../../access/access.ts";
import { accessFor } from "../../access/lists.ts";
import { listAccess, restrictionsOn } from "../../access/restrictions.ts";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { all, sql } from "../../core/sql.ts";
import { issuesOfPage } from "../../issues/store.ts";
import { getSpace, peopleWhoCanSee } from "../../projects/spaces.ts";
import { mintContentToken, SANDBOX_FLAGS } from "../../render/content.ts";
import { frameSrc } from "../../render/doc.ts";
import { freshName, START_AGAIN, START_FRAME, START_FRESH_FRAME, TAKE_LINE } from "../../render/frame.ts";
import { jsonInScript } from "../../ui/inline.ts";
import { Bell, Time, TOKENS } from "../../ui/layout.tsx";
import { PAPER_STYLES, PaperLayoutChoice, PaperParts } from "../../ui/paper.tsx";
import { LabelChips, PageTree, TREE_STYLES } from "../../ui/tree.tsx";
import { markSeen, pageTarget, projectTarget, watching } from "../activity.ts";
import { type CommentRow, listComments, type Thread, threadsOf } from "../comments.ts";
import { designPages } from "../design.ts";
import { labelCounts, labelsOf } from "../labels.ts";
import { HOME_LABEL, homePages, listProjectPages, listProjectStats } from "../lists.ts";
import { mayChange, versionToSee } from "../pages.ts";
import { type LinkedPage, linkedFrom, linksTo } from "../search.ts";
import { shareActive, shareKey, sharePath } from "../share.ts";
import { versionAuthors } from "../store.ts";
import { markdownPages, TEMPLATE_LABEL } from "../templates.ts";
import { ancestorsOf } from "../tree.ts";
import { VIEWER } from "../viewer-words.tsx";
import { authorLabel } from "../who.ts";
import { projectHref, visibleProjects } from "./home.tsx";
import {
  AccessSection,
  CommentsPanel,
  LabelSection,
  LinksSection,
  MoveSection,
  NewPageForm,
  ShareSection,
  WatchControl,
} from "./viewer-panel.tsx";
import { VIEWER_STYLES } from "./viewer-styles.ts";

export const viewerScreen = new Hono<AppEnv>();

const SPEECH = (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);
const PENCIL = (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

async function viewerPage(c: Context<AppEnv>, id: string, requested: number | undefined) {
  const { page: artifact, version } = await versionToSee(c.var.work, id, requested);
  const viewer = c.get("viewer");
  const t = VIEWER;
  const access = await accessFor(c.env.DB, viewer);
  const tree = (await listProjectPages(c.env.DB, artifact.project)).filter((r) => !access.hiddenPages.has(r.id));
  const trail = ancestorsOf(tree, id);
  const editor = viewer.role !== "root" && viewer.sessionKind === "full" && (await mayChange(c.var.work, id));
  const visible = (rows: LinkedPage[]) => rows.filter((r) => access.sees(r));
  const [from, to, issues, comments, authors, homes, stats] = await Promise.all([
    linkedFrom(c.env.DB, id).then(visible),
    linksTo(c.env.DB, id).then(visible),
    issuesOfPage(c.env.DB, id, access.hiddenProjects),
    listComments(c.env.DB, id),
    versionAuthors(c.env.DB, id),
    homePages(c.env.DB, access.hiddenPages),
    listProjectStats(c.env.DB),
  ]);
  const threads = threadsOf(comments);
  const [watched, people, labelMap, restrictions, space] = await Promise.all([
    watching(c.env.DB, viewer.userId, [pageTarget(id), ...(artifact.project ? [projectTarget(artifact.project)] : [])]),
    // Those who can be named in the page's comments.
    all<{ id: string; name: string }>(
      c.env.DB,
      sql`select u.id, u.name from users u where ${whoSees(id)} order by u.name`,
    ),
    labelsOf(c.env.DB, [id]),
    restrictionsOn(c.env.DB, id),
    artifact.project ? getSpace(c.env.DB, artifact.project) : Promise.resolve(null),
  ]);
  const labels = labelMap.get(id) ?? [];
  const full = viewer.sessionKind === "full";
  const owner = viewer.role === "root";
  const canEdit = (owner || editor) && full;
  const mayRestrict = canEdit;
  const accessRows = mayRestrict ? await listAccess(c.env.DB, id) : [];
  // Those whom a restricted page can let in: whoever sees its project. The owner is never kept out.
  const letIn = mayRestrict
    ? (await peopleWhoCanSee(c.env.DB, artifact.project)).filter((person) => person.role !== "root")
    : [];
  const openThreads = threads.filter((x) => !x.first.resolved_at);
  const settles = (x: Thread) => full && (owner || editor || x.first.author_user === viewer.userId);
  const deletes = (x: CommentRow) => full && (owner || x.author_user === viewer.userId);
  const projects = visibleProjects(stats, access)
    .flatMap((p) => (p.project ? [p.project] : []))
    .sort((a, b) => a.localeCompare(b));
  const templates = canEdit
    ? (await markdownPages(c.env.DB, artifact.project, TEMPLATE_LABEL)).filter((r) => !access.hiddenPages.has(r.id))
    : [];
  const labelChoices = canEdit
    ? (await labelCounts(c.env.DB, access, artifact.project))
        .map((l) => l.label)
        .filter((l) => !labels.includes(l) && l !== HOME_LABEL && l !== DESIGN_LABEL)
    : [];
  // The owner sees whether agents follow a page of design instructions.
  const design =
    owner && labels.includes(DESIGN_LABEL)
      ? (await designPages(c.env.DB, { project: artifact.project })).find((p) => p.id === id)
      : undefined;
  const shareUrl = shareActive(artifact)
    ? `${c.get("config").origin}${sharePath(id, await shareKey(c.env.CONTENT_TOKEN_SECRET, id, artifact.share_nonce))}`
    : undefined;
  // The frame keeps this URL while the page is open: the script below renews its lease.
  const { token, exp } = await mintContentToken(
    c.env.CONTENT_TOKEN_SECRET,
    id,
    version.version,
    undefined,
    viewer.userId,
    true,
  );
  const src = frameSrc(token, version.entry);
  const openHref = `/a/${id}/open?v=${version.version}`;
  const nonce = c.get("nonce");
  const isLatest = version.version === artifact.current_version;
  const markdown = version.entry.endsWith(".md");
  // The fields of a Markdown page are filled in where it is read, by the people who may edit it.
  const fillable = isLatest && canEdit && markdown;
  const home = artifact.project ? homes.get(artifact.project) : undefined;
  // Reading a page answers the notifications about its changes; opening its comments, those too.
  const showComments = c.req.query("comments") === "1";
  const unread = Math.max(0, viewer.unread - (await markSeen(c.env.DB, viewer.userId, id, { comments: showComments })));
  const pageWatched = watched.has(pageTarget(id));
  const projectWatched = artifact.project ? watched.has(projectTarget(artifact.project)) : false;
  const shown = authors.find((a) => a.version === version.version);
  const author = authorLabel(shown);
  // The tree beside the page leaves out the project's front page: the project's name stands for it.
  const sideRows = home ? tree.filter((r) => r.id !== home.id) : tree;
  const crumbs = trail.filter((r) => r.id !== home?.id);
  const folded = crumbs.length > 2 ? crumbs.slice(-2) : crumbs;
  const front = artifact.project ? (home ? `/a/${home.id}` : projectHref(artifact.project)) : projectHref(null);
  const open = (q: string) => c.req.query(q) === "1";
  const moreOpen = open("labels") || open("access") || open("share") || open("move") || open("new");
  const restricted = restrictions.length > 0;
  const bypass = restricted || space?.access === "members";
  return c.html(
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{artifact.title}</title>
        <style>{raw(TOKENS + VIEWER_STYLES + TREE_STYLES + PAPER_STYLES)}</style>
        <script src="/assets/ui.js" defer></script>
        <script src="/assets/paper.js" defer></script>
      </head>
      <body>
        <script nonce={nonce}>
          {raw(`(() => { let on = null; try { on = localStorage.getItem("artifact.side"); } catch {}
  if (on === null ? window.innerWidth >= 900 : on === "1") document.body.classList.add("with-side"); })();`)}
        </script>
        <div class="bar">
          <button
            type="button"
            id="side-toggle"
            class="tool icon"
            aria-controls="side"
            aria-label={t.sideToggle}
            title={t.sideToggle}
          >
            ☰
          </button>
          <nav class="crumbs" aria-label={t.whereThisIs}>
            {artifact.project && artifact.id !== home?.id && (
              <>
                <a href={front} title={artifact.project}>
                  {artifact.project}
                </a>
                <span class="sep" aria-hidden="true">
                  ›
                </span>
              </>
            )}
            {crumbs.length > folded.length && (
              <>
                <a
                  href={`/a/${crumbs[crumbs.length - folded.length - 1]!.id}`}
                  title={crumbs
                    .slice(0, crumbs.length - folded.length)
                    .map((r) => r.title)
                    .join(" › ")}
                >
                  …
                </a>
                <span class="sep" aria-hidden="true">
                  ›
                </span>
              </>
            )}
            {folded.map((r) => (
              <>
                <a href={`/a/${r.id}`} title={r.title}>
                  {r.title}
                </a>
                <span class="sep" aria-hidden="true">
                  ›
                </span>
              </>
            ))}
            <span class="title" title={artifact.title}>
              {artifact.title}
            </span>
          </nav>
          {isLatest && (
            <span class="meta">
              {version.version === 1
                ? t.created(<Time iso={version.created_at} />, author)
                : t.updated(<Time iso={version.created_at} />, author)}
            </span>
          )}
          {version.source && (version.source.repo || version.source.commit) && (
            <span class="meta source" title={t.builtFromTitle(version.source)}>
              {t.builtFrom(version.source)}
            </span>
          )}
          <a id="newer" class="badge public keep" href={`/a/${id}`} hidden title={t.newerTitle} />
          <span id="editing" class="badge public keep" hidden />
          {version.allow_connect.length > 0 && (
            <span class="badge" title={t.externalTitle(version.allow_connect.join(", "))}>
              {t.external}
            </span>
          )}
          {shareUrl && (
            <span class="badge public" title={t.publicTitle}>
              {t.publicBadge}
            </span>
          )}
          {restricted && !mayRestrict && (
            <span
              class="badge public"
              title={restrictions.some((r) => r.restriction === "view") ? t.restrictedView : t.restrictedEdit}
            >
              {t.restricted}
            </span>
          )}
          {design && isLatest && (
            <span
              class={design.unused ? "badge keep" : "badge public keep"}
              title={design.unused ? t.instructsNotTitle(design.unused, design.by) : t.instructsTitle(artifact.project)}
            >
              {design.unused ? t.instructsNot : t.instructs}
            </span>
          )}
          {labels.length > 0 && (
            <span class="chips">
              <LabelChips labels={labels} project={artifact.project} />
            </span>
          )}
          <span class="spacer" />
          <div class="tools">
            {isLatest && canEdit && markdown && (
              <a href={`/a/${id}/edit`} class="tool primary" title={t.editTitle}>
                {PENCIL} <span class="label">{t.edit}</span>
              </a>
            )}
            <button type="button" id="comments-toggle" class="tool" aria-controls="comments" title={t.comments}>
              {SPEECH} <span class="label">{t.comments}</span>
              {openThreads.length > 0 && (
                <span class="count" title={t.openThreads(openThreads.length)}>
                  {openThreads.length}
                </span>
              )}
            </button>
            {full && (
              <WatchControl
                id={id}
                project={artifact.project}
                page={pageWatched}
                projectWide={projectWatched}
                csrf={viewer.csrf}
                class="watch-bar"
              />
            )}
            <details class="hist" data-menu>
              <summary class="tool" title={t.history}>
                <span class="label">{t.history}</span>
                <span class="hist-icon" aria-hidden="true">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                </span>{" "}
                ▾
              </summary>
              <div class="panel">
                {authors.map((v) => (
                  <div class={`row${v.version === version.version ? " current" : ""}`}>
                    <a class="v" href={v.version === artifact.current_version ? `/a/${id}` : `/a/${id}/v/${v.version}`}>
                      v{v.version}
                      {v.version === artifact.current_version && ` · ${t.latest}`}
                    </a>
                    <span class="who">
                      {authorLabel(v)} · <Time iso={v.created_at} />
                    </span>
                    {v.version > 1 ? (
                      <a class="diff" href={`/a/${id}/diff?from=${v.version - 1}&to=${v.version}`}>
                        {t.changes}
                      </a>
                    ) : (
                      <span />
                    )}
                  </div>
                ))}
                {authors.length > 1 && (
                  <a href={`/a/${id}/diff?from=${authors[1]!.version}&to=${authors[0]!.version}`} class="compare">
                    {t.compare}
                  </a>
                )}
              </div>
            </details>
            <details class="more" data-menu open={moreOpen}>
              <summary class="tool icon" aria-label={t.more} title={t.more}>
                ⋯
              </summary>
              <div class="panel more-panel">
                {full && (
                  <div class="phone-only">
                    <WatchControl
                      id={id}
                      project={artifact.project}
                      page={pageWatched}
                      projectWide={projectWatched}
                      csrf={viewer.csrf}
                      class="item"
                    />
                  </div>
                )}
                {isLatest && canEdit && (
                  <details data-section open={open("new")}>
                    <summary>{t.newPage}</summary>
                    <div class="sect">
                      <NewPageForm
                        id={id}
                        parent={artifact.parent}
                        project={artifact.project}
                        isHome={artifact.id === home?.id}
                        templates={templates}
                        csrf={viewer.csrf}
                      />
                    </div>
                  </details>
                )}
                {canEdit && (
                  <details data-section open={open("labels")}>
                    <summary>{t.labels}</summary>
                    <div class="sect">
                      <LabelSection id={id} labels={labels} choices={labelChoices} csrf={viewer.csrf} />
                    </div>
                  </details>
                )}
                {canEdit && (
                  <details data-section open={open("move")}>
                    <summary>{t.move}</summary>
                    <div class="sect">
                      <MoveSection
                        id={id}
                        project={artifact.project}
                        projects={owner ? projects : undefined}
                        csrf={viewer.csrf}
                        tree={tree}
                        parent={artifact.parent}
                      />
                    </div>
                  </details>
                )}
                {mayRestrict && (
                  <details data-section open={open("access")}>
                    <summary>
                      {t.who}
                      {restricted && <span class="badge public">{t.restricted}</span>}
                    </summary>
                    <div class="sect">
                      <AccessSection
                        id={id}
                        csrf={viewer.csrf}
                        restrictions={restrictions}
                        rows={accessRows}
                        people={letIn}
                        me={viewer.userId}
                      />
                    </div>
                  </details>
                )}
                {owner && full && (
                  <details data-section open={open("share")}>
                    <summary>
                      {t.publicLink}
                      {shareUrl && <span class="badge public">{t.publicBadge}</span>}
                    </summary>
                    <div class="sect">
                      <ShareSection
                        id={id}
                        artifact={artifact}
                        shareUrl={shareUrl}
                        bypass={bypass}
                        csrf={viewer.csrf}
                      />
                    </div>
                  </details>
                )}
                {(from.length > 0 || to.length > 0 || issues.length > 0) && (
                  <details data-section>
                    <summary>{t.linked(from.length + to.length + issues.length)}</summary>
                    <div class="sect">
                      <LinksSection from={from} to={to} issues={issues} />
                    </div>
                  </details>
                )}
                {isLatest && canEdit && !markdown && (
                  <a href={`/a/${id}/edit`} class="item" title={t.editSourceTitle}>
                    {t.editSource}
                  </a>
                )}
                <button type="button" class="item" data-copy={`/a/${id}`} data-copied={t.copied} title={t.copyTitle}>
                  {t.copyLink}
                </button>
                <a
                  id="open"
                  href={openHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="item"
                  title={t.newTabTitle}
                >
                  {t.newTab} ↗
                </a>
                <PaperLayoutChoice />
              </div>
            </details>
            <span class="divider" aria-hidden="true" />
            <Bell unread={unread} class="tool icon bell" />
          </div>
        </div>
        <div class="main">
          <nav id="side" class="side" aria-label={t.sideToggle}>
            <div class="site">
              <a href="/">{t.site}</a>
              <a href="/activity" class="muted small">
                {t.activity}
              </a>
            </div>
            <form method="get" action="/search" role="search">
              <input type="search" name="q" placeholder={t.search} aria-label={t.search} />
            </form>
            <div class={`proj${artifact.id === home?.id ? " current" : ""}`}>
              <a href={front} title={artifact.project ? t.frontPage(artifact.project) : t.noProject}>
                {artifact.project ?? t.noProject}
              </a>
              {projects.length > 0 && (
                <details class="switch" data-menu>
                  <summary title={t.switchProject} aria-label={t.switchProject}>
                    ▾
                  </summary>
                  <div class="panel">
                    {projects.map((p) => (
                      <a
                        href={homes.get(p) ? `/a/${homes.get(p)!.id}` : projectHref(p)}
                        class={p === artifact.project ? "current" : undefined}
                      >
                        {p}
                      </a>
                    ))}
                    {visibleProjects(stats, access).some((p) => p.project === null) && (
                      <a href={projectHref(null)}>{t.noProject}</a>
                    )}
                  </div>
                </details>
              )}
            </div>
            <div class="links">
              <a href={projectHref(artifact.project)}>{t.allPages}</a>
              {artifact.project && (
                <a href={`/activity?project=${encodeURIComponent(artifact.project)}`}>{t.activity}</a>
              )}
            </div>
            <PageTree
              rows={sideRows}
              current={id}
              open={new Set([...trail.map((r) => r.id), id])}
              project={artifact.project}
            />
          </nav>
          <div class="frame-col">
            {!isLatest && (
              <div class="old-strip">
                {t.oldVersion(version.version, artifact.current_version)} · <a href={`/a/${id}`}>{t.showLatest}</a>
              </div>
            )}
            <div
              id="frame-area"
              class="frame-area"
              data-base={`/c/${token}/`}
              data-id={id}
              data-version={String(version.version)}
              data-csrf={viewer.csrf}
              data-title={artifact.title}
            >
              <iframe
                id="frame"
                src={src}
                sandbox={SANDBOX_FLAGS}
                title={artifact.title}
                name={fillable ? freshName() : undefined}
              />
              <script nonce={nonce}>{raw(fillable ? START_FRESH_FRAME : START_FRAME)}</script>
              <PaperParts />
            </div>
            {fillable && (
              <div id="fill-bar" class="fill-bar" hidden>
                <span id="fill-status" class="fill-status" aria-live="polite" />
                <button type="button" id="fill-retry" hidden>
                  {t.fillRetry}
                </button>
                <button type="button" id="fill-reload" hidden>
                  {t.fillReload}
                </button>
              </div>
            )}
          </div>
          <button type="button" id="sel-btn" class="sel-btn" hidden>
            {t.selection}
          </button>
          <CommentsPanel
            id={id}
            threads={threads}
            shown={version.version}
            csrf={viewer.csrf}
            canWrite={full}
            canSettle={settles}
            canDelete={deletes}
          />
        </div>
        <script nonce={nonce}>
          {raw(`
${TAKE_LINE}${START_AGAIN}const toggle = document.getElementById("side-toggle");
if (toggle) {
  const sync = () => toggle.setAttribute("aria-expanded", String(document.body.classList.contains("with-side")));
  sync();
  toggle.addEventListener("click", () => {
    const on = document.body.classList.toggle("with-side");
    try { localStorage.setItem("artifact.side", on ? "1" : "0"); } catch {}
    sync();
  });
}
const lease = { url: ${JSON.stringify(`/a/${id}/lease`)}, token: ${JSON.stringify(token)}, version: ${version.version}, exp: ${exp} };
// The address this page gave its frame, and the version it names.
const given = { token: lease.token, version: lease.version };
const csrf = ${jsonInScript(viewer.csrf)};
// Someone saving or editing this page meanwhile: say so, and offer the newer version.
{
  const shown = ${version.version}, latest = ${JSON.stringify(isLatest)};
  const NEWER = ${jsonInScript(t.newer("{n}", "{by}"))}, EDITING = ${jsonInScript(t.editing("{names}"))};
  const newer = document.getElementById("newer"), editors = document.getElementById("editing");
  const poll = async () => {
    if (document.hidden) return;
    try {
      const res = await fetch(${JSON.stringify(`/a/${id}/state`)}, { credentials: "same-origin" });
      if (!res.ok) return;
      const s = await res.json();
      if (latest && s.version > shown) { newer.textContent = NEWER.replace("{n}", s.version).replace("{by}", s.by); newer.hidden = false; }
      editors.textContent = s.editing.length ? EDITING.replace("{names}", s.editing.join(", ")) : "";
      editors.hidden = !s.editing.length;
    } catch {}
  };
  setInterval(poll, 30000);
  document.addEventListener("visibilitychange", poll);
  poll();
}
// Comments beside the page; a passage selected in the page can be commented on, and commented ones are marked.
const frame = document.getElementById("frame");
let seen = ${JSON.stringify(showComments)};
const commentsOn = (on) => {
  document.body.classList.toggle("with-comments", on);
  document.getElementById("comments-toggle").setAttribute("aria-expanded", String(on));
  // Opening the comments answers the notifications about them.
  if (on && !seen) {
    seen = true;
    fetch(${JSON.stringify(`/a/${id}/seen`)}, { method: "POST", credentials: "same-origin", headers: { "x-csrf": csrf } })
      .then((r) => r.ok ? r.json() : null).then((r) => {
        const n = document.querySelector(".bell-count");
        if (r && n && r.unread >= 0) { if (r.unread === 0) n.remove(); else n.textContent = r.unread > 99 ? "99+" : String(r.unread); }
      }).catch(() => {});
  }
};
document.getElementById("comments-toggle").addEventListener("click", () => commentsOn(!document.body.classList.contains("with-comments")));
if (${JSON.stringify(showComments)}) commentsOn(true);
const quotes = ${jsonInScript(openThreads.filter((x) => x.first.quote).map((x) => ({ id: x.first.id, text: x.first.quote })))};
const selBtn = document.getElementById("sel-btn");
let selected = "";
window.addEventListener("message", (e) => {
  if (e.source !== frame.contentWindow) return;
  const d = e.data || {};
  // The passages people commented on are told to this page alone, not to one that a link in it led to.
  // An earlier address of this page is fine, with the reader's place in it, unless it shows another version than
  // this page names, or a text that is filled in: that is saved from the address given to it alone.
  if (d.type === "artifact:ready") versionIn(d.token).then((version) => {
    if (version === given.version && (d.token === given.token || !${JSON.stringify(fillable)})) frame.contentWindow.postMessage({ type: "artifact:highlight", quotes }, "*");
    else if (version) startAgain(frame);
  });
  if (d.type === "artifact:selection" && typeof d.text === "string") { selected = d.text.slice(0, 500); selBtn.hidden = !selected || !document.getElementById("c-body"); }
  if (d.type === "artifact:comment" && quotes.some((q) => q.id === d.id)) {
    commentsOn(true);
    const el = document.getElementById("c-" + d.id);
    if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1500); }
  }
});
selBtn.addEventListener("click", () => {
  commentsOn(true);
  document.getElementById("c-quote").value = selected;
  const show = document.getElementById("c-quote-show");
  show.textContent = selected; show.hidden = false;
  document.getElementById("c-body").focus();
  selBtn.hidden = true;
});
for (const q of document.querySelectorAll("[data-focus]")) q.addEventListener("click", () => frame.contentWindow.postMessage({ type: "artifact:focus", id: q.dataset.focus }, "*"));
// The page's fields are filled in where it is read (FILL_DOM in doc.ts) and saved by themselves: a
// moment after the typing stops, and when the page is left or hidden. Each save is a new version,
// saved and merged the way the editor's are; the bar under the page says how it went.
if (${JSON.stringify(fillable)}) {
  const bar = document.getElementById("fill-bar"), say = document.getElementById("fill-status");
  const retry = document.getElementById("fill-retry"), reload = document.getElementById("fill-reload");
  const SAVING = ${jsonInScript(t.fillSaving)}, SAVED = ${jsonInScript(t.fillSaved)}, PAUSE = 1500;
  // base: the version the page's text is from. text: that text with what is filled in, while it
  // waits to be saved. kept: the save on its way arrives even if the page is left (keepalive).
  // reopened: the page was opened in the frame once more and has no boxes now, so what waits is only here.
  let base = ${version.version}, text = null, timer = 0, saving = false, kept = false, stopped = false, savedOnce = false, raced = 0, reopened = false;
  const show = (message, then) => {
    say.textContent = message;
    say.className = "fill-status" + (then ? " error" : "");
    bar.hidden = !message;
    retry.hidden = then !== "retry";
    reload.hidden = then !== "reload";
  };
  const stop = (message) => { stopped = true; clearTimeout(timer); show(message, "reload"); };
  const again = () => stop(${jsonInScript(t.fillAgain)});
  const later = (ms) => { clearTimeout(timer); timer = setTimeout(save, ms); };
  async function save() {
    clearTimeout(timer);
    if (saving || stopped || text === null) return;
    const markdown = text, body = JSON.stringify({ base_version: base, markdown, merge: true, autosave: true });
    text = null; saving = true; kept = new Blob([body]).size < 60000;
    show(SAVING);
    let res = null, out = {};
    try {
      res = await fetch(${JSON.stringify(`/a/${id}/edit`)}, {
        method: "POST", credentials: "same-origin", redirect: "manual", keepalive: kept,
        headers: { "content-type": "application/json", "x-csrf": csrf }, body,
      });
      out = await res.json().catch(() => ({}));
    } catch {}
    saving = false;
    if (res && res.ok && Number.isInteger(out.version)) {
      savedOnce = true; raced = 0;
      if (reopened && text !== null) {
        // Typed during this save, and it has all of it in. Someone else's changes it has not: those are merged.
        if (typeof out.markdown !== "string") base = out.version;
        return save();
      }
      // What was typed meanwhile is against the old text: the page sends it again against the saved one.
      base = out.version; text = null;
      if (reopened) return again();
      tell({ type: "artifact:fill-saved", version: base, markdown: typeof out.markdown === "string" ? out.markdown : markdown });
      show(SAVED);
      return;
    }
    if (text === null) text = markdown;
    // Another save landed in the same instant: the next try merges with it.
    if (res && res.status === 409 && out.by === undefined && raced++ < 2) return later(0);
    if (res && res.status === 409) return stop(${jsonInScript(t.fillConflict("{n}", "{by}"))}.replace("{n}", out.current_version).replace("{by}", out.by || "Someone"));
    if (res && res.type === "opaqueredirect") return stop(${jsonInScript(t.fillSignedOut)});
    show(out.error || ${jsonInScript(t.fillFailed)}, "retry");
  }
  // Heard through the page's own line (src/render/frame.ts): what another page in the frame says is not saved.
  const tell = takeLine(frame, lease.token, (d) => {
    if (d.type === "artifact:fill-change" && d.version === base && typeof d.markdown === "string" && Number.isInteger(d.count) && !stopped) {
      if (d.count > 0) { text = d.markdown; show(SAVING); later(PAUSE); }
      else { text = null; clearTimeout(timer); if (!saving) show(savedOnce ? SAVED : ""); }
    }
    if (d.type === "artifact:fill-stale") { text = null; stop(${jsonInScript(t.fillStale)}); }
  }, () => {
    reopened = true;
    if (text !== null) save();
    else if (!saving && !stopped) again();
  });
  tell({ type: "artifact:fill-on", version: base });
  retry.addEventListener("click", () => save());
  reload.addEventListener("click", () => location.reload());
  addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") save(); });
  addEventListener("pagehide", () => save());
  // Leaving saves what waits; it asks first only when that cannot be sure to arrive.
  addEventListener("beforeunload", (e) => {
    save();
    if (text !== null || (saving && !kept)) { e.preventDefault(); e.returnValue = ""; }
  });
}
// @ in a comment suggests the people who can see this page; choosing one records who was named.
const people = ${jsonInScript(people)};
for (const area of document.querySelectorAll(".comments textarea")) {
  const ids = area.form.querySelector('input[name="mentions"]');
  const list = document.createElement("ul"); list.className = "mention-list"; list.hidden = true;
  area.after(list);
  let at = -1, picks = [], on = 0;
  const close = () => { list.hidden = true; at = -1; };
  const choose = (p) => {
    area.setRangeText("@" + p.name + " ", at, area.selectionStart, "end");
    ids.value = [...new Set([...ids.value.split(",").filter(Boolean), p.id])].join(",");
    close(); area.focus();
  };
  const show = () => {
    list.replaceChildren(...picks.map((p, k) => { const li = document.createElement("li"); li.textContent = p.name; if (k === on) li.className = "on"; li.addEventListener("mousedown", (e) => { e.preventDefault(); choose(p); }); return li; }));
    list.hidden = picks.length === 0;
  };
  area.addEventListener("input", () => {
    const before = area.value.slice(0, area.selectionStart), m = /(^|\\s)@([^@\\n]{0,30})$/.exec(before);
    if (!m) return close();
    at = before.length - m[2].length - 1;
    const q = m[2].toLowerCase();
    picks = people.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 6); on = 0; show();
  });
  area.addEventListener("keydown", (e) => {
    if (list.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); on = (on + (e.key === "ArrowDown" ? 1 : picks.length - 1)) % picks.length; show(); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); choose(picks[on]); }
    else if (e.key === "Escape") close();
  });
  area.addEventListener("blur", () => setTimeout(close, 150));
}
// Names in comments stand out: each text node is split at "@Name", nothing is parsed as HTML.
for (const b of document.querySelectorAll(".c-body")) {
  const text = b.textContent, names = people.map((p) => "@" + p.name).filter((n) => text.includes(n));
  if (!names.length) continue;
  const parts = [];
  let rest = text;
  while (rest) {
    let best = -1, name = "";
    for (const n of names) { const k = rest.indexOf(n); if (k >= 0 && (best < 0 || k < best)) { best = k; name = n; } }
    if (best < 0) { parts.push(rest); break; }
    if (best > 0) parts.push(rest.slice(0, best));
    const span = document.createElement("span"); span.className = "mention"; span.textContent = name; parts.push(span);
    rest = rest.slice(best + name.length);
  }
  b.replaceChildren(...parts);
}
// A link to another artifact, clicked inside the page (see NAV_JS in content.ts), opens it as a
// paper inside the page (ui/paper-client.ts); the paper's "Go to page" goes there.
// The page's #fragment and the address bar's go together (see NAV_JS), and "Open" and the newer
// version open the page at the same place.
const placeLinks = (hash) => {
  document.getElementById("open").href = ${JSON.stringify(openHref)} + hash;
  document.getElementById("newer").href = ${JSON.stringify(`/a/${id}`)} + hash;
};
placeLinks(location.hash);
window.addEventListener("message", (e) => {
  if (e.source !== frame.contentWindow) return;
  const d = e.data || {};
  if (d.type !== "artifact:hash" || typeof d.hash !== "string" || d.hash.length > 2000) return;
  const url = new URL(location.href);
  url.hash = d.hash;
  if (url.href !== location.href) history.replaceState(history.state, "", url);
  placeLinks(url.hash);
});
window.addEventListener("hashchange", () => {
  frame.contentWindow.postMessage({ type: "artifact:hash", hash: location.hash }, "*");
  placeLinks(location.hash);
});
// The frame's URL runs out ten minutes after it was made unless its lease is renewed: renew it
// while this page is open, so the page in the frame keeps working and is never reloaded. Returns the
// version of this page that is at the address with this token, or 0.
async function renew(token) {
  try {
    const res = await fetch(lease.url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-csrf": ${JSON.stringify(viewer.csrf)} },
      body: JSON.stringify({ token }),
    });
    if (!res.ok) return 0;
    const { exp, version } = await res.json();
    Object.assign(lease, { token, version, exp });
    return version;
  } catch { return 0; }
}
const refresh = () => { if (Date.now() / 1000 >= lease.exp - 120) void renew(lease.token); };
// The version of this page that a document in the frame shows, by the token of its address; 0 for another page.
// The Back button may have opened the frame at the address it had on an earlier visit: the server knows
// that one too, and it is kept from then on.
async function versionIn(token) {
  return token === lease.token ? lease.version : typeof token === "string" ? renew(token) : 0;
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
window.addEventListener("focus", refresh);
setInterval(refresh, 60000);
const copy = document.getElementById("share-copy");
if (copy) copy.addEventListener("click", async () => {
  const input = document.getElementById("share-url");
  const label = copy.textContent;
  try { await navigator.clipboard.writeText(input.value); copy.textContent = ${jsonInScript(t.copied)}; }
  catch { input.select(); }
  setTimeout(() => { copy.textContent = label; }, 1500);
});`)}
        </script>
      </body>
    </html>,
  );
}

viewerScreen.get("/a/:id", signedIn, (c) => viewerPage(c, c.req.param("id"), undefined));

viewerScreen.get("/a/:id/v/:version{[0-9]+}", signedIn, (c) =>
  viewerPage(c, c.req.param("id"), Number(c.req.param("version"))),
);
