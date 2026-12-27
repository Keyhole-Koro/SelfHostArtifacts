/**
 * The words that the reader has looked for, when the search has led to this page: the page opens where they stand, and
 * shows them. Where there are several words, that is the first place at which most of them stand together, as in the
 * excerpt of the search. Nothing of the page is changed for it (the browser paints over the words), and it lasts for a
 * while, or until the reader presses something or a key: they are shown, and not marked.
 */
import { hear } from "../frame/line.browser.ts";
import { scrollerOf } from "./lines.browser.ts";
import { type Line, offsetOf, read } from "./marks.browser.ts";

const NAME = "artifact-found";
/** Over the page's own ground and under its own ink, as a marked passage is: the page may be light or dark. */
const STYLE = `::highlight(${NAME}){background-color:rgba(255,138,36,.45)}`;
/** So long the words are shown, */
const SHOWN = 8_000;
/** so many letters apart they still stand together, */
const NEAR = 200;
/** so many places are looked at, */
const PLACES = 2_000;
/** and so far down the window the first of them comes to stand, as a share of its height. */
const DOWN = 0.3;

/** A place in the line that has one of the words. */
interface Place {
  from: number;
  to: number;
  word: number;
}

/** The places that a reader can see, in their order. A word that is a part of another one counts as the longer one. */
function placesOf({ text, pieces }: Line, words: readonly string[]): Place[] {
  const longest = [...words].sort((a, b) => b.length - a.length);
  const inPattern = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const small = longest.map((word) => word.toLowerCase());
  const places: Place[] = [];
  for (const { 0: found, index: from } of text.matchAll(new RegExp(longest.map(inPattern).join("|"), "gi"))) {
    if (places.length === PLACES) break;
    const piece = pieces.findLast(({ start, length }) => start <= from && length > 0);
    if (!piece?.node.parentElement?.checkVisibility()) continue;
    places.push({ from, to: from + found.length, word: Math.max(0, small.indexOf(found.toLowerCase())) });
  }
  return places;
}

/** Those of the first stretch of the line in which most of the words stand. */
function together(places: readonly Place[]): Place[] {
  let [best, most] = [0, 0];
  const within = (first: number) => places.slice(first).filter(({ to }) => to <= places[first]!.from + NEAR);
  for (const first of places.keys()) {
    const count = new Set(within(first).map(({ word }) => word)).size;
    if (count > most) [best, most] = [first, count];
  }
  return most ? within(best) : [];
}

function rangeOf({ pieces }: Line, { from, to }: Place): Range {
  const at = (index: number) => pieces.findLast(({ start, length }) => start <= index && length > 0)!;
  const [first, last] = [at(from), at(to - 1)];
  const range = new Range();
  range.setStart(first.node, offsetOf(first, from));
  range.setEnd(last.node, offsetOf(last, to - 1) + 1);
  return range;
}

/** Scrolls what the words are in, box by box, until they are where the eyes rest. Not where they are in sight already. */
function bring(range: Range): void {
  const { top, bottom } = range.getBoundingClientRect();
  if (top >= 0 && bottom <= innerHeight * 0.8) return;
  let left = top - innerHeight * DOWN;
  for (let box = scrollerOf(range.startContainer.parentElement!); box instanceof Element; box = scrollerOf(box)) {
    const before = box.scrollTop;
    box.scrollBy({ top: left, behavior: "instant" });
    left -= box.scrollTop - before;
  }
  scrollBy({ top: left, behavior: "instant" });
}

export function showFound(): void {
  /** What is shown, until `over`. */
  let words: string[] = [];
  let over: AbortController | undefined;
  let isDone = false;

  const show = (): Range | undefined => {
    const line = read();
    const ranges = together(placesOf(line, words)).map((place) => rangeOf(line, place));
    if (ranges.length > 0) CSS.highlights?.set(NAME, new Highlight(...ranges));
    return ranges[0];
  };
  const end = () => {
    isDone = true;
    over?.abort();
    CSS.highlights?.delete(NAME);
  };

  hear("artifact:find", (message) => {
    if (isDone || over || !Array.isArray(message["words"])) return;
    const asked = message["words"].filter((word): word is string => typeof word === "string");
    words = asked.filter((word) => word.length > 0 && word.length <= 200).slice(0, 8);
    const first = words.length > 0 ? show() : undefined;
    if (!first) return;
    bring(first);
    over = new AbortController();
    const style = document.createElement("style");
    style.textContent = STYLE;
    document.head.append(style);
    for (const sign of ["pointerdown", "keydown"])
      window.addEventListener(sign, end, { capture: true, passive: true, signal: over.signal });
    setTimeout(end, SHOWN);
  });
  // The marks of the passages are made anew then (marks.browser.ts): the words are in other pieces of text.
  hear("artifact:highlight", () => {
    if (over && !isDone) show();
  });
}
