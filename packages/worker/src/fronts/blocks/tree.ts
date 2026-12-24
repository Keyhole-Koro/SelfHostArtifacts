import { visibleTo } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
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

export function leavesQuery({ reader, project }: Look): Sql {
  const me = reader.actor.type === "user" ? reader.actor.id : null;
  return sql`select a.id, a.title, a.parent, v.at is not null as seen from artifacts a
    left join visits v on v.artifact_id = a.id and v.user_id = ${me}
    where a.project = ${project} and a.deleted_at is null and ${visibleTo(reader.actor)} order by a.position, a.title`;
}

/** A page, and how deep it stands. */
interface Leaf extends LeafRow {
  depth: number;
}

/** All pages from first to last. One page above all others, as a cover is, does not push them in. */
export function inOrder(rows: LeafRow[]): Leaf[] {
  const there = new Set(rows.map(({ id }) => id));
  const below = Map.groupBy(rows, ({ parent }) => (parent !== null && there.has(parent) ? parent : null));
  const top = below.get(null) ?? [];
  const pushedIn = top.length === 1 ? 1 : 0;
  const leaves: Leaf[] = [];
  const add = (row: LeafRow, depth: number) => {
    leaves.push({ ...row, depth: Math.max(0, depth - pushedIn) });
    for (const child of below.get(row.id) ?? []) add(child, depth + 1);
  };
  for (const row of top) add(row, 0);
  return leaves;
}

/** A line through all pages, in the project's colour as far as one has read. */
export function drawTree(rows: LeafRow[], { screen, page }: Scene): Html {
  if (!rows.length) return html`<p class="empty">${FRONT_WORDS[screen.lang].nothing.pages}</p>`;
  const leaves = inOrder(rows);
  return html`<div class="rows route">${leaves.map(({ id, title, seen, depth }, i) => {
    const way = ["way", seen && "done", i === 0 && "first", i === leaves.length - 1 && "last"];
    return html`<a class="row" href="/a/${id}"${attributes({ "aria-current": id === page && "true", style: depth > 0 && `--d:${Math.min(depth, 5)}` })}><span class="${way.filter(Boolean).join(" ")}"></span><span class="t w">${title}</span></a>`;
  })}</div>`;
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
