/** Where the source of a page has the words that somebody has pressed in its preview. */
import { textsIn } from "./html.ts";
import { type Pressed, pressedIn, SAYS_SOMETHING } from "./pressed.ts";

/** From where to where the words stand, and where the letter is. */
export interface Place {
  from: number;
  to: number;
  at: number;
}

/**
 * Where that is written. What a script has put into the page stands somewhere in the source too, more often than not:
 * then it is the place that has the most of the words around the letter. Undefined if there is none that says something.
 */
export function writtenAt(source: string, { words, at, before }: Pressed): Place | undefined {
  let last: Place | undefined;
  let left = before;
  for (const [from, to] of textsIn(source)) {
    const shown = shownOf(source, from, to);
    for (let i = shown.text.indexOf(words); i >= 0; i = shown.text.indexOf(words, i + 1)) {
      last = { from: shown.at[i]!, to: shown.at[i + words.length]!, at: shown.at[i + at]! };
      if (!left--) return last;
    }
  }
  return last ?? mostOf(source, words, at);
}

/**
 * The other way round: the words that the page shows of what is written at `at`. Between two texts, in a tag or in a
 * script, those are the words that come next.
 */
export function pressedAt(source: string, at: number): Pressed | undefined {
  const before: string[] = [];
  for (const [from, to] of textsIn(source)) {
    const shown = shownOf(source, from, to);
    if (to > at && shown.text.trim()) {
      const letter = shown.at.findIndex((place) => place >= at);
      return pressedIn(shown.text, Math.max(0, letter), before);
    }
    before.push(shown.text);
  }
  return undefined;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
const SIGN = /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));|[ \t\n\f\r]+/gi;

/** A text of the source as the page shows it, with the place of each letter, and with that of its end. */
function shownOf(source: string, from: number, to: number): { text: string; at: number[] } {
  let text = "";
  const at: number[] = [];
  const add = (says: string, place: number, step: 0 | 1) => {
    for (let i = 0; i < says.length; i++) at.push(place + i * step);
    text += says;
  };
  let done = from;
  for (const { 0: all, 1: decimal, 2: hex, 3: name, index } of source.slice(from, to).matchAll(SIGN)) {
    add(source.slice(done, from + index), done, 1);
    add(name ? NAMED[name.toLowerCase()]! : numbered(decimal, hex), from + index, 0);
    done = from + index + all.length;
  }
  add(source.slice(done, to), done, 1);
  at.push(to);
  return { text, at };
}

/** The sign with a number. What has none is a space between words. */
function numbered(decimal: string | undefined, hex: string | undefined): string {
  if (!decimal && !hex) return " ";
  const code = decimal ? Number(decimal) : Number.parseInt(hex!, 16);
  return code <= 0x10_ffff ? String.fromCodePoint(code) : "\ufffd";
}

function mostOf(source: string, words: string, letter: number): Place | undefined {
  const has = (from: number, to: number) => source.includes(words.slice(from, to));
  let [from, to] = [letter, letter + 1];
  while (to < words.length && has(from, to + 1)) to++;
  while (from > 0 && has(from - 1, to)) from--;
  const found = words.slice(from, to);
  if (found !== words && !SAYS_SOMETHING.test(found)) return undefined;
  const start = source.indexOf(found);
  return start < 0 ? undefined : { from: start, to: start + found.length, at: start + letter - from };
}
