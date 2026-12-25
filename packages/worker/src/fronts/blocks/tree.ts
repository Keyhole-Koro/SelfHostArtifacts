import { visibleTo } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import type { Reader } from "../../core/work.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { row } from "../../ui/parts.ts";
import type { Look } from "../kinds.ts";
import type { Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";

// The pages of a project in the order in which they are read: as a tree at the side, and as the way to the next one.

export interface LeafRow {
  id: string;
  title: string;
  parent: string | null;
  /** Whoever looks has opened it. */
  seen: number;
}

/** What a query needs for rows like these. */
export const LEAVES = {
  columns: sql`a.id, a.title, a.parent, v.at is not null as seen`,
  from: ({ actor }: Reader): Sql =>
    sql`artifacts a left join visits v on v.artifact_id = a.id and v.user_id = ${actor.type === "user" ? actor.id : null}`,
};

export const leavesQuery = ({ reader, project }: Look): Sql => sql`select ${LEAVES.columns} from ${LEAVES.from(reader)}
  where a.project = ${project} and a.deleted_at is null and ${visibleTo(reader.actor)} order by a.position, a.title`;

/** How deep a page stands. */
export interface Placed {
  depth: number;
}

/** All pages from first to last. One page above all others, as a cover is, does not push them in. */
export function inOrder<Leaf extends LeafRow>(rows: Leaf[]): (Leaf & Placed)[] {
  const there = new Set(rows.map(({ id }) => id));
  const below = Map.groupBy(rows, ({ parent }) => (parent !== null && there.has(parent) ? parent : null));
  const top = below.get(null) ?? [];
  const pushedIn = top.length === 1 ? 1 : 0;
  const leaves: (Leaf & Placed)[] = [];
  const add = (leaf: Leaf, depth: number) => {
    leaves.push({ ...leaf, depth: Math.max(0, depth - pushedIn) });
    for (const child of below.get(leaf.id) ?? []) add(child, depth + 1);
  };
  for (const leaf of top) add(leaf, 0);
  return leaves;
}

export function drawTree(rows: LeafRow[], { screen, page }: Scene): Html {
  if (!rows.length) return html`<p class="empty">${FRONT_WORDS[screen.lang].nothing.pages}</p>`;
  return html`<div class="rows route">${inOrder(rows).map(({ id, title, seen, depth }, i) =>
    row({ href: `/a/${id}`, title, sign: wayOf(!!seen, i, rows.length), depth, current: id === page }),
  )}</div>`;
}

/** The stop of a page on a line through all pages, which has the project's colour as far as one has read. */
export function wayOf(seen: boolean, at: number, all: number): Html {
  const classes = ["way", seen && "done", at === 0 && "first", at === all - 1 && "last"];
  return html`<span class="${classes.filter(Boolean).join(" ")}"></span>`;
}

/** The page before the one that is shown, and the one after it. */
export function drawSteps(rows: LeafRow[], { screen, page }: Scene): Piece {
  const t = FRONT_WORDS[screen.lang];
  const leaves = inOrder(rows);
  const at = leaves.findIndex(({ id }) => id === page);
  if (at < 0 || leaves.length < 2) return null;
  const [before, after] = [leaves[at - 1], leaves[at + 1]];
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
