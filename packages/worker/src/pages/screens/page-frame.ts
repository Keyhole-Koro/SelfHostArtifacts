/** What stands around everything that is about one page: the page itself, what changed in it, and where somebody writes in it. */
import type { Context } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { NOTHING, type Queries, type SomeAnswers } from "../../core/sql.ts";
import type { Around } from "../../fronts/around.ts";
import { inSight } from "../../fronts/blocks/tree.ts";
import { type Inside, type InsideDrawn, inside } from "../../fronts/inside.ts";
import { marksPage } from "../../fronts/regions.ts";
import { siteScreen } from "../../site/screen.ts";
import { type Frame, homePlace, leftPlace, pagesAddress, type RailProject } from "../../ui/frame.ts";
import { html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import type { Lang } from "../../ui/lang.ts";
import { more, row } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { PAGE_WORDS } from "../page-words.ts";
import type { PageRecord } from "../store.ts";
import { childrenOf, type TreeRow, treeQuery } from "../tree.ts";

export interface AboutPage<Rows extends unknown[]> extends Pick<Inside<Rows>, "title" | "place" | "scripts"> {
  page: Pick<PageRecord, "id" | "project">;
  /** What it asks the database, in one round trip with what stands around it. */
  queries: Queries<Rows>;
  /** Draws it from the answers. The trail begins below the list of the pages. */
  draw(
    answers: SomeAnswers<Rows>,
    around: { screen: Screen; projects: RailProject[] },
  ): Omit<InsideDrawn, "left" | "right" | "pulse">;
  /** By what it notices that something is new, if that is more than what its project, or the site, has for that (`now`). */
  pulse?(now: string): Frame["pulse"];
}

/** A screen in the frame of the page's project (`it`), or in that of the site if the page is in none. */
export async function pageFrame<Rows extends unknown[] | []>(
  c: Context<AppEnv>,
  it: Around | undefined,
  { page, queries, draw, pulse, ...thing }: AboutPage<Rows>,
): Promise<Response> {
  const pagesAround = treeQuery(c.var.work.actor, page.project);
  if (it) {
    const { lang } = it.screen;
    // Where the left pane does not have the pages, those around this one stand there first, and it is marked there.
    const isAtLeft = !!it.front && marksPage(it.front.shape);
    const screen = await inside<[TreeRow, ...Rows]>(it, {
      ...thing,
      at: "pages",
      page: isAtLeft ? page.id : undefined,
      queries: [isAtLeft ? NOTHING : pagesAround, ...queries],
      draw([tree = [], ...answers]) {
        const { trail = [], ...drawn } = draw(answers, { screen: it.screen, projects: it.projects });
        return {
          ...drawn,
          trail: [{ label: KIND_WORDS[lang].pages, href: pagesAddress(it.project.name) }, ...trail],
          left: !isAtLeft && branch(page, tree, lang),
          pulse: pulse?.(it.pulse),
        };
      },
    });
    return c.html(screen);
  }
  return siteScreen<[TreeRow, ...Rows]>(c, [pagesAround, ...queries], ([tree, ...answers], screen, projects) => {
    const { bar, acts = [], writing, ...drawn } = draw(answers, { screen, projects });
    const left = branch(page, tree, screen.lang);
    return {
      ...thing,
      ...drawn,
      heading: PAGE_WORDS[screen.lang].noProject,
      headingTo: pagesAddress(null),
      left,
      mode: bar,
      dock: bar ? null : [homePlace(screen), ...(left ? [leftPlace(screen)] : []), ...acts],
      writing,
      pulse,
    };
  });
}

/** The pages of a project along the way down to this one, with its neighbours and what is below it. */
function branch({ id: here, project }: AboutPage<[]>["page"], tree: TreeRow[], lang: Lang): Piece {
  const [children, byId] = [childrenOf(tree), new Map(tree.map((one) => [one.id, one]))];
  const onTheWay = new Set<string>();
  for (let one = byId.get(here); one && !onTheWay.has(one.id); one = byId.get(one.parent ?? "")) onTheWay.add(one.id);
  const below = (parent: string | null, depth: number): (TreeRow & { depth: number })[] =>
    (children.get(parent) ?? []).flatMap((one) => [
      { ...one, depth },
      ...(onTheWay.has(one.id) ? below(one.id, depth + 1) : []),
    ]);
  const all = below(null, 0);
  const some = inSight(
    all,
    all.findIndex(({ id }) => id === here),
  );
  const sign = html`<span class="ic">${icon("page", 18)}</span>`;
  const t = KIND_WORDS[lang];
  return (
    all.length > 1 &&
    html`<nav class="branch" data-block="branch" aria-label="${t.pages}"><div class="rows">${some.map(
      ({ id, title, depth }) => row({ href: `/a/${id}`, title, sign, depth, current: id === here }),
    )}</div>${some.length < all.length && more(pagesAddress(project), t.nPages(tree.length))}</nav>`
  );
}
