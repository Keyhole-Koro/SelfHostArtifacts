/** Which words somebody presses in the preview of a page. The screen knows by them where that is written (written-at.ts). */

export interface Pressed {
  /** The words there, with one space where the page shows one, or the address of a picture. */
  words: string;
  /** Which letter of them. */
  at: number;
  /** So often the page shows the same words before that place. */
  before: number;
}

/** A browser shows one space for any number of these. */
const SPACES = /[ \t\n\f\r]+/g;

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
