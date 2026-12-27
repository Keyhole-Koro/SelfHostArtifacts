import { projectSchema } from "@rolltop/shared";
import { Hono } from "hono";
import { fromForm, passkeyed, signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { formFields } from "../../core/request.ts";
import { all } from "../../core/sql.ts";
import { chip } from "../../fronts/blocks/pick.ts";
import { isSameName } from "../../projects/projects.ts";
import { railQuery } from "../../projects/rail.ts";
import { plainText } from "../../render/markdown.ts";
import { aroundLists, thereQuery } from "../../site/places.ts";
import { siteScreen } from "../../site/screen.ts";
import type { RailProject } from "../../ui/frame.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { projectSign } from "../../ui/looks.ts";
import { byDay, form, hour, more, row, saysDone, title, toast } from "../../ui/parts.ts";
import { addressAfter, addressWith, justDone, type Screen } from "../../ui/screen.ts";
import { dayName } from "../../ui/when.ts";
import { whoDid } from "../../ui/who.ts";
import { FRAME_WORDS } from "../../ui/words.ts";
import { type ActivityRow, activityQuery } from "../activity.ts";
import { threadAddress } from "../comments.ts";
import { FEED_WORDS } from "../feed-words.ts";
import {
  findNotification,
  markAllRead,
  markRead,
  markSeen,
  markUnread,
  type NotificationRow,
  notificationsQuery,
} from "../notifications.ts";
import { pageToSee } from "../pages.ts";
import { pageTarget, projectTarget, setWatch, watchingQuery } from "../watches.ts";
import { backTo } from "./manage.ts";

/** What happened on the pages: all of it, and what somebody is told of. */
export const feedScreens = new Hono<AppEnv>();
/** Where somebody reads what they are told of. */
const HERE = "/notifications";

const ROWS = 100;

/** `?project=` narrows it to one, `?before=` goes further back. */
feedScreens.get("/activity", signedIn, (c) => {
  const { work } = c.var;
  const project = projectSchema.safeParse(c.req.query("project")?.trim()).data;
  const since = Date.parse(c.req.query("before") ?? "");
  const before = Number.isNaN(since) ? undefined : new Date(since).toISOString();
  return siteScreen(
    c,
    [
      thereQuery(work),
      activityQuery(work, { project, before, limit: ROWS }),
      watchingQuery(work, project ? [projectTarget(project)] : []),
    ],
    ([[there], rows, watched], screen, projects) => {
      if (project && !projects.some(({ name }) => name === project)) {
        const meant = projects.find(({ name }) => isSameName(name, project));
        return meant ? c.redirect(addressWith(screen.url, { project: meant.name }), 302) : c.notFound();
      }
      const t = FEED_WORDS[screen.lang];
      const chips = projects.map(({ name }) =>
        chip({ name, href: addressWith(screen.url, { project: name, before: null }), current: name === project }),
      );
      const last = rows.length === ROWS && rows.at(-1)!.at;
      return {
        ...aroundLists(screen, there!, "activity"),
        title: [t.activity, project].filter(Boolean).join(" – "),
        place: `${project ?? ""} ${before ?? ""}`,
        centre: html`<section class="block list-head"><h2>${t.activity}</h2>${project && watchButton(screen, project, watched.length > 0)}</section>${
          projects.length > 1 &&
          html`<div class="chips" role="group" aria-label="${t.projects}">${chip({
            name: t.everywhere,
            href: addressWith(screen.url, { project: null, before: null }),
            current: !project,
          })}${chips}</div>`
        }<section class="block is-list">${before && more(addressWith(screen.url, { before: null }), t.latest)}${
          rows.length
            ? drawActivity(rows, screen, project ? undefined : projects)
            : html`<p class="empty">${t.nothing}</p>`
        }${last && more(addressWith(screen.url, { before: last }), t.older)}</section>`,
        toast: saysDone(screen, { watched: t.watched, unwatched: t.unwatched }),
      };
    },
  );
});

/** Whether they hear of everything that changes in the project. */
function watchButton(screen: Screen, project: string, on: boolean): Piece {
  if (screen.viewer.sessionKind !== "full") return null;
  const t = FEED_WORDS[screen.lang];
  return form(
    screen,
    "/watch",
    { project, on: on ? 0 : 1 },
    html`<button class="btn" aria-pressed="${String(on)}">${icon(on ? "check" : "bell", 18)}${on ? t.watching : t.watch}</button>`,
  );
}

/** `projects`: rows of several of them stand together, so that each says of which one it is. */
export const drawActivity = (rows: readonly ActivityRow[], screen: Screen, projects?: readonly RailProject[]): Html =>
  drawDays(together(rows, screen), screen, (one) => drawLine(one, screen, { projects }));

const drawDays = <Row extends ActivityRow>(rows: readonly Row[], { clock }: Screen, draw: (row: Row) => Html): Html =>
  byDay(
    rows,
    clock,
    ({ at }) => at,
    (those) => html`<div class="rows">${those.map(draw)}</div>`,
  );

/** The same change several times after one another, as an agent makes them. */
type Line<Row extends ActivityRow = ActivityRow> = Row & {
  /** How many there are, and the version with which the first of them began. */
  times?: number;
  from?: number;
};

/** What changed is said once for a page as long as the same agent or person goes on changing it, on one day. */
function together<Row extends ActivityRow>(
  rows: readonly Row[],
  { clock }: Screen,
  isLike: (one: Row, other: Row) => boolean = () => true,
): Line<Row>[] {
  const lines: Line<Row>[] = [];
  for (const one of rows) {
    const last = lines.at(-1);
    const goesOn =
      last?.kind === "updated" &&
      one.kind === "updated" &&
      last.artifact_id === one.artifact_id &&
      last.actor_name === one.actor_name &&
      dayName(last.at, clock) === dayName(one.at, clock) &&
      isLike(last, one);
    const from = one.version ? one.version - 1 : undefined;
    if (goesOn) Object.assign(last, { times: (last.times ?? 1) + 1, from });
    else lines.push({ ...one, ...(from !== undefined && { from }) });
  }
  return lines;
}

interface How {
  projects?: readonly RailProject[] | undefined;
  /** Where the row leads, if not simply to the page. */
  href?: string;
  /** Why the reader is told of it, and whether they have read it. */
  because?: string;
  news?: boolean;
}

function drawLine(one: Line, screen: Screen, { projects, href, because, news = false }: How): Html {
  const { lang, viewer, clock } = screen;
  const t = FEED_WORDS[lang];
  const who = whoDid(
    {
      name: one.actor_name,
      person: one.actor_user,
      agentOf: one.actor_device && one.agent_of,
      agentOfId: one.actor_device && one.agent_of_id,
    },
    viewer.userId,
    lang,
  );
  const said = one.kind !== "resolved" && plainText((one.comment_body ?? "").slice(0, 600)).slice(0, 200);
  return row({
    href: href ?? addressOf(one),
    title: one.title,
    sign: projects ? projectSign(projects, one.page_project) : html`<span class="ic">${icon("page", 18)}</span>`,
    under: [projects && one.page_project, t.did[one.kind](who), (one.times ?? 1) > 1 && t.times(one.times!), because],
    quote: said && title(said),
    also: !href &&
      one.kind === "updated" &&
      !!one.from && {
        href: `/a/${one.artifact_id}/diff?from=${one.from}&to=${one.version}`,
        says: t.changes,
      },
    end: hour(one.at, clock),
    news: news && t.unread,
  });
}

/** Where it happened: the page, at the thread of its comment when it is about one, and at the answer that it tells of. */
function addressOf({ artifact_id, thread_id, comment_id, thread_quote, thread_settled, kind }: ActivityRow): string {
  const id = thread_id || comment_id; // "" is what older versions kept for no thread.
  return id
    ? threadAddress(
        artifact_id,
        { id, quote: thread_quote, resolved_at: thread_settled },
        kind === "replied" ? comment_id : null,
      )
    : `/a/${artifact_id}`;
}

feedScreens.get("/notifications", signedIn, (c) =>
  siteScreen(c, [notificationsQuery(c.var.work, ROWS)], ([rows], screen, projects) => {
    const t = FEED_WORDS[screen.lang];
    const mayRead = screen.viewer.unread > 0 && screen.viewer.sessionKind === "full";
    const line = (one: Line<NotificationRow>) =>
      drawLine(one, screen, {
        projects,
        href: `/notifications/${one.notification_id}/open`,
        because: t.because[one.reason],
        news: !one.read_at,
      });
    return {
      at: "notifications",
      heading: FRAME_WORDS[screen.lang].notifications,
      tools: mayRead && form(screen, "/notifications/read", {}, readAll(t.readAll)),
      keepTools: true,
      toast: done(screen),
      centre: html`<section class="block is-list">${
        rows.length
          ? drawDays(
              together(rows, screen, (one, other) => !one.read_at === !other.read_at),
              screen,
              line,
            )
          : html`<h2>${t.noNews}</h2><p class="soft">${title(t.whenNews)}</p>`
      }${more("/activity", t.activity)}</section>`,
    };
  }),
);

const readAll = (says: string): Html => html`<button class="tool text">${icon("check", 20)}${says}</button>`;

/** Opens what a notification is about, and marks it as read, and with a change the earlier ones, which the page has too. */
feedScreens.get("/notifications/:nid/open", signedIn, async (c) => {
  const row = await findNotification(c.var.work, c.req.param("nid"));
  if (!row) return c.redirect("/notifications", 303);
  // Reading changes nothing else, so a view-only session may mark it too.
  if (row.comment_id) await markRead(c.var.work, row.notification_id);
  else await markSeen(c.var.work, row.artifact_id, { comments: false });
  return c.redirect(addressOf(row), 303);
});

/** Marks all as read, and says how many: one press in the header takes away every sign of what still waits. */
feedScreens.post("/notifications/read", passkeyed, fromForm, async (c) => {
  const { work, viewer, config } = c.var;
  const { at, count } = await markAllRead(work);
  const url = new URL(HERE, config.origin);
  return c.redirect(count ? addressAfter({ url, viewer }, "read", `${count}.${at}`) : HERE, 303);
});

/** Takes that back: what was marked at that moment is unread again. */
feedScreens.post("/notifications/unread", passkeyed, fromForm, async (c) => {
  const { work, viewer, config } = c.var;
  const at = (await formFields(c)).one("at") ?? "";
  const back = /^\d{1,15}$/.test(at) ? await markUnread(work, Number(at)) : 0;
  const url = new URL(HERE, config.origin);
  return c.redirect(back ? addressAfter({ url, viewer }, "unread") : HERE, 303);
});

/** The line that says what was just done with all of them: "read.<how many>.<when>", and "unread". */
function done(screen: Screen): Piece {
  const { what, about = "" } = justDone(screen) ?? {};
  const t = FEED_WORDS[screen.lang];
  if (what === "unread") return toast(t.unreadAgain);
  const [, count, at] = /^(\d+)\.(\d+)$/.exec(about) ?? [];
  if (what !== "read" || !count || !at) return null;
  const undo = html`<button>${FRAME_WORDS[screen.lang].undo}</button>`;
  return toast(t.markedRead(Number(count)), form(screen, "/notifications/unread", { at }, undo));
}

/** Starts or stops watching a page or a project, of those that they see. */
feedScreens.post("/watch", passkeyed, fromForm, async (c) => {
  const { work, viewer, config } = c.var;
  const fields = await formFields(c);
  const on = fields.one("on") !== "0";
  const page = fields.one("page");
  if (page) {
    await pageToSee(work, page);
    await setWatch(work.db, viewer.userId, pageTarget(page), on);
    return c.redirect(backTo(fields, page, "about"), 303);
  }
  const asked = fields.one("project") ?? "";
  const project = (await all(work.db, railQuery(work))).find(({ name }) => isSameName(name, asked));
  if (!project) return c.notFound();
  await setWatch(work.db, viewer.userId, projectTarget(project.name), on);
  const url = new URL(`/activity?project=${encodeURIComponent(project.name)}`, config.origin);
  return c.redirect(addressAfter({ url, viewer }, on ? "watched" : "unwatched", project.name), 303);
});
