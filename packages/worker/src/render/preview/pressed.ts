/** Which words somebody presses in the preview of a page. The screen knows by them where that is written (written-at.ts). */

export interface Pressed {
  /** The words there, with one space where the page shows one, or the address of a picture. */
  words: string;
  /** Which letter of them. */
  at: number;
  /** So often the page shows the same words before that place. */
  before: number;
}

/**
 * Where somebody is in a page, by the words there: the page, its text in the editor and its code show the same words,
 * each in its own way and at another height.
 */
export interface Place extends Pressed {
  /** So far below the upper edge of what is seen, in CSS pixels. Above it, if less than nothing. */
  above: number;
  /** Somebody writes behind the letter, where the words end, and not before it. */
  behind?: true;
}

/** A place that somebody else has told, if it is one. A page in its frame can tell whatever it likes. */
export function placeIn(told: unknown): Place | undefined {
  if (typeof told !== "object" || told === null) return undefined;
  const { words, at, before, above, behind } = told as Record<string, unknown>;
  if (typeof words !== "string" || !words || words.length > 2 * AROUND) return undefined;
  const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 1e6;
  if (!isCount(at) || !isCount(before) || typeof above !== "number" || !(Math.abs(above) < 1e5)) return undefined;
  return { words, at, before, above, ...(behind === true && { behind }) };
}

/** A browser shows one space for any number of these. */
export const SPACES = /[ \t\n\f\r]+/g;

/** A longer text is told by this much of it around the letter. */
const AROUND = 60;

/** The words around the letter at `at` in a text of the page. `texts` has all those that the page shows before it. */
export function pressedIn(text: string, at: number, texts: Iterable<string>): Pressed | undefined {
  const shown = text.replace(SPACES, " ");
  const [start, end] = [shown.length - shown.trimStart().length, shown.trimEnd().length];
  if (start >= end) return undefined;
  const letter = Math.max(start, Math.min(text.slice(0, at).replace(SPACES, " ").length, end - 1));
  const [from, to] = [Math.max(start, letter - AROUND), Math.min(end, letter + AROUND)];
  const words = shown.slice(from, to);
  let before = timesIn(shown.slice(0, from + words.length - 1), words);
  for (const one of texts) before += timesIn(one.replace(SPACES, " "), words);
  return { words, at: letter - from, before };
}

function timesIn(text: string, words: string): number {
  let n = 0;
  for (let i = text.indexOf(words); i >= 0; i = text.indexOf(words, i + 1)) n++;
  return n;
}

/** Where a text has the letter that is the `shown`th of what a browser shows of it. */
export function writtenIn(text: string, shown: number): number {
  let at = 0;
  for (let seen = 0; seen < shown && at < text.length; seen++) {
    SPACES.lastIndex = at;
    const spaces = SPACES.exec(text);
    at += spaces?.index === at ? spaces[0].length : 1;
  }
  SPACES.lastIndex = 0;
  return at;
}

/** Fewer letters than this are found by chance. A sign of Chinese or Japanese says more than one. */
export const SAYS_SOMETHING = /[\p{L}\p{N}]{4}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{2}/u;

/**
 * The longest part of the words that is among `shown`, all that a text shows, where that does not have them whole:
 * somebody has written in them since, or has not saved yet what they wrote. Undefined if no part of them says something.
 */
export function partShown<Words extends Pressed & { behind?: true }>(pressed: Words, shown: string): Words | undefined {
  const { words, at } = pressed;
  /** Where the first part of this length begins that is shown. A part of a part that is shown is shown too. */
  const partOf = (length: number): number => {
    for (let from = 0; from + length <= words.length; from++)
      if (shown.includes(words.slice(from, from + length))) return from;
    return -1;
  };
  let [from, length] = [-1, 0];
  for (let [least, most] = [1, words.length - 1]; least <= most; ) {
    const middle = (least + most) >> 1;
    const found = partOf(middle);
    if (found < 0) most = middle - 1;
    else [from, length, least] = [found, middle, middle + 1];
  }
  const part = words.slice(from, from + length);
  if (from < 0 || !SAYS_SOMETHING.test(part)) return undefined;
  const letter = Math.max(0, Math.min(at - from, length - 1));
  const { behind: _, ...rest } = pressed;
  const isBehind = at - from > letter || (at - from === letter && pressed.behind);
  return { ...rest, words: part, at: letter, before: 0, ...(isBehind && { behind: true }) } as Words;
}
