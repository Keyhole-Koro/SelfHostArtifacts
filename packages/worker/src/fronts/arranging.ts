import {
  FRONT_BLOCKS,
  type FrontBlock,
  type FrontStep,
  HEADER_FACTS,
  REGION_BLOCKS,
  REGIONS,
  type Region,
  type Shape,
} from "@artifact/shared";
import { attributes, type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import type { Lang } from "../ui/lang.ts";
import { form, title } from "../ui/parts.ts";
import { addressWith, DID } from "../ui/screen.ts";
import type { Around } from "./around.ts";
import type { Filled } from "./blocks/index.ts";
import type { Front } from "./fronts.ts";
import { drawWhole, isLine, titleOf } from "./regions.ts";
import { frontAddress, type Scene } from "./scene.ts";
import { idsIn, type Placed, placeOf } from "./shape.ts";
import { FRONT_WORDS } from "./words.ts";

// Arranging the blocks by hand: one drags a block (arrange.browser.ts), or chooses it and then its place. Every move is
// a change of the front that counts at once, so there is nothing to save. The screen keeps the number of the change that
// was in force when it began, for taking all of it back.

/** What somebody did with a block. */
export type Move =
  | { to: Region /** The block before it, null for the first place; without it, the last. */; after?: string | null }
  | { by: -1 | 1 }
  | { off: true };

/** The steps of a move. None when the block is not there any more, or stands at the end already. */
export function stepsOf(shape: Shape, id: string, move: Move): FrontStep[] {
  const placed = placeOf(shape, id);
  if (!placed) return [];
  if ("off" in move) return [{ take_out: id }];
  if ("to" in move) {
    const after = move.after === undefined ? {} : { after: move.after };
    return [{ put: { id }, in: move.to, ...after }];
  }
  const { region } = placed;
  const others = idsIn(shape, region).filter((other) => other !== id);
  const at = idsIn(shape, region).indexOf(id) + move.by;
  if (at < 0 || at > others.length) return [];
  return [{ put: { id }, in: region, after: others[at - 1] ?? null }];
}

/** The regions in which a block can stand as the front is: those that have such blocks, and room for one more. */
export function roomFor(shape: Shape, { region, block }: Placed): Region[] {
  const last = region === "centre" && shape.frame.centre!.length === 1;
  const facts = (one: FrontBlock) => (one.show === "facts" ? one.items.length : 0);
  return REGIONS.filter((to) => {
    if (to === region) return true;
    const there = shape.frame[to] ?? [];
    const may: readonly Region[] = FRONT_BLOCKS[block.show].in;
    if (last || !may.includes(to) || there.length >= REGION_BLOCKS[to]) return false;
    return to !== "header" || [...there, block].reduce((all, one) => all + facts(one), 0) <= HEADER_FACTS;
  });
}

/** What a block is called while it is moved: its title, or what such blocks do. */
export const nameOf = (block: FrontBlock, lang: Lang): string =>
  titleOf(block, lang) || FRONT_WORDS[lang].move.blocks[block.show] || block.id;

// --- Drawing ---

/** A region while its blocks are arranged: with its name, every block with a grip, and a place where there is none. */
export function drawPlaces(shape: Shape, filled: Filled, scene: Scene, chosen: string | undefined): Piece {
  const { screen, region } = scene;
  const t = FRONT_WORDS[screen.lang].move;
  const blocks = shape.frame[region] ?? [];
  return html`<span class="region">${t.regions[region]}</span>${blocks.map((block) => {
    const inner = drawWhole(block, filled.get(block.id), scene);
    const name = nameOf(block, screen.lang);
    const tag = isLine(region) ? "cell" : `block is-${block.show}`;
    return html`<div class="${tag}${block.id === chosen ? " chosen" : ""}" data-block="${block.id}" data-room="${roomFor(shape, { region, block }).join(" ")}"><div class="as-is" inert>${
      inner || html`<p class="soft">${name}</p>`
    }</div><a class="hold" href="${addressWith(screen.url, { block: block.id === chosen ? null : block.id })}" draggable="false" aria-label="${name}"${attributes({ "aria-current": block.id === chosen && "true" })}><span class="grip">${icon("grip", 20)}</span></a></div>`;
  })}${blocks.length ? null : html`<span class="slot">${t.here}</span>`}`;
}

export const bar = (label: string, inner: Piece): Html =>
  html`<div class="mode" role="group" aria-label="${label}">${inner}</div>`;

export function arrangeBar({ screen, project, spot }: Around, front: Front, since: number): Html {
  const { shape } = front;
  const t = FRONT_WORDS[screen.lang].move;
  const placed = spot.block === undefined ? undefined : placeOf(shape, spot.block);
  const moved = front.n > since;
  const without = { arrange: null, block: null };
  const action = frontAddress(project.name);
  return bar(
    t.label,
    html`<p>${placed ? nameOf(placed.block, screen.lang) : t.label}<small>${title(placed ? t.pick : t.say)}</small></p>${placed ? drawMoves(placed) : null}
<div class="c last">${
      moved
        ? form(
            screen,
            `${action}/changes/${since}/return`,
            { back: addressWith(screen.url, without) },
            html`<button class="btn flat">${t.undo}</button>`,
          )
        : null
    }<a class="btn go" href="${addressWith(screen.url, { ...without, [DID]: moved ? `arranged.${since}` : null })}" data-close>${t.done}</a></div>
${moving("", html`<input type="hidden" name="block"><input type="hidden" name="to"><input type="hidden" name="after">`, { id: "drop", hidden: true })}`,
  );

  function moving(block: string, inner: Piece, its: Record<string, string | boolean> = {}): Html {
    const back = addressWith(screen.url, block ? { block } : {});
    return html`<div class="moves"${attributes(its)}>${form(screen, `${action}/arrange`, { base: front.n, back, block: block || null }, inner)}</div>`;
  }

  function drawMoves({ region, block }: Placed): Html {
    const room = roomFor(shape, { region, block });
    const order = idsIn(shape, region);
    const [at, line] = [order.indexOf(block.id), isLine(region)];
    const alone = region === "centre" && order.length === 1;
    const tool = (name: string, value: string, label: string, sign: Html, off: boolean) =>
      html`<button class="tool" name="${name}" value="${value}" aria-label="${label}"${attributes({ disabled: off })}>${sign}</button>`;
    return moving(
      block.id,
      html`<div class="map">${REGIONS.map(
        (to) =>
          html`<button class="to-${to}" name="to" value="${to}" aria-pressed="${String(to === region)}"${attributes({ disabled: !room.includes(to) })}>${t.regions[to]}</button>`,
      )}</div><div class="c">${tool("by", "-1", t.earlier, icon(line ? "back" : "up"), at === 0)}${tool("by", "1", t.later, icon(line ? "next" : "down"), at === order.length - 1)}${tool("off", "1", t.off, icon("bin"), alone)}</div>`,
    );
  }
}
