import { type Sql, sql } from "../../core/sql.ts";
import { html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { row, time } from "../../ui/parts.ts";
import { addressWith } from "../../ui/screen.ts";
import type { Around } from "../around.ts";
import { type PickBlock, type PickRow, pickQuery } from "../blocks/pick.ts";
import { depthIn, type LeafRow, routeQuery, wayOf } from "../blocks/tree.ts";
import { column, columns, KINDS, type Look, rowsOf } from "../kinds.ts";
import type { Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";
import { foundIn } from "./counts.ts";
import type { FullList } from "./index.ts";
import { drawHead, drawMenu, drawNothing, drawParts, drawSwitch, drawTakeOffs } from "./parts.ts";
import { LIST_WORDS } from "./words.ts";

const ROWS = 100;

interface PageRow extends Pick<LeafRow, "id" | "title"> {
  updated: string;
  /** JSON. */
  label: string;
  comments: number;
  /** Whoever has the link sees it. */
  is_public: number;
  /** Not everybody who sees the project sees it, too. */
  for_some: number;
}
type Answers = [PageRow[], PickRow[]];

const LABELS: PickBlock = { id: "label", show: "pick", of: "pages", field: "label" };

/**
 * All pages of a project: in the order in which they are read, as a tree, or the latest first. In a project that is there
 * to be read they begin in the first order, elsewhere in the second.
 */
export function pageList(it: Around): FullList {
  const { look, spot, front, there, counted } = it;
  const order = spot.order ?? (front?.standard === "read" ? "read" : "new");
  const skip = (spot.part - 1) * ROWS;
  const total = (counted[0] ?? { n: there.pages }).n;
  const shown: Look = { ...look, found: look.text ? foundIn(counted) : undefined };

  return {
    total,
    size: ROWS,
    queries: [pagesQuery(shown, order, skip), pickQuery(LABELS, shown)],
    draw: (answers, scene) => draw(answers as Answers, scene),
  };

  function draw([rows, labels]: Answers, scene: Scene): Piece {
    const t = LIST_WORDS[scene.screen.lang];
    const to = (one: "read" | "new") => addressWith(scene.screen.url, { order: one, page: null });
    const choices = [
      { name: t.readingOrder, href: to("read"), current: order === "read" },
      { name: t.newest, href: to("new"), current: order === "new" },
    ];
    const menu = drawMenu({ ...scene, region: "right" }, [{ block: LABELS, rows: labels }]);
    const picked = drawTakeOffs(it, "pages", ["label"], scene);
    return html`${drawHead(it, "pages", [menu, total > 1 && drawSwitch(t.order, choices)])}${
      picked.length ? html`<div class="chips">${picked}</div>` : null
    }<section class="block is-list" data-block="all">${
      rows.length ? drawPages(rows, scene) : drawNothing(it, "pages", !!look.picked.pages)
    }${drawParts(it, ROWS, rows.length, total)}</section>`;
  }

  function drawPages(rows: PageRow[], scene: Scene): Piece {
    if (order === "new")
      return html`<div class="rows">${rows.map((page) => drawPage(page, { sign: html`<span class="ic">${icon("page", 18)}</span>` }, scene))}</div>`;
    const leaves = rows as (PageRow & LeafRow)[];
    const depth = depthIn(leaves);
    return html`<div class="rows route">${leaves.map((leaf, i) =>
      drawPage(leaf, { sign: wayOf(leaf, skip + i, total), depth: depth(leaf) }, scene),
    )}</div>`;
  }
}

function pagesQuery(look: Look, order: "read" | "new", skip: number): Sql {
  const { value, usual } = KINDS.pages;
  const values = value(look.reader);
  const shown = columns([
    ...["updated", "label", "comments"].map((name) => column(values[name]!, name)),
    sql`a.restriction is not null as for_some`,
    sql`a.share_nonce is not null and a.share_expires_at > ${new Date().toISOString()} as is_public`,
  ]);
  const part = sql`limit ${ROWS} offset ${skip}`;
  if (order === "new")
    return sql`select a.id, a.title, ${shown} from artifacts a where ${rowsOf("pages", look)} order by ${usual} ${part}`;
  return sql`select one.*, ${shown} from (${routeQuery(look, {}, part)}) one cross join artifacts a on a.id = one.id`;
}

function drawPage(page: PageRow, how: { sign: Piece; depth?: number }, { screen }: Scene): Piece {
  const t = LIST_WORDS[screen.lang];
  return row({
    href: `/a/${page.id}`,
    title: page.title,
    ...how,
    under: [
      (JSON.parse(page.label) as string[]).join(", "),
      page.comments > 0 && FRONT_WORDS[screen.lang].comments(page.comments),
      !!page.is_public && t.isPublic,
      !!page.for_some && t.forSome,
    ],
    end: time(page.updated, screen.clock),
  });
}
