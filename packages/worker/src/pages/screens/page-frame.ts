/** What stands around everything that is about one page: the page itself, what changed in it, and where somebody writes in it. */
import type { Context } from "hono";
import type { AppEnv } from "../../core/app.ts";
import type { Sql } from "../../core/sql.ts";
import type { Around } from "../../fronts/around.ts";
import type { AnyRows } from "../../fronts/blocks/index.ts";
import { MOST_LEAVES } from "../../fronts/blocks/tree.ts";
import { type Inside, type InsideDrawn, inside } from "../../fronts/inside.ts";
import { hasTree } from "../../fronts/regions.ts";
import { siteScreen } from "../../site/screen.ts";
import { type Frame, homePlace, leftPlace, pagesAddress, type RailProject } from "../../ui/frame.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import type { Lang } from "../../ui/lang.ts";
import { more, row } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { PAGE_WORDS } from "../page-words.ts";
import type { ArtifactRow } from "../store.ts";
import { childrenOf, type TreeRow, treeQuery } from "../tree.ts";

export interface AboutPage extends Pick<Inside, "title" | "place" | "scripts"> {
  page: Pick<ArtifactRow, "id" | "project">;
  /** What it asks the database, in one round trip with what stands around it. */
  queries?: readonly Sql[];
  /** Draws it from the answers. The trail begins below the list of the pages. */
  draw(
    answers: readonly (AnyRows | undefined)[],
    around: { screen: Screen; projects: RailProject[] },
  ): Omit<InsideDrawn, "left" | "right" | "pulse">;
  /** By what it notices that something is new, if that is more than what its project, or the site, has for that (`now`). */
  pulse?(now: string): Frame["pulse"];
}

/** A screen in the frame of the page's project (`it`), or in that of the site if the page is in none. */
export async function pageFrame(
  c: Context<AppEnv>,
  it: Around | undefined,
  { page, queries = [], draw, pulse, ...thing }: AboutPage,
): Promise<Response> {
  const pagesAround = treeQuery(c.var.work.actor, page.project);
  if (it) {
    const { lang } = it.screen;
    // Where the left pane holds no tree of the pages, those around this one stand there first, and it is marked there.
    const isInTree = it.front && hasTree(it.front.shape, it.there);
    const screen = await inside(it, {
      ...thing,
      at: "pages",
      page: isInTree ? page.id : undefined,
      queries: isInTree ? queries : [...queries, pagesAround],
      draw(answers) {
        const { trail = [], ...drawn } = draw(answers, { screen: it.screen, projects: it.projects });
        return {
          ...drawn,
          trail: [{ label: KIND_WORDS[lang].pages, href: pagesAddress(it.project.name) }, ...trail],
          left: !isInTree && branch(page, (answers.at(-1) ?? []) as TreeRow[], lang),
          pulse: pulse?.(it.pulse),
        };
      },
    });
    return c.html(screen);
  }
  return siteScreen<object[]>(c, [...queries, pagesAround], (answers, screen, projects) => {
    const { bar, acts = [], writing, ...drawn } = draw(answers, { screen, projects });
    const left = branch(page, answers.at(-1) as TreeRow[], screen.lang);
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
function branch({ id: here, project }: AboutPage["page"], tree: TreeRow[], lang: Lang): Piece {
  const [children, byId] = [childrenOf(tree), new Map(tree.map((one) => [one.id, one]))];
  const onTheWay = new Set<string>();
  for (let one = byId.get(here); one && !onTheWay.has(one.id); one = byId.get(one.parent ?? "")) onTheWay.add(one.id);
  const rows = (parent: string | null, depth: number): Html[] =>
    (children.get(parent) ?? []).flatMap(({ id, title }) => [
      row({
        href: `/a/${id}`,
        title,
        sign: html`<span class="ic">${icon("page", 18)}</span>`,
        depth,
        current: id === here,
      }),
      ...(onTheWay.has(id) ? rows(id, depth + 1) : []),
    ]);
  const all = rows(null, 0);
  const t = KIND_WORDS[lang];
  return (
    all.length > 1 &&
    html`<nav class="branch" data-block="branch" aria-label="${t.pages}"><div class="rows">${all.slice(0, MOST_LEAVES)}</div>${
      all.length > MOST_LEAVES && more(pagesAddress(project), t.nPages(tree.length))
    }</nav>`
  );
}
