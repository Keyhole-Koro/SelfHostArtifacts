import { type Context, Hono } from "hono";
import { visibleTo } from "../../access/access.ts";
import { signedIn, stillSignedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { all, allOf, sql } from "../../core/sql.ts";
import type { Work } from "../../core/work.ts";
import { around } from "../../fronts/around.ts";
import { pulseAnswer, pulseOf, pulseQuery, sitePulseQuery } from "../../fronts/pulse.ts";
import { type NamedIssue, type NamedPage, titleQueries, titlesFrom } from "../../issues/titles.ts";
import { mintContentToken } from "../../render/content.ts";
import { frameSrc } from "../../render/doc.ts";
import { renderMarkdown } from "../../render/markdown.ts";
import { type Piece, raw } from "../../ui/html.ts";
import { type OpenThread, sameWords } from "../comments.ts";
import { markSeen } from "../notifications.ts";
import { editingQuery } from "../presence.ts";
import { lookAt, type PageLook, pageDetails, pageTalk } from "../reading.ts";
import { type VersionAuthor, versionAuthorsQuery } from "../store.ts";
import { visited } from "../visits.ts";
import { drawAbout } from "./page-about.ts";
import { pageFrame } from "./page-frame.ts";
import { PAGE_SCRIPT } from "./page-scripts.ts";
import { type BesideIt, besideIn, type PageShown } from "./page-shown.ts";
import { drawCard, drawTalk } from "./page-talk.ts";
import { trashedHere, trashedScreen } from "./page-trashed.ts";
import { drawVersions, MANY_VERSIONS } from "./page-versions.ts";
import { pageView } from "./page-view.ts";

/**
 * A page: its files run in a frame of their own, which fills the centre, and all that is known of it, what is said about
 * it and its versions stand in a panel beside it. Around it is the front of its project, as around everything in there.
 */
export const pageScreen = new Hono<AppEnv>();

pageScreen.get("/a/:id", signedIn, (c) => pageOrTrashed(c));
pageScreen.get("/a/:id/v/:version{[0-9]+}", signedIn, (c) => pageOrTrashed(c, Number(c.req.param("version"))));

/** Where the page is not, whoever can bring it back from the trash reads that it is there. */
async function pageOrTrashed(c: Context<AppEnv>, asked?: number): Promise<Response> {
  try {
    return await pageAt(c, asked);
  } catch (error) {
    const trashed = error instanceof Refusal && error.status === 404 && (await trashedHere(c));
    if (!trashed) throw error;
    return trashedScreen(c, trashed);
  }
}

async function pageAt(c: Context<AppEnv>, asked?: number): Promise<Response> {
  const { work, viewer } = c.var;
  const id = c.req.param("id")!;
  const url = new URL(c.req.url);
  const named = url.searchParams.get("thread") ?? undefined;
  const asksFor = besideIn(url);
  const [look, marked] = await Promise.all([
    lookAt(work, id, { version: asked, full: viewer.sessionKind === "full" }),
    // To read a page answers what one was told about its changes, and to open its comments what one was told of these.
    markSeen(work, id, { comments: asksFor.tab === "comments", thread: named }),
  ]);
  // A thread has its card at the passage that it is about. One that has none is among all comments, beside the page.
  const thread = look.open.find((one) => one.id === named && one.quote);
  const beside: BesideIt = named && !thread ? { tab: "comments" } : asksFor;
  c.set("viewer", { ...viewer, unread: Math.max(0, viewer.unread - marked) });
  if (asked === undefined) work.later("visit", () => visited(work.db, viewer.userId, id, new Date().toISOString()));

  const { page, version } = look;
  const { project } = page;
  const [it, inPanel, { token }] = await Promise.all([
    project === null ? undefined : around(c, project),
    besides(work, look, url, beside, thread),
    // The frame keeps this address while the screen is open: the script renews its lease.
    mintContentToken(work.env.CONTENT_TOKEN_SECRET, {
      page: id,
      version: version.version,
      user: viewer.userId,
      leased: true,
    }),
  ]);
  if (it instanceof Response) return it;
  return pageFrame(c, it, {
    page,
    title: page.title,
    scripts: [PAGE_SCRIPT],
    queries: titleQueries(work, inPanel.texts, work.config.origins),
    draw([issues, pages], { screen, projects }) {
      const shown = { ...look, screen, projects, beside };
      const { panel, card } = inPanel.draw(shown, issues, pages);
      return pageView(shown, frameSrc(token, version.entry), panel, card);
    },
    pulse: (now) => ({
      now: pagePulse(now, look.editing),
      at: `/a/${id}/pulse${project === null ? "" : `?project=${encodeURIComponent(project)}`}`,
    }),
  });
}

interface Besides {
  /** The texts that can name issues and pages. */
  texts: string[];
  draw(shown: PageShown, issues?: NamedIssue[], pages?: NamedPage[]): { panel: Piece; card?: Piece };
}

/** The versions before one, as many as the panel shows at once, and one more if there are more. */
function someVersions({ db }: Work, { page }: PageLook, url: URL): Promise<VersionAuthor[]> {
  const before = Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
  return all(
    db,
    sql<VersionAuthor>`${versionAuthorsQuery(page.id, sql`v.version < ${before}`)} limit ${MANY_VERSIONS + 1}`,
  );
}

/** What the open part of the panel shows, and the card of a `thread` at its passage, whatever that part is. */
async function besides(
  work: Work,
  look: PageLook,
  url: URL,
  { tab }: BesideIt,
  thread: OpenThread | undefined,
): Promise<Besides> {
  const [details, versions, threads] = await Promise.all([
    tab === "about" ? pageDetails(work, look) : undefined,
    tab === "versions" ? someVersions(work, look, url) : undefined,
    tab === "comments" || thread ? pageTalk(work, look) : [],
  ]);
  // All that are about the same words are in one card.
  const atPassage = threads.filter(
    ({ first }) => first.resolved_at === null && sameWords(first.quote, thread?.quote ?? null),
  );
  const said = [...(tab === "comments" ? threads : []), ...atPassage];
  return {
    texts: said.flatMap(({ first, replies }) => [first, ...replies]).map(({ body }) => body),
    draw(shown, issues, pages) {
      const people = look.people.map(({ name }) => name);
      const options = { origins: work.config.origins, ...titlesFrom(issues, pages), people };
      const talk = { ...shown, actor: work.actor, render: (text: string) => raw(renderMarkdown(text, options)) };
      return {
        panel: details
          ? drawAbout({ ...shown, details })
          : versions
            ? drawVersions(shown, versions)
            : tab === "comments" && drawTalk(talk, threads),
        card: thread && atPassage.length > 0 && drawCard(talk, thread.id, atPassage),
      };
    },
  };
}

// --- What tells a screen that stays open that something is new ---

/** That of its project, or of the site, and who is editing the page. */
const pagePulse = (around: string, editing: readonly string[]): string => [around, ...editing].join(" ");

pageScreen.get("/a/:id/pulse", stillSignedIn, async (c) => {
  const { work, viewer } = c.var;
  const id = c.req.param("id");
  const project = c.req.query("project");
  const [[page], [pulse], editing] = await allOf(work.db, [
    sql<{ id: string }>`select a.id from artifacts a
      where a.id = ${id} and a.deleted_at is null and ${visibleTo(work.actor)}`,
    project === undefined ? sitePulseQuery(work) : pulseQuery(work, project),
    editingQuery(id, viewer.userId),
  ]);
  if (!page || !pulse) return c.notFound();
  return c.json(
    pulseAnswer(
      pulse,
      pagePulse(
        pulseOf(pulse),
        editing.map(({ name }) => name),
      ),
    ),
  );
});
