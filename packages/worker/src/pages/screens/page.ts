import { type Context, Hono } from "hono";
import { visibleTo } from "../../access/access.ts";
import { signedIn, stillSignedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { all, allOf, sql } from "../../core/sql.ts";
import type { Work } from "../../core/work.ts";
import { type Around, around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { type PulseRow, pulseOf, pulseQuery, sitePulseQuery } from "../../fronts/pulse.ts";
import { hasTree } from "../../fronts/regions.ts";
import { type NamedIssue, type NamedPage, titleQueries, titlesFrom } from "../../issues/titles.ts";
import { mintContentToken } from "../../render/content.ts";
import { frameSrc } from "../../render/doc.ts";
import { renderMarkdown } from "../../render/markdown.ts";
import { siteScreen } from "../../site/screen.ts";
import { homePlace, leftPlace, pagesAddress } from "../../ui/frame.ts";
import { type Piece, raw } from "../../ui/html.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { markSeen } from "../notifications.ts";
import { PAGE_WORDS } from "../page-words.ts";
import { editingQuery } from "../presence.ts";
import { lookAt, type PageLook, pageDetails, pageTalk } from "../reading.ts";
import { type VersionAuthor, versionAuthorsQuery } from "../store.ts";
import { type TreeRow, treeQuery } from "../tree.ts";
import { visited } from "../visits.ts";
import { drawAbout } from "./page-about.ts";
import { PAGE_SCRIPT } from "./page-scripts.ts";
import { besideIn, type PageShown } from "./page-shown.ts";
import { drawTalk } from "./page-talk.ts";
import { drawVersions, MANY_VERSIONS } from "./page-versions.ts";
import { branch, pageView } from "./page-view.ts";

/**
 * A page: its files run in a frame of their own, which fills the centre, and all that is known of it, what is said about
 * it and its versions stand in a panel beside it. Around it is the front of its project, as around everything in there.
 */
export const pageScreen = new Hono<AppEnv>();

pageScreen.get("/a/:id", signedIn, (c) => pageAt(c));
pageScreen.get("/a/:id/v/:version{[0-9]+}", signedIn, (c) => pageAt(c, Number(c.req.param("version"))));

async function pageAt(c: Context<AppEnv>, asked?: number): Promise<Response> {
  const { work, viewer } = c.var;
  const id = c.req.param("id")!;
  const beside = besideIn(new URL(c.req.url));
  const [look, marked] = await Promise.all([
    lookAt(work, id, { version: asked, full: viewer.sessionKind === "full" }),
    // To read a page answers what one was told about its changes, and to open its comments what one was told of these.
    markSeen(work, id, { comments: beside.tab === "comments" }),
  ]);
  c.set("viewer", { ...viewer, unread: Math.max(0, viewer.unread - marked) });
  if (asked === undefined) work.later("visit", () => visited(work.db, viewer.userId, id, new Date().toISOString()));

  const { page, version } = look;
  const { project } = page;
  const [it, inPanel, { token }] = await Promise.all([
    project === null ? undefined : around(c, project),
    besides(work, look, new URL(c.req.url)),
    // The frame keeps this address while the screen is open: the script renews its lease.
    mintContentToken(work.env.CONTENT_TOKEN_SECRET, id, version.version, undefined, viewer.userId, true),
  ]);
  if (it instanceof Response) return it;
  const names = titleQueries(work, inPanel.texts, work.config.origin);
  const draw: View = ({ screen, projects }, issues, pages) => {
    const shown = { ...look, screen, projects, beside };
    return pageView(shown, frameSrc(token, version.entry), inPanel.draw(shown, issues, pages));
  };
  const at = `/a/${id}/pulse`;
  if (it) return c.html(await inProject(it, look, names, draw, at));

  return siteScreen<[NamedIssue, NamedPage, TreeRow]>(
    c,
    [...names, treeQuery(work.actor, null)],
    ([issues, pages, tree], screen, projects) => {
      const { bar, acts, ...view } = draw({ screen, projects }, issues, pages);
      const left = branch(look, tree, screen.lang);
      return {
        ...view,
        title: page.title,
        heading: PAGE_WORDS[screen.lang].noProject,
        headingTo: pagesAddress(null),
        left,
        mode: bar,
        dock: bar ? null : [homePlace(screen), ...(left ? [leftPlace(screen)] : []), ...acts],
        scripts: [PAGE_SCRIPT],
        pulse: (now) => ({ now: pagePulse(now, look.editing), at }),
      };
    },
  );
}

type View = (
  around: Pick<PageShown, "screen" | "projects">,
  issues?: NamedIssue[],
  pages?: NamedPage[],
) => ReturnType<typeof pageView>;

function inProject(it: Around, look: PageLook, names: ReturnType<typeof titleQueries>, draw: View, at: string) {
  const { screen, front, project } = it;
  const { page } = look;
  // Where the left pane holds no tree of the pages, those around this one stand there first, and it is marked there.
  const isInTree = front && hasTree(front.shape, it.there);
  return inside(it, {
    at: "pages",
    page: isInTree ? page.id : undefined,
    title: page.title,
    queries: isInTree ? names : [...names, treeQuery(it.look.reader.actor, project.name)],
    scripts: [PAGE_SCRIPT],
    draw(answers) {
      const [issues, pages, around] = answers as [NamedIssue[]?, NamedPage[]?, TreeRow[]?];
      const { trail, ...view } = draw(it, issues, pages);
      const list = { label: KIND_WORDS[screen.lang].pages, href: pagesAddress(project.name) };
      return {
        ...view,
        trail: [list, ...trail],
        left: around && branch(look, around, screen.lang),
        pulse: { now: pagePulse(it.pulse, look.editing), at: `${at}?project=${encodeURIComponent(project.name)}` },
      };
    },
  });
}

interface Besides {
  /** The texts that can name issues and pages. */
  texts: string[];
  draw(shown: PageShown, issues?: NamedIssue[], pages?: NamedPage[]): Piece;
}

/** What the open part of the panel shows. */
async function besides(work: Work, look: PageLook, url: URL): Promise<Besides> {
  switch (besideIn(url).tab) {
    case "about": {
      const details = await pageDetails(work, look);
      return { texts: [], draw: (shown) => drawAbout({ ...shown, details }) };
    }
    case "versions": {
      const before = Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
      const some = sql`${versionAuthorsQuery(look.page.id, sql`v.version < ${before}`)} limit ${MANY_VERSIONS + 1}`;
      const versions = await all<VersionAuthor>(work.db, some);
      return { texts: [], draw: (shown) => drawVersions(shown, versions) };
    }
    case "comments": {
      const talk = await pageTalk(work, look);
      const texts = talk.threads.flatMap(({ first, replies }) => [first, ...replies]).map(({ body }) => body);
      return {
        texts,
        draw(shown, issues, pages) {
          const people = talk.people.map(({ name }) => name);
          const options = { origin: work.config.origin, ...titlesFrom(issues, pages), people };
          return drawTalk({ ...shown, talk, actor: work.actor, render: (text) => raw(renderMarkdown(text, options)) });
        },
      };
    }
    default:
      return { texts: [], draw: () => null };
  }
}

// --- What tells a screen that stays open that something is new ---

/** That of its project, or of the site, and who is editing the page. */
const pagePulse = (around: string, editing: readonly string[]): string => [around, ...editing].join(" ");

pageScreen.get("/a/:id/pulse", stillSignedIn, async (c) => {
  const { work, viewer } = c.var;
  const id = c.req.param("id");
  const project = c.req.query("project");
  const [[page], [pulse], editing] = await allOf<[{ id: string }, PulseRow, { name: string }]>(work.db, [
    sql`select a.id from artifacts a where a.id = ${id} and a.deleted_at is null and ${visibleTo(work.actor)}`,
    project === undefined ? sitePulseQuery(work) : pulseQuery(work, project),
    editingQuery(id, viewer.userId),
  ]);
  if (!page || !pulse) return c.notFound();
  return c.json({
    pulse: pagePulse(
      pulseOf(pulse),
      editing.map(({ name }) => name),
    ),
  });
});
