import {
  FRONT_BLOCKS,
  type FrontStep,
  HEADER_FACTS,
  REGION_BLOCKS,
  REGIONS,
  type Region,
  type Shape,
} from "@rolltop/shared";
import { attributes, type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import type { Lang } from "../ui/lang.ts";
import { form, title } from "../ui/parts.ts";
import { addressAfter, addressWith, justDone } from "../ui/screen.ts";
import type { Around } from "./around.ts";
import type { Filled } from "./blocks/index.ts";
import type { Front } from "./fronts.ts";
import { nameOf } from "./names.ts";
import { drawWhole, isLine } from "./regions.ts";
import { frontAddress, type Scene } from "./scene.ts";
import { factsIn, idsIn, type Placed, placeOf } from "./shape.ts";
import { FRONT_WORDS } from "./words.ts";

// Arranging the blocks by hand: one drags a block (arrange.browser.ts), or chooses it and then its place. Every move is
// a change of the front that counts at once, so there is nothing to save. The screen keeps the number of the change that
// was in force when it began, for taking all moves back.

/** What one can do with a block, by the word that its button sends. */
export const MOVES = [...REGIONS, "up", "down", "earlier", "later", "off"] as const;
export type MoveTo = (typeof MOVES)[number];

/**
 * The steps of a move: into a region `after` another block, with "" as its first, or without a word of that as its last.
 * There are none when the block is not there any more, or stands at the end already.
 */
export function stepsOf(shape: Shape, id: string, to: MoveTo, after?: string): FrontStep[] {
  const placed = placeOf(shape, id);
  if (!placed) return [];
  if (to === "off") return [{ take_out: id }];
  const region = REGIONS.find((one) => one === to);
  if (region) return [{ put: { id }, in: region, ...(after === undefined ? {} : { after: after || null }) }];
  const order = idsIn(shape, placed.region);
  const others = order.filter((other) => other !== id);
  const at = order.indexOf(id) + (to === "up" || to === "earlier" ? -1 : 1);
  if (at < 0 || at > others.length) return [];
  return [{ put: { id }, in: placed.region, after: others[at - 1] ?? null }];
}

/** Why a block cannot stand in a region as the front is: it is the last one of the centre, of another kind, or one too many. */
type Obstacle = "last" | "kind" | "full";
function obstacle(shape: Shape, { region, block }: Placed, to: Region): Obstacle | undefined {
  if (to === region) return undefined;
  if (region === "centre" && shape.frame.centre!.length === 1) return "last";
  const may: readonly Region[] = Object.hasOwn(FRONT_BLOCKS, block.show) ? FRONT_BLOCKS[block.show] : [];
  if (!may.includes(to)) return "kind";
  const there = shape.frame[to] ?? [];
  const facts = to === "header" ? [...there, block].flatMap(factsIn).length : 0;
  return there.length >= REGION_BLOCKS[to] || facts > HEADER_FACTS ? "full" : undefined;
}

/** The regions in which it can. */
export const roomFor = (shape: Shape, placed: Placed): Region[] => REGIONS.filter((to) => !obstacle(shape, placed, to));

// --- Drawing ---

/**
 * A region while its blocks are arranged: with its name, every block with a grip, and a place where there is none. That
 * invites the chosen block only if it can stand there.
 */
export function drawPlaces(shape: Shape, filled: Filled, scene: Scene, chosen: string | undefined): Piece {
  const { screen, region } = scene;
  const t = FRONT_WORDS[screen.lang].move;
  const blocks = shape.frame[region] ?? [];
  const placed = chosen === undefined ? undefined : placeOf(shape, chosen);
  const isInvited = !placed || roomFor(shape, placed).includes(region);
  // In a window with one column nothing stands at the left or at the right.
  const wide = (region === "left" || region === "right") && html`<span class="narrow">${t.onWide}</span>`;
  return html`<span class="region">${t.regions[region]}${wide}</span>${blocks.map((block) => {
    const inner = drawWhole(block, filled.get(block.id), scene);
    const name = nameOf(block, screen.lang);
    const tag = isLine(region) ? "cell" : `block is-${block.show}`;
    return html`<div class="movable ${tag}${block.id === chosen ? " chosen" : ""}" data-block="${block.id}" data-room="${roomFor(shape, { region, block }).join(" ")}"><div class="as-is" inert>${
      inner || html`<p class="soft">${name}</p>`
    }</div><a class="hold" href="${addressWith(screen.url, { block: block.id === chosen ? null : block.id })}" draggable="false" data-swap aria-label="${name}"${attributes({ "aria-current": block.id === chosen && "true" })}><span class="grip">${icon("grip", 20)}</span></a></div>`;
  })}${blocks.length ? null : html`<span class="slot">${isInvited && t.here}</span>`}`;
}

export const bar = (label: string, inner: Piece): Html =>
  html`<div class="mode" role="group" aria-label="${label}">${inner}</div>`;

export function arrangeBar({ screen, project, spot, moves }: Around, front: Front, since: number): Html {
  const { shape } = front;
  const t = FRONT_WORDS[screen.lang].move;
  const placed = spot.block === undefined ? undefined : placeOf(shape, spot.block);
  const without = { arrange: null, block: null };
  const done = moves ? addressAfter(screen, "arranged", since, without) : addressWith(screen.url, without);
  const action = frontAddress(project.name);
  const { what, about } = justDone(screen) ?? {};
  const did = what === "placed" && html` <span>${t.placed[about as keyof typeof t.placed]}</span>`;
  const says = placed ? whereTo(shape, placed, screen.lang) : [t.say];
  return bar(
    t.label,
    html`<p aria-live="polite"><span class="which"><b>${placed ? nameOf(placed.block, screen.lang) : t.label}</b>${did}</span><small>${says.map(title)}</small></p>
<div class="moves">${moving(placed?.block.id ?? "", drawMoves(placed))}</div>
<div class="c last">${form(
      screen,
      `${action}/changes/${since}/unarrange`,
      { back: addressWith(screen.url, without) },
      html`<button class="btn flat"${attributes({ disabled: !moves })}>${t.undo}</button>`,
    )}<a class="btn go" href="${done}" data-close>${t.done}</a></div>
<div id="drop" hidden>${moving("", html`<input type="hidden" name="block"><input type="hidden" name="to"><input type="hidden" name="after">`)}</div>`,
  );

  function moving(block: string, inner: Piece): Html {
    const back = addressWith(screen.url, block ? { block } : {});
    return form(screen, `${action}/arrange`, { base: front.n, back, block: block || null }, inner);
  }

  /** The same buttons before a block is chosen, so that the bar has its height from the beginning. */
  function drawMoves(placed?: Placed): Html {
    const room = placed ? roomFor(shape, placed) : [];
    const order = placed ? idsIn(shape, placed.region) : [];
    const at = placed ? order.indexOf(placed.block.id) : 0;
    const inLine = placed && isLine(placed.region);
    const isLast = placed?.region === "centre" && order.length === 1;
    const button = (to: MoveTo, label: string, its: Parameters<typeof attributes>[0]) =>
      html`<button name="to" value="${to}"${attributes(its)}>${label}</button>`;
    const go = (to: keyof typeof t.go, isPale: boolean) => button(to, t.go[to], { class: "btn", disabled: isPale });
    return html`<div class="c">${go(inLine ? "earlier" : "up", at < 1)}${go(inLine ? "later" : "down", at >= order.length - 1)}${go("off", !placed || isLast)}</div>
<div class="whereto" role="group" aria-label="${t.wide}"><small class="narrow">${t.wide}</small><div class="seg">${REGIONS.map(
      (to) =>
        button(to, t.regions[to], { "aria-pressed": String(to === placed?.region), disabled: !room.includes(to) }),
    )}</div></div>`;
  }
}

/** Says why some regions are pale while a block is chosen. */
function whereTo(shape: Shape, placed: Placed, lang: Lang): string[] {
  const t = FRONT_WORDS[lang].move;
  const those = (why: Obstacle) =>
    REGIONS.filter((to) => obstacle(shape, placed, to) === why).map((to) => t.regions[to]);
  const [last, full, kind] = [those("last"), those("full"), those("kind")];
  if (last.length) return [t.last];
  if (!full.length && !kind.length) return [t.anywhere];
  const what = t.blocks[placed.block.show] ?? nameOf(placed.block, lang);
  return [...(full.length ? [t.full(full)] : []), ...(kind.length ? [t.unfit(what, kind)] : [])];
}
