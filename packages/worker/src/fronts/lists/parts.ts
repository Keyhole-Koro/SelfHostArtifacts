import type { FrontKind } from "@artifact/shared";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { addressWith } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { drawBlock } from "../blocks/index.ts";
import { type PickBlock, type PickRow, takeOff } from "../blocks/pick.ts";
import type { Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";
import type { ListPlace } from "./index.ts";
import { LIST_WORDS } from "./words.ts";

// What the full lists of issues and of pages have in common.

/** The name of the list, a field for finding something in it, and what else there is to press. */
export function drawHead({ screen, spot }: ListPlace, kind: FrontKind, acts: Piece): Html {
  const t = LIST_WORDS[screen.lang];
  // Everything that narrows the list stays when one looks for words in it.
  const kept = [...screen.url.searchParams].filter(([name]) => !["q", "page", "open", "did"].includes(name));
  return html`<section class="block list-head"><h2>${KIND_WORDS[screen.lang][kind]}</h2>
<form class="find" method="get" action="${screen.url.pathname}" role="search" data-soft>${kept.map(
    ([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`,
  )}${icon("find", 18)}<input type="search" name="q" value="${spot.text ?? ""}" placeholder="${t.find[kind]}" aria-label="${t.find[kind]}" enterkeyhint="search" autocomplete="off" data-live></form>${acts}</section>`;
}

/** A field that a list can be narrowed by, with the values that there are. Undefined: the database gave no answer. */
export interface Narrowing {
  block: PickBlock;
  rows: PickRow[] | undefined;
}

/** What opens under "Filter": the values of each field, and a way to where they are made. */
export function drawMenu(scene: Scene, narrowings: Narrowing[], end?: Piece): Html | null {
  const t = LIST_WORDS[scene.screen.lang];
  const { fields } = FRONT_WORDS[scene.screen.lang];
  const some = narrowings.filter(({ rows }) => !rows || rows.length);
  if (!some.length && !end) return null;
  return html`<details class="menu" data-menu><summary class="btn">${icon("narrow", 18)}<span>${t.narrow}</span></summary><div class="pop">${some.map(
    ({ block, rows }) =>
      html`<section aria-label="${fields[block.field]}"><h3>${fields[block.field]}</h3>${drawBlock(block, rows, scene)}</section>`,
  )}${end}</div></details>`;
}

/** What is picked in these fields, each as a chip that takes it off. Where the pane at the left shows it, it is left out. */
export function drawTakeOffs({ isBeside }: ListPlace, of: FrontKind, fields: string[], scene: Scene): Html[] {
  const picked = scene.look.picked[of] ?? {};
  return fields.filter((field) => field in picked).map((field) => takeOff(of, field, scene, isBeside(of, field)));
}

/**
 * Nothing in the list. The way on takes away no more than it has to: the fields that are `inTheWay`, without which there is
 * something; else the words that one looks for; else all that is picked.
 */
export function drawNothing(
  { screen, spot, look, mayChange }: ListPlace,
  kind: FrontKind,
  inTheWay: readonly string[] = [],
): Html {
  const t = LIST_WORDS[screen.lang];
  const picked = Object.keys(look.picked[kind] ?? {});
  if (!picked.length && !spot.text) {
    const isNew = kind === "pages" && mayChange;
    return html`<p class="empty">${isNew ? t.noPages : FRONT_WORDS[screen.lang].nothing[kind]}</p>`;
  }
  const named = (fields: readonly string[]) => fields.map((field) => `${kind}.${field}`);
  const off = inTheWay.length ? named(inTheWay) : spot.text ? ["q"] : named(picked);
  const without = Object.fromEntries([...off, "page", "open"].map((name) => [name, null]));
  return html`<p class="empty">${t.nothingFits}</p><p><a class="btn" href="${addressWith(screen.url, without)}">${t.showAll}</a></p>`;
}

/** The rows that are shown, and the way to those before and after them. Undefined: the database gave no answer. */
export function drawPart<Row>(
  it: ListPlace,
  { size, total }: { size: number; total: number },
  rows: Row[] | undefined,
  draw: (rows: Row[]) => Piece,
): Html {
  const inner = rows
    ? html`${draw(rows)}${drawWays(it, size, rows.length, total)}`
    : html`<p class="empty">${FRONT_WORDS[it.screen.lang].cannotShow}</p>`;
  return html`<section class="block is-list" data-block="all">${inner}</section>`;
}

/** Which rows of a long list these are, and the way to those before and after them. */
function drawWays({ screen, spot: { part } }: ListPlace, size: number, shown: number, all: number): Html | null {
  if (all <= size && part === 1) return null;
  const t = LIST_WORDS[screen.lang];
  const from = (part - 1) * size;
  const way = (to: number, rel: "prev" | "next", there: boolean, says: Piece) =>
    there
      ? html`<a class="btn" rel="${rel}" href="${addressWith(screen.url, { page: to > 1 ? to : null, open: null })}">${says}</a>`
      : html`<span></span>`;
  return html`<nav class="parts" aria-label="${t.parts}">${way(part - 1, "prev", part > 1, html`${icon("back", 18)}${t.before}`)}<p>${t.part(from + 1, from + shown, all)}</p>${way(part + 1, "next", from + shown < all, html`${t.after}${icon("next", 18)}`)}</nav>`;
}

/** One of a few, each an address. */
export const drawSwitch = (label: string, choices: { name: string; href: string; current: boolean }[]): Html =>
  html`<span class="seg" role="group" aria-label="${label}">${choices.map(
    ({ name, href, current }) =>
      html`<a href="${href}"${attributes({ "aria-current": current && "true" })}>${name}</a>`,
  )}</span>`;
