/** Where everything goes in the frame's area: its canvases, one above the other, and what lies on each. */
import type { Axis, Rect } from "./engine.ts";
import { axisFor, BAR, clampBox, shift, simpleLayout } from "./layout.ts";
import { type Canvas, depthIn, isIn, isPaper, type Paper, type Papers, type Place, type Sheet } from "./state.ts";

/** Boxes are measured from the area's corner. What has a higher layer covers what has a lower one. */
export interface Arrangement {
  /** A paper that is not among them is folded away. */
  sheets: Map<Sheet, Placed>;
  lines: { sheet: Sheet; index: number; axis: Axis; box: Rect; layer: number }[];
  /** For the papers that are folded away. */
  tabs: Mark[];
  /** For the floating papers: what they are sized by. */
  corners: Mark[];
  /** How far papers reach into the page from its right side, where it has a button of its own. */
  cover: number;
}
export interface Placed {
  canvas: Canvas;
  layer: number;
  box: Rect;
  /** One without a bar only has papers in it that show: what it shows itself is folded away. */
  bar: boolean;
  /** What the sheet shows itself, measured from the corner of its box. */
  content?: Rect;
  /** All of the box below the bar, as far as the canvas shows it. */
  room: Rect;
}
interface Mark {
  paper: Paper;
  box: Rect;
  layer: number;
}
/** On a narrow screen nothing is arranged. */
export const nothing = (): Arrangement => ({ sheets: new Map(), lines: [], tabs: [], corners: [], cover: 0 });
/** What a sheet shows itself, measured from the area's corner. */
export const contentOf = ({ box, content }: Placed): Rect | undefined => content && shift(content, box);

const TAB = 22;
const CORNER = 16;
/** The place of the page's button, "Comment on the selection", is no larger than this. */
const BUTTON = { w: 280, h: 64 };

/** Lays out all that is open. A paper that an engine closes for want of room is closed here too. */
export function arrange(papers: Papers, width: number, height: number): Arrangement {
  const all = nothing();
  const gone = papers.canvases.flatMap((canvas, below) => {
    const floating = isPaper(canvas.root);
    // A floating paper stays in an area that gets smaller.
    canvas.box = floating ? clampBox(canvas.box, width, height) : { x: 0, y: 0, w: width, h: height };
    return layOut(papers, canvas, floating ? 900 + 100 * below : 10, all);
  });
  if (gone.length > 0) {
    for (const paper of gone) if (papers.has(paper)) papers.closeFolded(paper);
    return arrange(papers, width, height);
  }
  const page = all.sheets.get(papers.page);
  const shown = page && contentOf(page);
  let right = shown ? shown.x + shown.w : width;
  for (const { root, box } of papers.canvases)
    if (isPaper(root) && box.y < BUTTON.h && box.x < right && box.x + box.w > right - BUTTON.w) right = box.x;
  return { ...all, cover: Math.max(0, width - right) };
}

/** Adds to `all` what lies on a canvas, from the layer `lowest` upwards. Returns the papers that its engine has closed. */
function layOut(papers: Papers, canvas: Canvas, lowest: number, all: Arrangement): Paper[] {
  const { root, box: on, engine } = canvas;
  const { boxes, dividers, labels, gone } = engine
    ? engine.layout(on.w, on.h, isPaper(root))
    : simpleLayout(papers, root, on.w, on.h, isPaper(root));
  const layerOf = (sheet: Sheet) => lowest + 2 * depthIn(root, sheet);
  for (const [id, { bar, content, ...rect }] of boxes) {
    const sheet = papers.get(id);
    if (!sheet) continue;
    const box = shift(rect, on);
    const top = Math.max(on.y, box.y + (bar ? BAR : 0));
    const room = { ...box, y: top, h: Math.max(0, Math.min(box.y + box.h, on.y + on.h) - top) };
    all.sheets.set(sheet, { canvas, layer: layerOf(sheet), box, bar, content: content ?? undefined, room });
  }
  for (const { parent, index, axis, ...rect } of dividers) {
    const sheet = papers.get(parent);
    if (sheet) all.lines.push({ sheet, index, axis, box: shift(rect, on), layer: layerOf(sheet) + 1 });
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

/** Where something goes that is let go: its place, and what the reader sees of that, a line in a room. */
export interface Drop {
  place: Place;
  room: Rect;
  line: Rect;
}

/**
 * Where a link, or the paper `dragged`, goes when it is let go at a point of the area: into the topmost room there, in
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
