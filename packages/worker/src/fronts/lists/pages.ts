import { type Sql, sql } from "../../core/sql.ts";
import { html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { row, time } from "../../ui/parts.ts";
import { addressWith } from "../../ui/screen.ts";
import type { Around } from "../around.ts";
import { type PickBlock, type PickRow, pickQuery } from "../blocks/pick.ts";
import { inOrder, LEAVES, type LeafRow, type Placed, wayOf } from "../blocks/tree.ts";
import { column, columns, KINDS, type Look, rowsOf } from "../kinds.ts";
import type { Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";
import { foundIn } from "./counts.ts";
import type { FullList } from "./index.ts";
import { drawHead, drawMenu, drawNothing, drawParts, drawSwitch, drawTakeOffs } from "./parts.ts";
import { LIST_WORDS } from "./words.ts";

const ROWS = 100;
/** Their order is only known when all of them are read. */
const MOST = 1000;

interface PageRow extends LeafRow {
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
  const { look, spot, front, counted } = it;
  const order = spot.order ?? (front?.standard === "read" ? "read" : "new");
  const skip = (spot.part - 1) * ROWS;
  const isNarrowed = !!look.text || !!look.picked.pages;
  const total = counted[0]!.n;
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
    const shown = order === "read" ? inOrder(rows).slice(skip, skip + ROWS) : rows.map((one) => ({ ...one, depth: 0 }));
    // What is left of a tree when only some of its pages are shown is a list.
    const isTree = order === "read" && !isNarrowed;
    return html`${drawHead(it, "pages", [menu, total > 1 && drawSwitch(t.order, choices)])}${
      picked.length ? html`<div class="chips">${picked}</div>` : null
    }<section class="block is-list" data-block="all">${
      shown.length
        ? html`<div class="rows${isTree ? " route" : ""}">${shown.map((page, i) => drawPage(page, isTree && { at: skip + i, all: total }, scene))}</div>`
        : drawNothing(it, "pages", isNarrowed)
    }${drawParts(it, ROWS, shown.length, total)}</section>`;
  }
}

/** All of them in reading order, as the tree is not to be cut where a part ends; or a part of them, the latest first. */
function pagesQuery(look: Look, order: "read" | "new", skip: number): Sql {
  const { value, usual } = KINDS.pages;
  const shown = ["updated", "label", "comments"].map((name) => column(value(look.reader)[name]!, name));
  const portion =
    order === "read" ? sql`a.position, a.title limit ${MOST}` : sql`${usual} limit ${ROWS} offset ${skip}`;
  return sql`select ${LEAVES.columns}, ${columns(shown)}, a.restriction is not null as for_some,
      a.share_nonce is not null and a.share_expires_at > ${new Date().toISOString()} as is_public
    from ${LEAVES.from(look.reader)} where ${rowsOf("pages", look)} order by ${portion}`;
}

function drawPage(page: PageRow & Placed, way: false | { at: number; all: number }, { screen }: Scene): Piece {
  const t = LIST_WORDS[screen.lang];
  return row({
    href: `/a/${page.id}`,
    title: page.title,
    sign: way ? wayOf(!!page.seen, way.at, way.all) : html`<span class="ic">${icon("page", 18)}</span>`,
    depth: way ? page.depth : 0,
    under: [
      (JSON.parse(page.label) as string[]).join(", "),
      page.comments > 0 && FRONT_WORDS[screen.lang].comments(page.comments),
      !!page.is_public && t.isPublic,
      !!page.for_some && t.forSome,
    ],
    end: time(page.updated, screen.clock),
  });
}
