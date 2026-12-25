/** What a layout says of a canvas, and what a layout with a memory of its own has to be told for that. */

/** A box, in CSS pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Whether things lie side by side (x) or one above the other (y). */
export type Axis = "x" | "y";

/** Where everything on a canvas goes, measured from the canvas's corner. Sheets are known by their ids. */
export interface Placement {
  /** A paper that is folded away has no box, unless there are papers in it that still show. */
  boxes: Map<string, Box>;
  dividers: Divider[];
  /** The tabs of the papers that are folded away. They lie along the canvas's left edge. */
  labels: { id: string; title: string; y: number; h: number }[];
  /** The papers that the engine has closed. */
  gone: string[];
}
export interface Box extends Rect {
  bar: boolean;
  /** What the sheet shows itself, measured from the box's corner. None when that is folded away, and so its bar. */
  content: Rect | null;
}
/** The line between two parts of the room of `parent`, which the reader can drag: that behind the part `index`. */
export interface Divider extends Rect {
  parent: string;
  index: number;
  axis: Axis;
}

/**
 * Lays out one canvas, and remembers what the reader has used there. It is told of everything that happens on the
 * canvas, in that order.
 *
 * The one engine that there is comes in a script of its own (paper-in-paper.browser.ts). Browsers keep a script for some
 * minutes, so after an update the papers' script can meet the engine of the version before, and an engine the papers'
 * script of the version before: nothing here can change its name or its meaning.
 */
export interface Engine {
  /** Only the papers' script of version 0.10 asks for it. */
  readonly kind: "pip";
  /** A sheet has come to the canvas. The first one is what the canvas is of, and has no parent. */
  add(id: string, parentId: string | null, beforeId: string | null, title: string): void;
  /** A paper has left the canvas or is closed, and with it all that is in it. */
  remove(id: string): void;
  move(id: string, parentId: string, beforeId: string | null): void;
  /** The reader uses a sheet. */
  focus(id: string): void;
  /** The reader wants to see a paper, which may be folded away. */
  reveal(id: string): void;
  title(id: string, title: string): void;
  layout(width: number, height: number, rootBar: boolean): Placement;
}

declare global {
  /** Set by the engine's script. */
  var PaperPip: { createEngine(): Engine } | undefined;
}
