import { projectChangeableBy } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { START_WORDS } from "../../pages/start-words.ts";
import { html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { row, time } from "../../ui/parts.ts";
import { addressWith } from "../../ui/screen.ts";
import { chipOff, type PickBlock, type PickRow, pickQuery } from "../blocks/pick.ts";
import { depthIn, type LeafRow, routeQuery, wayOf } from "../blocks/tree.ts";
import { column, columns, KINDS, rowsOf, type WideLook } from "../kinds.ts";
import { type Scene, signOf } from "../scene.ts";
import type { Order } from "../spot.ts";
import { FRONT_WORDS } from "../words.ts";
import { foundIn } from "./counts.ts";
import type { FullList, ListPlace } from "./index.ts";
import { drawHead, drawMenu, drawNothing, drawPart, drawSwitch, drawTakeOffs } from "./parts.ts";
import { LIST_WORDS } from "./words.ts";

const ROWS = 100;

interface PageRow extends Pick<LeafRow, "id" | "title"> {
  project: string | null;
  updated: string;
  /** JSON. */
  label: string;
  comments: number;
  /** Whoever has the link sees it. */
  is_public: number;
  /** Not everybody who sees the project sees it, too. */
  for_some: number;
}
type Answers = [rows?: PageRow[], labels?: PickRow[], may?: { changeable: number }[]];

const LABELS: PickBlock = { id: "label", show: "pick", of: "pages", field: "label" };

/** All pages of a project: in the order in which they are read, as a tree, or the latest first. Of the whole site: these. */
export function pageList(it: ListPlace): FullList {
  const { look, spot, orders, counted } = it;
  const order = orders.find((one) => one === spot.order) ?? orders[0]!;
  const skip = (spot.part - 1) * ROWS;
  const total = counted[0]?.n ?? look.there?.pages ?? 0;
  const shown: WideLook = { ...look, found: look.text ? foundIn(counted) : undefined };

  return {
    total,
    size: ROWS,
    queries: [
      pagesQuery(shown, order, skip),
      pickQuery(LABELS, shown),
      sql`select ${look.project ? projectChangeableBy(look.reader.actor, sql`${look.project}`) : sql`false`} as changeable`,
    ],
    draw: (answers, scene) => draw(answers as Answers, scene),
  };

  function draw([rows, labels, may]: Answers, scene: Scene): Piece {
    const { lang, viewer } = scene.screen;
    const t = LIST_WORDS[lang];
    const to = (one: Order) => addressWith(scene.screen.url, { order: one, page: null });
    const choices = [
      { name: t.readingOrder, href: to("read"), current: order === "read" },
      { name: t.newest, href: to("new"), current: order === "new" },
    ];
    const menu = drawMenu({ ...scene, region: "right" }, [{ block: LABELS, rows: labels }]);
    const mayAdd = !!may?.[0]?.changeable && viewer.sessionKind === "full";
    const add = html`<a class="btn" href="/new?${String(new URLSearchParams({ project: look.project ?? "" }))}">${icon("plus", 18)}<span>${START_WORDS[lang].newPage}</span></a>`;
    const picked = [
      look.project === null && chipOff(lang, t.noProject, addressWith(scene.screen.url, { project: null, page: null })),
      ...drawTakeOffs(it, "pages", ["label"], scene),
    ].filter(Boolean);
    return html`${drawHead(it, "pages", [
      menu,
      total > 1 && orders.length > 1 && drawSwitch(t.order, choices),
      mayAdd && add,
    ])}${
      picked.length ? html`<div class="chips">${picked}</div>` : null
    }${drawPart(it, { size: ROWS, total }, rows, (some) => drawPages(some, scene))}`;
  }

  function drawPages(rows: PageRow[], scene: Scene): Piece {
    if (!rows.length) return drawNothing(it, "pages");
    if (order === "new")
      return html`<div class="rows">${rows.map((page) =>
        drawPage(
          page,
          { sign: signOf(scene, page.project) ?? html`<span class="ic">${icon("page", 18)}</span>` },
          scene,
        ),
      )}</div>`;
    const leaves = rows as (PageRow & LeafRow)[];
    const depth = depthIn(leaves);
    return html`<div class="rows route">${leaves.map((leaf, i) =>
      drawPage(leaf, { sign: wayOf(leaf, skip + i, total), depth: depth(leaf) }, scene),
    )}</div>`;
  }
}

function pagesQuery(look: WideLook, order: Order, skip: number): Sql {
  const { value, usual } = KINDS.pages;
  const values = value(look.reader);
  const shown = columns([
    ...["project", "updated", "label", "comments"].map((name) => column(values[name]!, name)),
    sql`a.restriction is not null as for_some`,
    sql`a.share_nonce is not null and a.share_expires_at > ${new Date().toISOString()} as is_public`,
  ]);
  const part = sql`limit ${ROWS} offset ${skip}`;
  const { project } = look;
  if (order === "new" || !project)
    return sql`select a.id, a.title, ${shown} from artifacts a where ${rowsOf("pages", look)} order by ${usual} ${part}`;
  return sql`select one.*, ${shown} from (${routeQuery({ ...look, project }, {}, part)}) one cross join artifacts a on a.id = one.id`;
}

function drawPage(page: PageRow, how: { sign: Piece; depth?: number }, { screen, projects }: Scene): Piece {
  const t = LIST_WORDS[screen.lang];
  return row({
    href: `/a/${page.id}`,
    title: page.title,
    ...how,
    under: [
      projects && page.project,
      (JSON.parse(page.label) as string[]).join(", "),
      page.comments > 0 && FRONT_WORDS[screen.lang].comments(page.comments),
      !!page.is_public && t.isPublic,
      !!page.for_some && t.forSome,
    ],
    end: time(page.updated, screen.clock),
  });
}
