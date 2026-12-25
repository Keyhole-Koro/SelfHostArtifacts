/** The simple layout, and the arithmetic of boxes that it has in common with the others here. */
import type { Axis, Box, Divider, Placement, Rect } from "./engine.ts";
import { isPaper, type Papers, type Sheet } from "./state.ts";

/** The height of a paper's bar, as in papers.css. */
export const BAR = 40;
/** Around a paper, and between two parts of a room, for the line that the reader can drag. */
export const GAP = 6;
/** The least that a part of a room gets, while there is so much for each. */
const LEAST_WIDTH = 160;
const LEAST_HEIGHT = 110;

/**
 * The simple layout of a canvas. The parts of a room lie side by side or one above the other, whichever keeps them
 * closer to square, and share it by their weights: nothing changes its size unless the reader changes it.
 */
export function simpleLayout(papers: Papers, root: Sheet, width: number, height: number, rootBar: boolean): Placement {
  const boxes = new Map<string, Box>();
  const dividers: Divider[] = [];
  const place = (sheet: Sheet, { x, y, w, h }: Rect, bar: boolean): void => {
    const top = bar ? Math.min(BAR, h) : 0;
    const room = { x, y: y + top, w, h: h - top };
    const parts = papers.partsOf(sheet);
    const axis = axisFor(room);
    const [length, least] = axis === "x" ? [room.w, LEAST_WIDTH] : [room.h, LEAST_HEIGHT];
    const weights = parts.map((part) => part.weight);
    let at = 0;
    const rects = shares(Math.max(0, length - GAP * (parts.length - 1)), weights, least).map((share) => {
      const [from, to] = [Math.round(at), Math.round(at + share)];
      at += share + GAP;
      return axis === "x" ? { ...room, x: room.x + from, w: to - from } : { ...room, y: room.y + from, h: to - from };
    });
    const own = rects[parts.indexOf(sheet.content)]!;
    boxes.set(sheet.id, { x, y, w, h, bar, content: { ...own, x: own.x - x, y: own.y - y } });
    parts.forEach((part, index) => {
      const rect = rects[index]!;
      const next = rects[index + 1];
      if (next)
        dividers.push({
          parent: sheet.id,
          index,
          axis,
          ...(axis === "x"
            ? { ...rect, x: rect.x + rect.w, w: next.x - rect.x - rect.w }
            : { ...rect, y: rect.y + rect.h, h: next.y - rect.y - rect.h }),
        });
      if (isPaper(part)) place(part, rect, true);
    });
  };
  place(root, { x: 0, y: 0, w: width, h: height }, rootBar);
  return { boxes, dividers, labels: [], gone: [] };
}

/** How long each of several things gets that share `total` by weight, and get `least` while there is so much for each. */
export function shares(total: number, weights: number[], least: number): number[] {
  const parts = weights.map((weight) => ({ weight: weight > 0 ? weight : 1, atLeast: false }));
  const enough = least * parts.length <= total;
  for (;;) {
    const free = parts.filter((part) => !part.atLeast);
    const rest = total - least * (parts.length - free.length);
    const sum = free.reduce((all, { weight }) => all + weight, 0);
    const lengthOf = ({ weight, atLeast }: (typeof parts)[number]) => (atLeast ? least : (rest * weight) / sum);
    const tooShort = enough ? free.filter((part) => lengthOf(part) < least) : [];
    if (tooShort.length === 0) return parts.map(lengthOf);
    for (const part of tooShort) part.atLeast = true;
  }
}

/** Whether the parts of an empty room would lie side by side (x) or one above the other (y). */
export const axisFor = ({ w, h }: Pick<Rect, "w" | "h">): Axis => (w >= h * 0.9 ? "x" : "y");

/** The box of a floating paper as it fits on the desk: all of it shows, and there is something to read in it. */
export function clampBox({ x, y, w, h }: Rect, width: number, height: number): Rect {
  const [wide, high] = [Math.round(clamp(w, 240, width)), Math.round(clamp(h, 180, height))];
  return { x: Math.round(clamp(x, 0, width - wide)), y: Math.round(clamp(y, 0, height - high)), w: wide, h: high };
}
/** `value`, or the nearest that is neither below `least` nor above `most`: the latter comes first. */
export const clamp = (value: number, least: number, most: number): number => Math.min(Math.max(value, least), most);

/** A box that is measured from `by`, measured from where `by` is. */
export const shift = ({ x, y, w, h }: Rect, by: Pick<Rect, "x" | "y">): Rect => ({ x: x + by.x, y: y + by.y, w, h });

/** What two boxes have in common. */
export function meet(one: Rect, other: Rect): Rect {
  const [x, y] = [Math.max(one.x, other.x), Math.max(one.y, other.y)];
  const [right, bottom] = [Math.min(one.x + one.w, other.x + other.w), Math.min(one.y + one.h, other.y + other.h)];
  return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
}

/** Where a paper floats at first: a little to the right of where it was, and below. */
export const floatNear = ({ x, y, w, h }: Rect, width: number, height: number): Rect =>
  clampBox(
    {
      x: Math.min(x + 24, width - 420),
      y: Math.max(16, y + 24),
      w: Math.max(360, Math.min(w, width * 0.45)),
      h: Math.max(260, Math.min(h, height * 0.7)),
    },
    width,
    height,
  );
