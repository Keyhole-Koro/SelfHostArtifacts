import { inspect } from "node:util";

/** How much of a text is shown on each side of the place that matters. */
const AROUND = 60;

/** A value as a failure shows it: never longer than one can take in. */
export function show(value: unknown, limit = 500): string {
  const text = inspect(value, { depth: 6, breakLength: 110, maxArrayLength: 30, maxStringLength: 200 });
  return text.length > limit ? `${text.slice(0, limit)}… (${text.length} characters)` : text;
}

/** A part of a text on one line, with … where it was cut. */
export function excerpt(text: string, from: number, to: number): string {
  const part = text.slice(Math.max(from, 0), to).replaceAll("\r", "\\r").replaceAll("\n", "\\n");
  return `${from > 0 ? "…" : ""}${part}${to < text.length ? "…" : ""}`;
}

/** Where a text, read from `start` on, parts from the expected one: what they share before, and how each goes on. */
export function parting(actual: string, expected: string, start = 0): string {
  let same = 0;
  while (same < expected.length && actual[start + same] === expected[same]) same++;
  const at = start + same;
  return [
    `  after         ${at === 0 ? "(the start)" : excerpt(actual.slice(0, at), at - AROUND, at)}`,
    `  expected      ${same === expected.length ? "(the end)" : excerpt(expected, same, same + 2 * AROUND).replace(/^…/, "")}`,
    `  but there is  ${at >= actual.length ? "(the end)" : excerpt(actual, at, at + 2 * AROUND).replace(/^…/, "")}`,
  ].join("\n");
}

/**
 * Where a text comes nearest to one it does not have: the place that shares the longest piece with it, so that a
 * changed attribute or a missing word is seen at once in a page of a hundred thousand characters.
 */
export function nearest(text: string, wanted: string): string {
  if (text.length <= 4 * AROUND) return `The whole text is:\n  ${excerpt(text, 0, text.length)}`;
  const piece = sharedPiece(text, wanted.slice(0, 300));
  if (piece.length < Math.min(4, wanted.length))
    return `Nothing in it comes near. It begins:\n  ${excerpt(text, 0, 4 * AROUND)}`;
  const start = piece.inText - piece.inWanted;
  return `The nearest is at ${piece.inText}:\n${start < 0 ? `  ${excerpt(text, 0, 2 * AROUND)}` : parting(text, wanted, start)}`;
}

/** The longest piece of `wanted` that is somewhere in `text`. If one of a length is there, so is a shorter one. */
function sharedPiece(text: string, wanted: string): { length: number; inWanted: number; inText: number } {
  let best = { length: 0, inWanted: 0, inText: 0 };
  let [low, high] = [1, wanted.length];
  while (low <= high) {
    const length = (low + high) >> 1;
    let inText = -1;
    let inWanted = 0;
    for (; inWanted + length <= wanted.length; inWanted++) {
      inText = text.indexOf(wanted.slice(inWanted, inWanted + length));
      if (inText >= 0) break;
    }
    if (inText < 0) high = length - 1;
    else {
      best = { length, inWanted, inText };
      low = length + 1;
    }
  }
  return best;
}

/** How far a pattern gets in a text that it does not match: its longest beginning that is there, and what follows. */
export function nearestMatch(text: string, pattern: RegExp): string {
  if (text.length <= 4 * AROUND) return `The whole text is:\n  ${excerpt(text, 0, text.length)}`;
  for (let end = pattern.source.length - 1; end > 0; end--) {
    const found = beginning(pattern, end)?.exec(text);
    if (!found?.[0]) continue;
    const at = found.index + found[0].length;
    return `It does as far as /${pattern.source.slice(0, end)}/, at ${found.index}:\n  after         ${excerpt(text.slice(0, at), at - AROUND, at)}\n  there is      ${excerpt(text, at, at + 2 * AROUND).replace(/^…/, "")}`;
  }
  return `Not even the beginning of the pattern is there. The text begins:\n  ${excerpt(text, 0, 4 * AROUND)}`;
}

/** The first `end` characters of a pattern; undefined where they are no pattern, as in the middle of a group. */
function beginning(pattern: RegExp, end: number): RegExp | undefined {
  try {
    return new RegExp(pattern.source.slice(0, end), pattern.flags.replace(/[gy]/g, ""));
  } catch {
    return undefined;
  }
}
