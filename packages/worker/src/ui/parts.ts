import type { IssueState } from "@artifact/shared";
import { attributes, type Html, html, type Piece, raw } from "./html.ts";
import { icon } from "./icons.ts";
import type { Screen } from "./screen.ts";
import { type Clock, fullTime, shortDay, shortTime, today } from "./when.ts";

// The parts that many screens have. How they look is in style/parts.css.

/**
 * A title, or another short text that somebody wrote. Its lines break between words (style/base.css), and a number stays
 * on one line with what it counts. Japanese says that it is, as the site itself may speak another language.
 */
export const title = (text: string): Html =>
  html`<span class="w"${/[ぁ-ヿ]/.test(text) ? html` lang="ja"` : null}>${text.replace(/(\d) (?=[ぁ-ヿ一-鿿])/g, "$1\u00a0")}</span>`;

/** A sentence in two halves, with a command between them as somebody has to type it. */
export const withCommand = (command: string, [before = "", after = ""]: readonly string[]): Html =>
  html`${title(before)}<code class="cmd">${command}</code>${title(after)}`;

/** A time, short, with all of it for whoever points at it. */
export const time = (iso: string, clock: Clock): Html =>
  html`<time datetime="${iso}" title="${fullTime(iso, clock)}">${shortTime(iso, clock)}</time>`;

/** Today, large. The browser puts it right for its own clock. */
export function dayHeading(clock: Clock): Html {
  const [day, weekday] = today(clock);
  return html`<h1 data-today><span>${day}</span><small>${weekday}</small></h1>`;
}

/** A name for a narrow place. A long one breaks where a word begins in it: Tide|Table. */
export const breakable = (name: string): Html =>
  html`${name.split(/(?<=\p{Ll})(?=\p{Lu})/u).map((word, i) => (i ? html`<wbr>${word}` : word))}`;

/** A day without a time. */
export const day = (iso: string, clock: Clock): Html => html`<time datetime="${iso}">${shortDay(iso, clock)}</time>`;

/** How far something is. A number beside it says the same. None where there is nothing to do. */
export const bar = (done: number, all: number): Piece =>
  all > 0 && html`<span class="bar" aria-hidden="true"><i style="width:${Math.round((done / all) * 100)}%"></i></span>`;

/** How many things wait for the reader. Nothing else has this colour, so it always means "your turn". */
export const count = (n: number): Piece => n > 0 && html`<span class="count">${n > 99 ? "99+" : n}</span>`;
/** How many are only news. */
export const newsCount = (n: number): Piece => n > 0 && html`<span class="count quiet">${n > 99 ? "99+" : n}</span>`;

const signOf = (inner: string) =>
  raw(`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">${inner}</svg>`);
const ring = (colour: string, more = "") =>
  `<circle cx="8" cy="8" r="6.2" stroke="var(--${colour})" stroke-width="1.6"${more}/>`;

/** Where an issue stands, as a sign of 16 px at the beginning of a row. */
export const STATE_SIGNS: Record<IssueState, Html> = {
  in_review: signOf(`${ring("shu")}<circle cx="8" cy="8" r="2.75" fill="var(--shu)"/>`),
  in_progress: signOf(`${ring("p")}<path d="M8 4.5a3.5 3.5 0 0 1 0 7z" fill="var(--p)"/>`),
  todo: signOf(ring("ink-3")),
  backlog: signOf(ring("ink-3", ' stroke-dasharray="2.1 2.23"')),
  done: signOf(
    '<circle cx="8" cy="8" r="7" fill="var(--p)"/><path d="m5 8.2 2.1 2.1L11.1 6" stroke="var(--paper)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  canceled: signOf(
    `${ring("ink-3")}<path d="m5.9 5.9 4.2 4.2M10.1 5.9l-4.2 4.2" stroke="var(--ink-3)" stroke-width="1.6" stroke-linecap="round"/>`,
  ),
};

export interface Row {
  href: string;
  /** What somebody called it. */
  title: string;
  /** What stands before the title: a sign of 16 px, or the tile of a project. */
  sign?: Piece;
  /** What stands under the title, small, each apart from the next. */
  under?: readonly Piece[] | undefined;
  /** What stands at the end of the line, small. */
  end?: Piece;
  /** How far it stands in, in a tree. */
  depth?: number;
  /** It is the one that is open, or picked. */
  current?: boolean | undefined;
  /** What the script needs to know about it (ui/frame.browser.ts). */
  data?: Record<`data-${string}`, string | true | undefined>;
}

/** A line of a list, which is a link as a whole. */
export function row({ href, title: called, sign, under, end, depth = 0, current, data = {} }: Row): Html {
  const small = under?.filter((one) => one || one === 0);
  const style = depth > 0 && `--d:${Math.min(depth, 5)}`;
  return html`<a class="row" href="${href}"${attributes({ ...data, "aria-current": current && "true", style })}>${sign}<span class="t">${title(called)}${
    small?.length ? html`<small>${small.map((one) => html`<span>${one}</span>`)}</small>` : null
  }</span>${end || end === 0 ? html`<span class="m">${end}</span>` : null}</a>`;
}

/** A line at the lower edge that says what was just done, and goes by itself. `act`: a link, or the way to undo it. */
export const toast = (says: string, act?: Piece): Html =>
  html`<div class="toast" role="status"><p>${title(says)}</p>${act}</div>`;

/** The way on from the end of a list. */
export const more = (href: string, says: Piece): Html =>
  html`<a class="more" href="${href}">${says}${icon("next", 16)}</a>`;

/**
 * A form that sends something to `action`: what is in it, and `values` that nobody sees, with the token of the session.
 * Our script sends it and changes the screen where the answer differs, without loading it anew (ui/frame/turn.browser.ts).
 * One that `loads` has a screen for its answer that no other address has, as when a link is shown only once.
 */
export function form(
  { viewer }: Pick<Screen, "viewer">,
  action: string,
  values: Readonly<Record<string, string | number | null | undefined>>,
  inner: Piece,
  { loads = false }: { loads?: boolean } = {},
): Html {
  const hidden = Object.entries({ csrf: viewer.csrf, ...values }).map(([name, value]) =>
    value === null || value === undefined ? null : html`<input type="hidden" name="${name}" value="${value}">`,
  );
  return html`<form method="post" action="${action}"${attributes({ "data-soft": !loads })}>${hidden}${inner}</form>`;
}
