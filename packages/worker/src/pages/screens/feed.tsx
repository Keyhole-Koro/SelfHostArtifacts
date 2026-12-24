import { projectSchema } from "@artifact/shared";
import { Hono } from "hono";
import { raw } from "hono/html";
import { fromForm, passkeyed, signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { formFields } from "../../core/request.ts";
import { maySeeProject } from "../../projects/projects.ts";
import { CsrfField, Page, Time } from "../../ui/layout.tsx";
import { TREE_STYLES } from "../../ui/tree.tsx";
import { type ActivityRow, listActivity } from "../activity.ts";
import { LIST } from "../list-words.tsx";
import { listProjects } from "../lists.ts";
import { findNotification, listNotifications, markRead } from "../notifications.ts";
import { pageToSee } from "../pages.ts";
import { pageTarget, projectTarget, setWatch } from "../watches.ts";
import { actorLabel } from "../who.ts";
import { PROJECT_STYLES, projectHref } from "./home.tsx";

export const feedScreens = new Hono<AppEnv>();

export const ACTIVITY_STYLES = `
.feed { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); }
.feed li { display: flex; gap: var(--space-2); align-items: baseline; flex-wrap: wrap; padding: var(--space-2) 0; border-bottom: 1px solid var(--border); }
.feed li.unread { font-weight: 600; }
.feed li.unread::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); flex-shrink: 0; align-self: center; }
.feed .why { font-size: var(--text-xs); }
.feed .when { color: var(--text-2); font-size: var(--text-sm); margin-left: auto; font-weight: 400; }
.feed .quote { flex-basis: 100%; color: var(--text-2); font-size: var(--text-sm); font-weight: 400; border-left: 3px solid var(--border-strong); padding-left: var(--space-2); white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.feed li.unread .quote { color: var(--text); }
.feed .quote { order: 10; }
`;

/** Where it happened: the page, at its comment when it is about one. */
function activityHref(a: ActivityRow): string {
  const thread = a.thread_id ?? a.comment_id;
  return thread ? `/a/${a.artifact_id}?comments=1#c-${thread}` : `/a/${a.artifact_id}`;
}

/** "Sam's agent (work-laptop) changed Handbook", linking to the page or its comment, with the comment's text. */
export function ActivityLine(props: { a: ActivityRow; href?: string; project?: boolean }) {
  const { a } = props;
  const t = LIST;
  const who = actorLabel(a);
  const page = <a href={props.href ?? activityHref(a)}>{a.title}</a>;
  return (
    <>
      <span class="what">
        {t.did[a.kind](who, page)}
        {a.kind === "updated" && a.version !== null && a.version > 1 && (
          <>
            {" · "}
            <a class="muted small" href={`/a/${a.artifact_id}/diff?from=${a.version - 1}&to=${a.version}`}>
              {t.changes}
            </a>
          </>
        )}
      </span>
      {props.project && a.page_project && <span class="badge">{a.page_project}</span>}
      {a.comment_body && a.kind !== "resolved" && (
        <span class="quote">{a.comment_body.length > 160 ? `${a.comment_body.slice(0, 160)}…` : a.comment_body}</span>
      )}
    </>
  );
}

feedScreens.get("/notifications", signedIn, async (c) => {
  const viewer = c.get("viewer");
  const t = LIST;
  const rows = await listNotifications(c.var.work, viewer.userId, 100);
  return c.html(
    <Page title={t.notificationsTitle} viewer={viewer}>
      <style>{raw(ACTIVITY_STYLES)}</style>
      <div class="page-head">
        <div>
          <h1>{t.notificationsTitle}</h1>
          <p class="lead">{t.notificationsLead}</p>
        </div>
        {viewer.unread > 0 && viewer.sessionKind === "full" && (
          <form method="post" action="/notifications/read">
            <CsrfField token={viewer.csrf} />
            <button type="submit">{t.markAll}</button>
          </form>
        )}
      </div>
      {rows.length === 0 ? (
        <p class="muted">{t.nothingNotified}</p>
      ) : (
        <ul class="feed">
          {rows.map((n) => (
            <li class={n.read_at ? undefined : "unread"}>
              <ActivityLine a={n} href={`/notifications/${n.notification_id}/open`} project />
              <span class="badge why">{t.reason[n.reason]}</span>
              <span class="when">
                <Time iso={n.at} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Page>,
  );
});

/** Opens what a notification is about and marks it read. */
feedScreens.get("/notifications/:nid/open", signedIn, async (c) => {
  const viewer = c.get("viewer");
  const row = await findNotification(c.var.work, viewer.userId, c.req.param("nid"));
  if (!row) return c.redirect("/notifications", 303);
  // Reading changes nothing else, so a view-only session may mark it too.
  await markRead(c.env.DB, viewer.userId, row.notification_id);
  return c.redirect(activityHref(row), 303);
});

feedScreens.post("/notifications/read", passkeyed, fromForm, async (c) => {
  await markRead(c.env.DB, c.get("viewer").userId);
  return c.redirect("/notifications", 303);
});

/** What changed lately: everywhere, or in one project (?project=); ?before= goes further back. */
feedScreens.get("/activity", signedIn, async (c) => {
  const viewer = c.get("viewer");
  const t = LIST;
  const wanted = projectSchema.safeParse(c.req.query("project")?.trim() ?? "");
  const project = wanted.success && (await maySeeProject(c.var.work, wanted.data)) ? wanted.data : undefined;
  const before = c.req.query("before");
  const at = before && !Number.isNaN(Date.parse(before)) ? new Date(before).toISOString() : undefined;
  const LIMIT = 100;
  const rows = await listActivity(c.var.work, { limit: LIMIT, project, before: at });
  const projects = (await listProjects(c.var.work))
    .flatMap((p) => (p.project ? [p.project] : []))
    .sort((a, b) => a.localeCompare(b));
  const here = (extra: string) => `/activity?${project ? `project=${encodeURIComponent(project)}&` : ""}${extra}`;
  return c.html(
    <Page title={t.activityTitle} viewer={viewer}>
      <style>{raw(ACTIVITY_STYLES + PROJECT_STYLES + TREE_STYLES)}</style>
      <h1>{t.activityTitle}</h1>
      <p class="lead">{project ? t.activityProjectLead(project) : t.activityLead}</p>
      <nav class="label-strip" aria-label={t.projects}>
        <a class={`chip${project ? "" : " current"}`} href="/activity">
          {t.everything}
        </a>
        {projects.map((p) => (
          <a class={`chip${p === project ? " current" : ""}`} href={`/activity?project=${encodeURIComponent(p)}`}>
            {p}
          </a>
        ))}
      </nav>
      <ul class="feed">
        {rows.map((a) => (
          <li>
            <ActivityLine a={a} project={!project} />
            <span class="when">
              <Time iso={a.at} />
            </span>
          </li>
        ))}
      </ul>
      {rows.length === LIMIT && (
        <a class="more-link" href={here(`before=${encodeURIComponent(rows[rows.length - 1]!.at)}`)}>
          {t.older}
        </a>
      )}
    </Page>,
  );
});

/** Starts or stops watching a page or a project. */
feedScreens.post("/watch", passkeyed, fromForm, async (c) => {
  const viewer = c.get("viewer");
  const form = await formFields(c);
  const page = form.one("page") ?? "";
  const project = form.one("project") ?? "";
  const on = form.one("on") !== "0";
  if (page) {
    await pageToSee(c.var.work, page);
    await setWatch(c.env.DB, viewer.userId, pageTarget(page), on);
    return c.redirect(`/a/${page}`, 303);
  }
  if (!project || !projectSchema.safeParse(project).success || !(await maySeeProject(c.var.work, project)))
    return c.notFound();
  await setWatch(c.env.DB, viewer.userId, projectTarget(project), on);
  return c.redirect(projectHref(project), 303);
});
