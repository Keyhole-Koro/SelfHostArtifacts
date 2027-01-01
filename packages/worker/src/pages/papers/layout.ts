/** The simple layout, and the arithmetic of boxes that it has in common with the others here. */
import type { Axis, Box, Divider, Placement, Rect } from "./engine.ts";
import { isPaper, type Paper, type Papers, type Sheet } from "./state.ts";

/** The height of a paper's bar, as in papers.css. */
export const BAR = 40;
/** Around a paper, and between two parts of a room, for the line that the reader can drag. */
export const GAP = 6;
/**
 * The least that a part of a room gets: a column of text that can still be read, some 40 letters of it. A room has as
 * many parts beside each other as get that.
 */
export const LEAST_WIDTH = 340;
const LEAST_HEIGHT = 110;
/** What the tabs of the folded papers take of a canvas's left edge (papers.css draws them 26 wide), */
export const TABS = 26 + GAP;
/** how far they are from each other and from the ends of that edge, */
const BETWEEN = 4;
/** and how long one is: its name is written along it. */
const [SHORTEST_TAB, LONGEST_TAB, LETTER] = [56, 168, 8];

/**
 * The simple layout of a canvas. The parts of a room lie side by side or one above the other, whichever keeps them
 * closer to square, and share it by their weights: nothing changes its size unless the reader changes it.
 *
 * Where a room has no place for all of its papers at their least size, those that were used longest ago are folded
 * away, with what is in them: each has a tab at the canvas's left edge, which brings it back. What the sheet shows
 * itself stays, and so does the paper that was used last, however small the room is.
 */
export function simpleLayout(papers: Papers, root: Sheet, width: number, height: number, rootBar: boolean): Placement {
  const all = layOut(papers, root, width, height, rootBar, 0);
  // The tabs need the edge that the page has had until now: everything moves over, and what has no room then is folded too.
  return all.labels.length > 0 ? layOut(papers, root, width, height, rootBar, TABS) : all;
}

function layOut(papers: Papers, root: Sheet, width: number, height: number, rootBar: boolean, tabs: number): Placement {
  const boxes = new Map<string, Box>();
  const dividers: Divider[] = [];
  const folded: Paper[] = [];
  const place = (sheet: Sheet, { x, y, w, h }: Rect, bar: boolean): void => {
    const top = bar ? Math.min(BAR, h) : 0;
    const edge = sheet === root ? Math.min(tabs, w) : 0;
    const room = { x: x + edge, y: y + top, w: w - edge, h: h - top };
    const axis = axisFor(room);
    const [length, least] = axis === "x" ? [room.w, LEAST_WIDTH] : [room.h, LEAST_HEIGHT];
    const away = withoutRoom(papers.inRoom(sheet), length, least);
    folded.push(...away);
    const parts = papers.partsOf(sheet).filter((part) => !away.includes(part as Paper));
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
  const from = rootBar ? Math.min(BAR, height) : 0;
  return { boxes, dividers, labels: tabsOf(folded, from, height), gone: [] };
}

/** The papers of a room that have no place in it: all but those that were used last, as many as there is room for. */
function withoutRoom(inRoom: readonly Paper[], length: number, least: number): Paper[] {
  const places = Math.max(1, Math.floor((length + GAP) / (least + GAP)) - 1);
  const lastUsed = [...inRoom].sort((one, other) => other.touched - one.touched).slice(0, places);
  return inRoom.filter((paper) => !lastUsed.includes(paper));
}

/** The tabs of these papers, under each other from `top` on. They are shorter where there are too many for the edge. */
function tabsOf(folded: readonly Paper[], top: number, height: number): Placement["labels"] {
  const most = (height - top - BETWEEN) / Math.max(1, folded.length) - BETWEEN;
  let y = top + BETWEEN;
  return folded.map(({ id, title }) => {
    const h = Math.max(0, Math.min(clamp([...title].length * LETTER + 24, SHORTEST_TAB, LONGEST_TAB), most));
    const label = { id, title, y: Math.round(y), h: Math.round(h) };
    y += h + BETWEEN;
    return label;
  });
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
