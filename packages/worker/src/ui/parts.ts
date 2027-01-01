import type { IssueState } from "@codesk/shared";
import { attributes, type Html, html, type Piece, raw } from "./html.ts";
import { icon } from "./icons.ts";
import { isJapanese, type Lang } from "./lang.ts";
import { justDone, type Screen } from "./screen.ts";
import { type Clock, dayName, fullTime, shortDay, shortTime, timeOfDay, today } from "./when.ts";
import { FRAME_WORDS, KIND_WORDS } from "./words.ts";

// The parts that many screens have. How they look is in style/parts.css.

/**
 * A title, or another short text that somebody wrote. Its lines break between words (style/base.css), and a number stays
 * on one line with what it counts. Japanese says that it is, as the site itself may speak another language, and Hebrew
 * runs its own way.
 */
export const title = (text: string): Html =>
  html`<span class="w" dir="auto"${isJapanese(text) && html` lang="ja"`}>${text.replace(/(\d) (?=[ぁ-ヿ一-鿿])/g, "$1\u00a0")}</span>`;

/** A sentence in two halves, with a command between them as somebody has to type it. */
export const withCommand = (command: string, [before = "", after = ""]: readonly string[]): Html =>
  html`${title(before)}<code class="cmd">${command}</code>${title(after)}`;

/** A time, short, with all of it for whoever points at it. */
export const time = (iso: string, clock: Clock): Html =>
  html`<time datetime="${iso}" title="${fullTime(iso, clock)}">${shortTime(iso, clock)}</time>`;

/** What happened, under the names of the days on which it did, the latest first. */
export function byDay<What>(
  all: readonly What[],
  clock: Clock,
  at: (one: What) => string,
  draw: (those: What[]) => Piece,
): Html {
  const days: { name: string; those: What[] }[] = [];
  for (const one of all) {
    const name = dayName(at(one), clock);
    if (days.at(-1)?.name !== name) days.push({ name, those: [] });
    days.at(-1)!.those.push(one);
  }
  // The browser asks for it once more, if the days that it knows begin at another time (frame.browser.ts).
  return html`<div class="days" data-days>${days.map(({ name, those }) => html`<h3 class="h">${name}</h3>${draw(those)}`)}</div>`;
}

/** The time of day, for what stands under the name of its day. */
export const hour = (iso: string, clock: Clock): Html =>
  html`<time datetime="${iso}" title="${fullTime(iso, clock)}">${timeOfDay(iso, clock)}</time>`;

/** Both of them, where it counts until when. The script of the frame puts it right for the reader's clock, like the others. */
export const dayAndHour = (iso: string, clock: Clock): Html =>
  html`<time datetime="${iso}" data-whole>${fullTime(iso, clock)}</time>`;

/** The id of the one heading of a screen. Its centre is called by it, for whoever goes there and hears where they are. */
export const HERE = "here";
export const heading = (says: Piece): Html => html`<h1 id="${HERE}">${says}</h1>`;

/** Today, large, as the heading. The browser puts it right for its own clock. */
export function dayHeading(clock: Clock): Html {
  const [day, weekday] = today(clock);
  return html`<h1 id="${HERE}" data-today><span>${day}</span><small>${weekday}</small></h1>`;
}

/** A name for a narrow place. A long one breaks where a word begins in it: Tide|Table, or 船乗りの|教科書. */
export const breakable = (name: string): Html =>
  isJapanese(name)
    ? title(name)
    : html`${name.split(/(?<=\p{Ll})(?=\p{Lu})/u).map((word, i) => (i ? html`<wbr>${word}` : word))}`;

/** A day without a time. */
export const day = (iso: string, clock: Clock): Html => html`<time datetime="${iso}">${shortDay(iso, clock)}</time>`;

/** How far something is. A number beside it says the same. None where there is nothing to do. */
export const bar = (done: number, all: number): Piece =>
  all > 0 && html`<span class="bar" aria-hidden="true"><i style="width:${Math.round((done / all) * 100)}%"></i></span>`;

/** How many things wait for the reader. Nothing else has this colour, so it always means "your turn". */
export const count = (n: number): Piece => n > 0 && html`<span class="count">${n > 99 ? "99+" : n}</span>`;
/** How many are only news. */
export const newsCount = (n: number): Piece => n > 0 && html`<span class="count quiet">${n > 99 ? "99+" : n}</span>`;
/** An agent would like to change it. Only one idea waits at a time, and it can wait: so it has no number, and no colour. */
export const ideaDot = (lang: Lang): Html =>
  html`<span class="idea" role="img" title="${FRAME_WORDS[lang].idea}"></span>`;

const ring = (colour: string, more = "") =>
  `<circle cx="8" cy="8" r="6.2" stroke="var(--${colour})" stroke-width="1.6"${more}/>`;

const SIGNS: Record<IssueState, string> = {
  in_review: `${ring("shu")}<circle cx="8" cy="8" r="2.75" fill="var(--shu)"/>`,
  in_progress: `${ring("p")}<path d="M8 4.5a3.5 3.5 0 0 1 0 7z" fill="var(--p)"/>`,
  todo: ring("ink-3"),
  backlog: ring("ink-3", ' stroke-dasharray="2.1 2.23"'),
  done: '<circle cx="8" cy="8" r="7" fill="var(--p)"/><path d="m5 8.2 2.1 2.1L11.1 6" stroke="var(--paper)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  canceled: `${ring("ink-3")}<path d="m5.9 5.9 4.2 4.2M10.1 5.9l-4.2 4.2" stroke="var(--ink-3)" stroke-width="1.6" stroke-linecap="round"/>`,
};
/** The states of an issue in the order in which one chooses from them. */
export const STATES = Object.keys(SIGNS) as IssueState[];

/** Where an issue stands, as a sign of 16 px. Unless its name stands beside it, `lang` tells it to whoever hears the screen. */
export function stateSign(state: IssueState, lang?: Lang): Html {
  const says = lang ? `role="img" aria-label="${KIND_WORDS[lang].states[state]}"` : 'aria-hidden="true"';
  return raw(`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" ${says}>${SIGNS[state]}</svg>`);
}

export interface Row {
  href: string;
  /** What somebody called it. */
  title: string;
  /** What stands before the title: a sign of 16 px, or the tile of a project. */
  sign?: Piece;
  /** What stands under the title, small, each apart from the next. */
  under?: readonly Piece[] | undefined;
  /** What stands first among that, in an element of its own that is there when it says nothing (issues/work-marks.ts). */
  mark?: Piece;
  /** Under that: what somebody said there, or the words that were found. Two lines of it are shown. */
  quote?: Piece;
  /** What stands at the end of the line, small. */
  end?: Piece;
  /** Before that: another way than the one that the row leads. */
  also?: { href: string; says: string } | false;
  /** The word for something that the reader has not seen yet. */
  news?: string | false;
  /** How far it stands in, in a tree. */
  depth?: number;
  /** It is the one that is open, or picked. */
  current?: boolean | undefined;
  /** What the script needs to know about it (ui/frame.browser.ts). */
  data?: Record<`data-${string}`, string | true | undefined>;
}

/** A line of a list, which is a link as a whole. */
export function row({
  href,
  title: called,
  sign,
  under,
  mark,
  quote,
  end,
  also,
  news,
  depth = 0,
  current,
  data = {},
}: Row): Html {
  const small = under?.filter((one) => one || one === 0);
  const more = attributes({
    ...data,
    "aria-current": current && "true",
    style: depth > 0 && `--d:${Math.min(depth, 5)}`,
  });
  const name = news ? "row news" : "row";
  const says = html`${title(called)}${news && html`<span class="unseen"> (${news})</span>`}${
    small?.length || mark ? html`<small>${mark}${small?.map((one) => html`<span>${one}</span>`)}</small>` : null
  }${quote && html`<span class="quote">${quote}</span>`}`;
  const last = end || end === 0 ? html`<span class="m">${end}</span>` : null;
  // A link cannot stand in another one, so there the title is the link, and reaches over the row.
  return also
    ? html`<div class="${name} both"${more}>${sign}<a class="t" href="${href}">${says}</a><a class="also" href="${also.href}">${also.says}</a>${last}</div>`
    : html`<a class="${name}" href="${href}"${more}>${sign}<span class="t">${says}</span>${last}</a>`;
}

/** A line at the lower edge that says what was just done, and goes by itself. `act`: a link, or the way to undo it. */
export const toast = (says: string, act?: Piece): Html =>
  html`<div class="toast" role="status"><p>${title(says)}</p>${act}</div>`;

/** That line, if something was just done for which a screen has these words. */
export function saysDone(screen: Screen, did: Readonly<Record<string, string | ((about: string) => string)>>): Piece {
  const { what = "", about = "" } = justDone(screen) ?? {};
  const says = Object.hasOwn(did, what) && did[what];
  return says && toast(typeof says === "string" ? says : says(about));
}

/** The way on from the end of a list. */
export const more = (href: string, says: Piece): Html =>
  html`<a class="more" href="${href}">${says}${icon("next", 16)}</a>`;

/** A field for the words that one looks for. `kept` is what stays in the address with them. */
export function findField({
  to,
  says,
  value = "",
  kept = [],
  isAlone = false,
}: {
  to: string;
  says: string;
  value?: string | undefined;
  kept?: readonly (readonly [name: string, value: string])[];
  /** The screen is there for it, so one can begin to write at once. */
  isAlone?: boolean;
}): Html {
  const about = attributes({
    value,
    placeholder: says,
    "aria-label": says,
    "aria-keyshortcuts": "/",
    autofocus: isAlone,
  });
  const hidden = kept.map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`);
  return html`<form class="${isAlone ? "find large" : "find"}" method="get" action="${to}" role="search" data-soft>${hidden}${icon("find", isAlone ? 20 : 18)}<input type="search" name="q"${about} enterkeyhint="search" autocomplete="off" data-live></form>`;
}

/**
 * A form that sends something to `action`: what is in it, and `values` that nobody sees, with the token of the session.
 * Our script sends it and changes the screen where the answer differs, without loading it anew (ui/frame/turn.browser.ts).
 * One that `loads` has a screen for its answer that no other address has, as when a link is shown only once. One that is
 * used `again` adds a thing to a list, and stands there for the next one: when one has arrived it is empty, and whoever
 * sent it is in its first field (ui/frame/writing.browser.ts). One that takes back what somebody `writes` has those words
 * begun again in the field of that name, where they can be changed and sent.
 */
export function form(
  { viewer }: Pick<Screen, "viewer">,
  action: string,
  values: Readonly<Record<string, string | number | null | undefined>>,
  inner: Piece,
  {
    loads = false,
    again = false,
    writes,
  }: { loads?: boolean; again?: boolean; writes?: { draft: string; words: string } } = {},
): Html {
  const hidden = Object.entries({ csrf: viewer.csrf, ...values }).map(([name, value]) =>
    value === null || value === undefined ? null : html`<input type="hidden" name="${name}" value="${value}">`,
  );
  return html`<form method="post" action="${action}"${attributes({ "data-soft": !loads, "data-again": again, "data-writes": writes?.draft, "data-words": writes?.words })}>${hidden}${inner}</form>`;
}
