import { attributes, type Html, html, type Piece } from "./html.ts";
import { type Icon, icon } from "./icons.ts";
import { form, time, title } from "./parts.ts";
import type { Screen } from "./screen.ts";
import { signInAddress } from "./sign-in-address.ts";
import { FRAME_WORDS } from "./words.ts";

// What people and agents say about a thing, an issue or a page. How it looks is in style/comment.css.

/** Stands where one writes, in a browser that was only let in to look. */
export function onlyLooks({ lang, url }: Screen): Html {
  const t = FRAME_WORDS[lang];
  const signIn = signInAddress(url.pathname + url.search);
  return html`<p class="soft">${title(t.onlyLooks)} <a href="${signIn}">${t.signInToWrite}</a></p>`;
}

export interface Comment {
  id: string;
  /** The address of the screen that has all of them, where this is another one. */
  page?: string;
  /** Where its time leads, if not to itself among the others. */
  link?: string;
  /** And where on a phone, if these comments cover there what the link is to show (`data-alone`). */
  alone?: string | undefined;
  /** No address leads to it here: it stands a second time on the screen. */
  apart?: boolean;
  /** The address of the screen names it: it is marked for a moment. */
  meant?: boolean;
  /** Who wrote it, in the words of the reader. */
  who: string;
  at: string;
  /** What kind of comment it is, in a word. */
  tag?: string | false;
  /** What else is known of it, each in a few words. */
  also?: readonly Piece[];
  /** What can be done with it: `ways`. */
  ways?: Piece;
  text: Piece;
  /** What answers it, and the way to do so. */
  under?: Piece;
}

/** One comment. An address can lead to it: #c-<id>. One that stands `apart` is known by the same name (data-key). */
export const comment = (
  { clock }: Screen,
  {
    id,
    page = "",
    link = `${page}#c-${id}`,
    alone,
    apart = false,
    meant = false,
    who,
    at,
    tag,
    also = [],
    ways,
    text,
    under,
  }: Comment,
): Html =>
  html`<article class="${meant ? "comment meant" : "comment"}"${attributes({ id: !apart && `c-${id}`, "data-key": apart && `c-${id}` })}><header><b>${who}</b>${tag && html`<span class="tag">${tag}</span>`}<a href="${link}"${attributes({ "data-alone": alone })}>${time(at, clock)}</a>${also.map((one) => one && html`<span>${one}</span>`)}${ways}</header>${text}${under}</article>`;

/** Those that answer a comment, under it. */
export const answersIn = (all: readonly Html[]): Piece => all.length > 0 && html`<div class="answers">${all}</div>`;

/** Its button stands beside the name of who wrote the comment, and what it opens at the end of what was answered. */
export const replyIn = (says: string, inner: Html): Html =>
  html`<details class="edit reply"><summary class="tool text">${says}</summary>${inner}</details>`;

/** A small menu with what can be done with a thing. */
export const ways = (label: string, all: Piece): Html =>
  html`<details class="menu" data-menu><summary class="tool" aria-label="${label}">${icon("dots", 20)}</summary><div class="pop">${all}</div></details>`;

export interface Sure {
  /** What the button says. */
  does: string;
  sign?: Icon;
  /** What will be gone. */
  says: string;
  action: string;
  values?: Parameters<typeof form>[2];
}

/** A row in such a menu for what no other button brings back: it says what will be gone, and has the button for it. */
export const sureRow = (screen: Screen, { does, sign = "bin", says, action, values = {} }: Sure): Html =>
  html`<details class="sure"><summary class="row">${icon(sign, 18)}<span class="t">${does}</span></summary><p>${title(says)}</p>${form(screen, action, values, html`<button class="btn go">${does}</button>`)}</details>`;
