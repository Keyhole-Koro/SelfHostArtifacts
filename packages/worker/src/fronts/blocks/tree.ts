import type { Where } from "@artifact/shared";
import { visibleTo } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { HOME_LABEL } from "../../pages/lists.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { more, row } from "../../ui/parts.ts";
import { fitting, type Look } from "../kinds.ts";
import { placeAddress, type Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";

// The pages of a project in the order in which they are read: as a tree at the side, as the way to the next one, and to
// go on where somebody stopped.

export interface LeafRow {
  id: string;
  title: string;
  parent: string | null;
  /** How many of the shown pages it stands below. */
  depth: number;
  /** When whoever looks opened it last; null: never, or months ago. */
  read_at: string | null;
  /** The page on which the project begins. */
  is_home: number;
}

/**
 * The pages that fit, from first to last: each one before those below it, and those by their position. SQLite takes the
 * rows of a recursive query out in the order of its `order by`, and stops at the `limit` of a `part`, so nobody has to
 * read all of them to know which come first. The "+" keeps it to the index on parent: with the one on project it reads
 * the whole project again for every page.
 */
export function routeQuery(look: Look, where?: Where, part: Sql = sql``): Sql {
  const { project, reader } = look;
  const me = reader.actor.type === "user" ? reader.actor.id : null;
  const fits = fitting("pages", look, where);
  const place = sql`printf('%08d', a.position) || lower(a.title) || char(1) || a.id || char(1)`;
  return sql`with recursive route (id, title, parent, depth, fits, way) as (
      select a.id, a.title, a.parent, 0, ${fits}, ${place} as way from artifacts a
        where a.project = ${project} and a.deleted_at is null and a.parent is null and ${visibleTo(reader.actor)}
      union all
      select a.id, a.title, a.parent, depth + fits, ${fits}, way || ${place} from route join artifacts a on a.parent = route.id
        where +a.project = ${project} and +a.deleted_at is null and ${visibleTo(reader.actor)}
      order by way)
    select route.id, title, parent, depth, v.at as read_at,
      parent is null and route.id in (select artifact_id from labels where label = ${HOME_LABEL}) as is_home
    from route left join visits v on v.artifact_id = route.id and v.user_id = ${me} where fits ${part}`;
}

/** How many of these pages they have read. */
export const readOf = (leaves: readonly Partial<LeafRow>[]): number => leaves.filter(({ read_at }) => read_at).length;

/** The same rows serve the tree, the steps from one page to the next, and the page on which somebody goes on. */
export const allPages = (look: Look): Sql => routeQuery({ ...look, picked: {} });

// --- Drawing ---

/** To draw many more takes longer than the free plan gives to a request. */
export const MOST_LEAVES = 200;
/** With more, the tree begins so many before the page that is shown, so that this is in sight. */
const BEFORE = 4;

export function drawTree(where: Where | undefined, leaves: LeafRow[], scene: Scene): Html {
  const t = FRONT_WORDS[scene.screen.lang];
  if (!leaves.length) return html`<p class="empty">${t.nothing.pages}</p>`;
  const some = nearby(scene.page, leaves);
  const depth = depthIn(some);
  const all = some.length < leaves.length ? more(allAddress(where, scene), t.allOf(leaves.length)) : null;
  // Where it does not begin with the first page, it says so at once.
  return html`${some[0] === leaves[0] ? null : all}<div class="rows route">${some.map((leaf) =>
    row({
      href: `/a/${leaf.id}`,
      title: leaf.title,
      sign: wayOf(leaf, leaves.indexOf(leaf), leaves.length),
      depth: depth(leaf),
      current: leaf.id === scene.page,
    }),
  )}</div>${all}`;
}

const allAddress = (where: Where | undefined, { look: { project, picked } }: Scene): string =>
  placeAddress({ project, picked: { ...picked, pages: { ...picked.pages, ...where } }, order: "read" }, "pages");

/** Of a large tree the pages at the top, and those along the way down to the one that is shown, with what is below it. */
function nearby(page: string | undefined, leaves: LeafRow[]): LeafRow[] {
  if (leaves.length <= MOST_LEAVES) return leaves;
  const parents = new Map(leaves.map(({ id, parent }) => [id, parent]));
  const open = new Set<string | null>();
  for (let at: string | null | undefined = page; at; at = parents.get(at)) open.add(at);
  const depth = depthIn(leaves);
  const some = leaves.filter((leaf) => depth(leaf) === 0 || open.has(leaf.parent));
  return inSight(
    some,
    some.findIndex(({ id }) => id === page),
  );
}

/** Of more than can be drawn those around the one at `at`. */
export function inSight<One>(all: One[], at: number): One[] {
  const from = all.length > MOST_LEAVES ? Math.max(0, Math.min(at - BEFORE, all.length - MOST_LEAVES)) : 0;
  return all.slice(from, from + MOST_LEAVES);
}

/** How far each of some pages stands in. One above all others, as a cover is, does not push them in. */
export function depthIn(leaves: Pick<LeafRow, "depth">[]): (leaf: Pick<LeafRow, "depth">) => number {
  const least = Math.min(...leaves.slice(1).map(({ depth }) => depth));
  return ({ depth }) => Math.max(0, depth - least);
}

/** The stop of a page on a line through all pages, which has the project's colour as far as one has read. */
export function wayOf({ read_at }: Pick<LeafRow, "read_at">, at: number, all: number): Html {
  const classes = ["way", read_at && "done", at === 0 && "first", at === all - 1 && "last"];
  return html`<span class="${classes.filter(Boolean).join(" ")}"></span>`;
}

/** The page before the one that is shown, and the one after it. If that is only offered, it is itself the next one. */
export function drawSteps(leaves: LeafRow[], { screen, page, isOffered }: Scene): Piece {
  const t = FRONT_WORDS[screen.lang];
  const at = leaves.findIndex(({ id }) => id === page);
  if (at < 0 || leaves.length < 2) return null;
  const [before, after] = [leaves[at - 1], leaves[isOffered ? at : at + 1]];
  return html`${
    before
      ? html`<a class="step" href="/a/${before.id}" rel="prev" aria-label="${t.previous}: ${before.title}">${icon("back", 18)}<span class="big">${before.title}</span></a>`
      : html`<span></span>`
  }${
    after
      ? html`<a class="step" href="/a/${after.id}" rel="next" aria-label="${t.next}: ${after.title}"><span class="big">${after.title}</span>${icon("next", 18)}</a>`
      : null
  }`;
}
