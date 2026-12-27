/**
 * How the conversations that work on an issue are shown (work.ts reads them): as a mark in the rows of the lists and on
 * the cards of the board, and all of them on the issue itself, each with the way into its Deck.
 *
 * Both stand in an element of their own, which is there when it says nothing too: conversations change with every turn,
 * and a screen that stays open puts only these anew then (screens/work.ts, ui/frame/marks.browser.ts).
 */
import { type IssueState, type IssueWork, isClosed } from "@rolltop/shared";
import { attributes, type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { time, title } from "../ui/parts.ts";
import type { Screen } from "../ui/screen.ts";
import { type DeckRow, startUrl } from "./work.ts";
import { WORK_WORDS } from "./work-words.ts";

type Words = Pick<Screen, "lang" | "clock">;

/** How a conversation stands, as the style knows it: when nothing is heard of it, nobody knows what it does. */
const standing = ({ state, stale }: IssueWork): string => (stale ? "stale" : state);

/**
 * What a row says of the conversations on its issue: the one that needs the reader most, which is the first, and how many
 * others there are. It is no link, as the row is one.
 *
 * Of one that has gone silent it says so after the computer's name, apart by a dot. On a card there is no room for both in
 * a line: what is said goes under the name then, as a whole (`.said`), and the dot is not seen there (issue.css).
 */
export function workMark(work: readonly IssueWork[], { lang, clock }: Words): Piece {
  const [first, ...others] = work;
  if (!first) return null;
  const t = WORK_WORDS[lang];
  const light = html`<i aria-hidden="true"></i>`;
  // The number stays with the last word of the mark: alone on a line it would say nothing.
  const more = others.length > 0 && html`\u00a0<span class="n">${t.more(others.length)}</span>`;
  const says = first.stale
    ? html`<span class="who">${light}${first.computer}</span><span class="said"><span class="dot"> · </span>${t.silent(time(first.updated_at, clock))}${more}</span>`
    : html`${light}${t.mark[first.state](first.computer)}${more}`;
  const all =
    others.length > 0 &&
    work.map((one) => (one.stale ? t.saysSilent(one.computer) : t.says[one.state](one.computer))).join("\n");
  return html`<span class="at-work ${standing(first)}"${attributes({ title: all })}>${says}</span>`;
}

/**
 * The place of that mark in a row of an issue. One that is closed has none: what was done there is done. `hue` is that of
 * the issue's project, where the row stands among those of other projects and nothing around it has that colour: the
 * light of a conversation that works is in it, and no other light.
 */
export const markPlace = (
  key: string,
  state: IssueState,
  work: readonly IssueWork[],
  words: Words,
  hue?: number,
): Piece =>
  !isClosed(state) &&
  html`<span class="marks" data-mark="${key}"${attributes({ style: hue !== undefined && `--h:${hue}` })}>${workMark(work, words)}</span>`;

/** What leaves the site for a Deck says nothing of where it comes from: a Deck inside a network is not told the issue's address. */
const OUT = attributes({ target: "_blank", rel: "noopener noreferrer" });

/**
 * All conversations on an issue, and for the owner the way to begin one in the Deck of a computer (`decks`; none for whoever
 * is not the owner, and none on an issue that is closed). Nothing where there is neither.
 */
export function workPart(
  key: string,
  state: IssueState,
  work: readonly IssueWork[],
  decks: readonly DeckRow[],
  words: Words,
): Piece {
  const t = WORK_WORDS[words.lang];
  const begin = isClosed(state) ? [] : decks;
  if (!work.length) return begin.length > 0 && html`<p class="start">${start(key, begin, words, false)}</p>`;
  return html`<div class="part"><h3>${t.heading}</h3><div class="rows">${work.map((one) => conversation(one, words))}</div>${start(key, begin, words, true)}</div>`;
}

/** The place of all that on the screen of the issue `key`, or beside a list. */
export const workPlace = (key: string, inner: Piece): Html =>
  html`<div class="work-all" data-mark-all="${key}">${inner}</div>`;

/**
 * One conversation: what it is called, where it runs, and how it stands since when. With the address of its Deck it is the
 * way into it, as long as it is heard of. Whoever is not told what it is called (work.ts) reads the computer in its place.
 */
function conversation(one: IssueWork, { lang, clock }: Words): Html {
  const t = WORK_WORDS[lang];
  const isTold = one.session !== "";
  const called = one.name || (isTold ? t.unnamed(one.computer) : one.computer);
  const where = [one.name && one.computer, one.agent, one.branch].filter(Boolean);
  const stands = one.stale
    ? t.silentSince(time(one.updated_at, clock))
    : t.since(t.state[one.state], time(one.state_since, clock));
  const says = html`<span class="t">${title(called)}${
    where.length > 0 && html`<small>${where.map((word) => html`<span>${word}</span>`)}</small>`
  }<small><span class="at-work ${standing(one)}"><i aria-hidden="true"></i>${stands}</span></small></span>`;
  // Of one that has gone silent, the computer sleeps or the Deck does not run: the way into it would lead nowhere.
  return one.url && !one.stale
    ? html`<a class="row" href="${one.url}"${OUT} title="${t.opens}"><span class="ic">${icon("out", 18)}</span>${says}</a>`
    : html`<div class="row"><span class="ic">${icon("chat", 18)}</span>${says}</div>`;
}

/** The way to begin a conversation on the issue: in the one Deck that there is, or in that of a computer to choose. */
function start(key: string, decks: readonly DeckRow[], { lang }: Words, quiet: boolean): Piece {
  const [first, ...others] = decks;
  if (!first) return null;
  const t = WORK_WORDS[lang];
  const look = quiet ? "more" : "btn";
  const says = quiet ? t.another : t.start;
  // The one computer is not chosen, so it is not read on the way: whoever points at the link, or hears it, is told which
  // it is and where its Deck is, as the menu of several says of each.
  if (!others.length)
    return html`<a class="${look}" href="${startUrl(first.deck, key)}"${OUT} title="${first.name} · ${hostOf(first.deck)}">${says}${icon("out", 16)}</a>`;
  return html`<details class="menu" data-menu><summary class="${look}">${says}${icon("down", 16)}</summary><div class="pop"><h3>${t.where}</h3>${decks.map(
    ({ name, deck }) =>
      html`<a class="row" href="${startUrl(deck, key)}"${OUT}><span class="ic">${icon("computer", 18)}</span><span class="t">${title(name)}<small><span>${hostOf(deck)}</span></small></span></a>`,
  )}</div></details>`;
}

const hostOf = (deck: string): string => URL.parse(deck)?.host ?? deck;
