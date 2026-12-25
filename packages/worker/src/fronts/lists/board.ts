import { type IssueState, isClosed } from "@artifact/shared";
import { projectChangeableBy } from "../../access/access.ts";
import { joined, type Sql, sql } from "../../core/sql.ts";
import { asset } from "../../ui/assets.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { form, row as line, more, stateSign } from "../../ui/parts.ts";
import { addressAfter } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { type ListBlock, type ListRow, lineOf, shownOf } from "../blocks/list.ts";
import { KINDS, rowsOf, type WideLook } from "../kinds.ts";
import { listAddress, type Scene, signOf } from "../scene.ts";
import { blockFor } from "../waiting.ts";
import { FRONT_WORDS } from "../words.ts";
import boardScript from "./board.browser.ts?script";
import { foundIn, MANY } from "./counts.ts";
import type { ListPlace } from "./index.ts";
import type { IssueWay } from "./issues.ts";
import { drawNothing, drawTakeOffs } from "./parts.ts";
import { LIST_WORDS } from "./words.ts";

/** The way of an issue. What was given up stands in the list alone. */
const COLUMNS = ["backlog", "todo", "in_progress", "in_review", "done"] as const;
/** So many issues stand in a column. Of those that are done these are the latest, as there are more of them every day. */
const ROWS = 30;
const DONE = 10;

export const BOARD_SCRIPT = asset("board.js", boardScript);

interface CardRow extends ListRow {
  /** Whoever looks may carry it to another column. */
  may: number;
  priority: number;
}

/** A board: a column for each state, from which an issue is carried to the next one (board.browser.ts). */
export function issueBoard(it: ListPlace): IssueWay {
  const { look, counted } = it;
  const { actor } = look.reader;
  const { state: _, ...picked } = look.picked.issues ?? {};
  const foundWhere = (fits: (state: IssueState) => boolean) =>
    look.text ? foundIn(counted.filter(({ state }) => fits(state!))) : undefined;
  const shown: WideLook = {
    ...look,
    picked: { ...look.picked, issues: picked },
    found: foundWhere((state) => !isClosed(state)),
  };
  const { from, row, usual } = KINDS.issues;
  const firstIn = (state: IssueState): Sql => {
    const those = rowsOf("issues", { ...shown, found: foundWhere((one) => one === state) }, { state });
    const [where, order, limit] = isClosed(state)
      ? // With the "+" SQLite goes through all issues from the latest on, as each project by itself has them in that order.
        [look.project === undefined ? sql`+(${those})` : those, sql`i.updated_at desc`, DONE]
      : [those, usual, ROWS];
    return sql`select * from (select ${row} as "row" from ${from} where ${where} order by ${order} limit ${limit})`;
  };
  const milestone = picked["milestone"] ? [] : ["milestone"];
  const block = blockFor(actor, {
    id: "all",
    show: "list",
    of: "issues",
    fields: ["title", "key", "waiting", "priority", ...milestone, "label", "blocked", "boxes", "pulls"],
    group: "state",
  }) as ListBlock;
  const mayCarry = it.screen.viewer.sessionKind === "full" ? projectChangeableBy(actor, sql`i.project`) : sql`0`;

  return {
    // It has no parts: each column leads to all that is in it.
    size: 1,
    total: 0,
    shown,
    query: shownOf(block, shown, joined(COLUMNS.map(firstIn), " union all "), sql`${mayCarry} as may`),
    scripts: [BOARD_SCRIPT],
    draw(rows, scene, add) {
      const takeOffs = drawTakeOffs(it, "issues", ["milestone", "label", "priority", "waiting"], scene);
      const chips = takeOffs.length > 0 && html`<div class="chips">${takeOffs}</div>`;
      const board = (inner: Piece) =>
        html`<section class="board" data-block="all" aria-label="${LIST_WORDS[scene.screen.lang].asBoard}">${inner}</section>`;
      if (!rows?.length) {
        const cannot = html`<p class="empty">${FRONT_WORDS[scene.screen.lang].cannotShow}</p>`;
        return html`${chips}${board(html`<div class="column">${rows ? drawNothing(it, "issues") : cannot}</div>`)}`;
      }
      const cards = rows as CardRow[];
      const columns = COLUMNS.map((state) => {
        const those = cards.filter((card) => card.state === state);
        // Nobody begins what is done already.
        return drawColumn(state, those, scene, isClosed(state) ? undefined : add?.(state));
      });
      return html`${chips}${board(columns)}${cards.some(({ may }) => may) && carried(scene)}`;
    },
  };

  function drawColumn(state: IssueState, cards: CardRow[], scene: Scene, add: string | undefined): Html {
    const { lang } = scene.screen;
    const name = KIND_WORDS[lang].states[state];
    const n = counted.find((row) => row.state === state)?.n ?? 0;
    const isMore = n > cards.length;
    const all = listAddress(shown, "issues", { state });
    const count = isClosed(state) && n >= MANY ? `${MANY}+` : n;
    const says = html`${stateSign(state)}${name}${n > 0 && html`<span class="n">${count}</span>`}`;
    return html`<section class="column" data-state="${state}" aria-label="${name}"><header><h3>${
      isMore ? html`<a href="${all}">${says}${icon("next", 16)}</a>` : says
    }</h3>${add && html`<a class="tool" href="${add}" aria-label="${LIST_WORDS[lang].newIn(name)}">${icon("plus", 18)}</a>`}</header><div class="slips" data-place="${all}">${cards.map(
      (card) => drawCard(block, card, scene),
    )}${isMore && more(all, FRONT_WORDS[lang].allOf(count))}</div></section>`;
  }
}

/** An issue as a slip of paper. The column says its state, and that it is about to be done or not. */
function drawCard(block: ListBlock, card: CardRow, scene: Scene): Html {
  const { data, ...says } = lineOf(block, card, scene);
  const carried = !!card.may && { "data-key": card.id, "data-rank": String(card.priority || 5) };
  return line({ ...says, sign: signOf(scene, card["project"] as string | null), data: { ...data, ...carried } });
}

/** The form that the script fills in and sends when a card is let go over another column. */
const carried = ({ screen }: Scene): Piece =>
  html`<div hidden data-carried>${form(screen, "/issues/", { state: "", back: addressAfter(screen, "moved") }, null)}</div>`;
