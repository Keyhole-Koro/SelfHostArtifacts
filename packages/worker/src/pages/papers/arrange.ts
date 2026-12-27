/** Where everything goes on the desk: its canvases, one above the other, and what lies on each. */
import type { Axis, Rect } from "./engine.ts";
import { axisFor, BAR, clampBox, GAP, meet, shift, simpleLayout } from "./layout.ts";
import { type Canvas, isIn, isPaper, type Paper, type Papers, type Place, type Sheet } from "./state.ts";

/** Boxes are measured from the desk's corner. What has a higher layer covers what has a lower one. */
export interface Arrangement {
  /** A paper that is not among them is folded away. */
  sheets: Map<Sheet, Placed>;
  lines: { sheet: Sheet; index: number; axis: Axis; box: Rect; layer: number }[];
  /** For the papers that are folded away. */
  tabs: Mark[];
  /** For the floating papers: what they are sized by. */
  corners: Mark[];
}
export interface Placed {
  canvas: Canvas;
  layer: number;
  box: Rect;
  /** One without a bar only has papers in it that show: what it shows itself is folded away. */
  bar: boolean;
  /** What the sheet shows itself, measured from the corner of its box. */
  content?: Rect;
  /** All of the box below the bar, as far as it shows. */
  room: Rect;
}
interface Mark {
  paper: Paper;
  box: Rect;
  layer: number;
}
export const nothing = (): Arrangement => ({ sheets: new Map(), lines: [], tabs: [], corners: [] });
/** What a sheet shows itself, measured from the desk's corner. */
export const contentOf = ({ box, content }: Placed): Rect | undefined => content && shift(content, box);

/** What a finger can press of a tab, and of a corner. Less is drawn of both. */
const TAB = 36;
const CORNER = 28;

/**
 * Where there is no room for two things beside each other, each paper covers the desk, and the last one touched is on
 * top. With `showsPage` nothing covers the page.
 */
export function stack(papers: Papers, width: number, height: number, showsPage = false): Arrangement {
  const all = nothing();
  const box = { x: 0, y: 0, w: width, h: height };
  const content = { ...box, y: BAR, h: Math.max(0, height - BAR) };
  const canvas = papers.canvasOf(papers.page);
  all.sheets.set(papers.page, { canvas, layer: 10, box, bar: false, content: box, room: box });
  if (showsPage) return all;
  for (const [below, paper] of papers.all.sort((a, b) => a.touched - b.touched).entries())
    all.sheets.set(paper, { canvas, layer: 11 + below, box, bar: true, content, room: content });
  return all;
}

/** Lays out all that is open. A paper that an engine closes for want of room is closed here too. */
export function arrange(papers: Papers, width: number, height: number): Arrangement {
  const all = nothing();
  const gone = papers.canvases.flatMap((canvas, below) => {
    const floating = isPaper(canvas.root);
    // A floating paper stays on a desk that gets smaller.
    canvas.box = floating ? clampBox(canvas.box, width, height) : { x: 0, y: 0, w: width, h: height };
    return layOut(papers, canvas, floating ? 900 + 100 * below : 10, all);
  });
  if (gone.length > 0) {
    for (const paper of gone) if (papers.has(paper)) papers.closeFolded(paper);
    return arrange(papers, width, height);
  }
  return all;
}

/** Adds to `all` what lies on a canvas, from the layer `lowest` upwards. Returns the papers that its engine has closed. */
function layOut(papers: Papers, canvas: Canvas, lowest: number, all: Arrangement): Paper[] {
  const { root, box: on, engine } = canvas;
  const { boxes, dividers, labels, gone } = engine
    ? engine.layout(on.w, on.h, isPaper(root))
    : simpleLayout(papers, root, on.w, on.h, isPaper(root));
  /** Places a sheet, and what lies on it. `below` is the room that it lies in itself: a little of that shows around it. */
  const place = (sheet: Sheet, layer: number, below?: Rect): void => {
    const found = boxes.get(sheet.id);
    if (!found) return;
    const { bar, content, ...rect } = found;
    const given = shift(rect, on);
    const box = below ? meet(given, inside(below)) : given;
    const top = bar ? BAR : 0;
    const room = meet({ ...box, y: box.y + top, h: box.h - top }, on);
    const shown = content ? shift(meet(shift(content, given), room), { x: -box.x, y: -box.y }) : undefined;
    all.sheets.set(sheet, { canvas, layer, box, bar, content: shown, room });
    for (const paper of papers.inRoom(sheet)) place(paper, layer + 2, room);
  };
  place(root, lowest);
  for (const { parent, index, axis, ...rect } of dividers) {
    const sheet = papers.get(parent);
    const placed = sheet && all.sheets.get(sheet);
    if (!placed) continue;
    // Above the papers that stand in the rooms of this canvas: for a finger a line is wider than the gap that it lies
    // in, and reaches over the edges of what it parts (papers.css).
    all.lines.push({ sheet, index, axis, box: meet(shift(rect, on), placed.room), layer: lowest + 80 });
  }
  for (const { id, y, h } of labels) {
    const paper = papers.get(id);
    if (isPaper(paper)) all.tabs.push({ paper, box: shift({ x: 0, y, w: TAB, h }, on), layer: lowest + 90 });
  }
  if (isPaper(root)) {
    const box = { x: on.x + on.w - CORNER, y: on.y + on.h - CORNER, w: CORNER, h: CORNER };
    all.corners.push({ paper: root, box, layer: lowest + 95 });
  }
  return gone.map((id) => papers.get(id)).filter(isPaper);
}
const inside = ({ x, y, w, h }: Rect): Rect => ({ x: x + GAP, y: y + GAP, w: w - 2 * GAP, h: h - 2 * GAP });

/** Where something goes that is let go: its place, and what the reader sees of that, a line in a room. */
export interface Drop {
  place: Place;
  room: Rect;
  line: Rect;
}

/**
 * Where a link, or the paper `dragged`, goes when it is let go at a point of the desk: into the topmost room there, in
 * front of the first thing in it whose middle the point has not passed.
 */
export function dropAt(
  papers: Papers,
  { sheets }: Arrangement,
  x: number,
  y: number,
  dragged?: Paper,
): Drop | undefined {
  const under = [...sheets].filter(
    ([sheet, { room }]) =>
      x >= room.x && x <= room.x + room.w && y >= room.y && y <= room.y + room.h && !(dragged && isIn(sheet, dragged)),
  );
  const top = under.sort(([, a], [, b]) => b.layer - a.layer)[0];
  if (!top) return undefined;
  const [sheet, placed] = top;
  const { canvas, room } = placed;
  const content = contentOf(placed) ?? room;
  // An engine has no places in front of what the sheet shows itself: there only the papers count.
  const parts = (canvas.engine ? papers.inRoom(sheet) : papers.partsOf(sheet)).flatMap((part) => {
    const box = isPaper(part) ? sheets.get(part)?.box : content;
    return box && part !== dragged ? [{ part, box }] : [];
  });
  const paper = parts.find(({ part }) => isPaper(part))?.box;
  const axis = paper ? (Math.abs(paper.x - content.x) >= Math.abs(paper.y - content.y) ? "x" : "y") : axisFor(room);
  const at = parts.findIndex(({ box }) => (axis === "x" ? x <= box.x + box.w / 2 : y <= box.y + box.h / 2));
  const behind = at < 0 ? [] : parts.slice(at);
  const place = {
    parent: sheet,
    next: behind.map(({ part }) => part).find(isPaper),
    before: behind.some(({ part }) => part === sheet.content),
  };
  const end = axis === "x" ? { ...room, x: room.x + room.w - 3 } : { ...room, y: room.y + room.h - 3 };
  const next = behind[0]?.box ?? end;
  const line =
    axis === "x"
      ? { x: Math.max(room.x + 2, next.x - 3), y: next.y + 8, w: 4, h: next.h - 16 }
      : { x: next.x + 8, y: Math.max(room.y + 2, next.y - 3), w: next.w - 16, h: 4 };
  return { place, room, line };
}
