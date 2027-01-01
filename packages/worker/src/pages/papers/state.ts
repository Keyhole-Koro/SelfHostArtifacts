/**
 * What is open: the papers in the page, and the papers in those. Each lies on a canvas, the page's own or that of the
 * floating paper that it is in. What opens, closes, moves, is renamed or touched goes through `Papers` and nothing else,
 * for the engine of a canvas has to hear of it. Weights, boxes and sources are set by whoever finds them out. Where
 * things are seen is not known here: that is for arrange.ts.
 */
import type { Engine, Rect } from "./engine.ts";
import { fileName, type Item, type Source, sameItem } from "./items.ts";
import type { SavedPaper } from "./saved.ts";

/** A page can go on opening papers for as long as somebody clicks in it. */
export const MOST_PAPERS = 30;
/** So many papers can be in each other. */
export const DEEPEST = 8;
/** Blue, green, orange, violet, red, olive, pink, teal: each far from the one before it. */
const HUES = [250, 150, 60, 300, 25, 115, 350, 195];

/** One of the things that share a sheet's room. */
export interface Part {
  /** How much of the room it gets in the simple layout, measured against the others. */
  weight: number;
}

/** The page in the viewer, or a paper. */
export interface Sheet {
  readonly id: string;
  title: string;
  /** What it shows itself, for which the papers in it leave some of its room. */
  readonly content: Part;
  /** The papers in it, in their order. One that floats keeps its place among them. */
  readonly children: Paper[];
  /** The page whose files it shows, as soon as that is known. */
  source?: Source;
  /** PDFs that were open in it the last time. They wait for their page to open, and to say where its files are. */
  waiting: SavedPaper[];
}

export interface Paper extends Sheet, Part {
  readonly item: Item;
  /** The colour that tells it from the others. */
  readonly hue: number;
  parent: Sheet;
  /** Whether it goes before what its parent shows itself, so to the left of that or above it. */
  before: boolean;
  /** Where it has floated the last time. */
  floated?: Rect;
  /** When it was touched, counted in touches. */
  touched: number;
}
export const isPaper = (one: Sheet | Part | undefined): one is Paper => one !== undefined && "parent" in one;

/** The place of a paper: in which sheet, in front of which of the papers there (else behind all), and `before` or not. */
export interface Place {
  parent: Sheet;
  next?: Paper;
  before?: boolean;
}

/** What is laid out as one: the page, or a floating paper, with everything in it that does not float itself. */
export interface Canvas {
  readonly root: Sheet;
  /** Where it lies on the desk. The page's canvas is all of that. */
  box: Rect;
  /** None: the simple layout, which goes by the papers alone. */
  engine?: Engine;
}

export class Papers {
  readonly page: Sheet;
  /** The page's canvas, and above it those of the floating papers, the topmost last. */
  canvases: Canvas[];
  /** The paper that was touched last, if that was not the page itself, and for as long as it is open. */
  focused?: Paper;
  readonly #open = new Map<string, Sheet>();
  #opened = 0;
  #touches = 0;
  #makeEngine: () => Engine | undefined = () => undefined;

  constructor(title: string, source: Source) {
    this.page = { id: "root", title, content: { weight: 1.2 }, children: [], source, waiting: [] };
    this.canvases = [{ root: this.page, box: { x: 0, y: 0, w: 0, h: 0 } }];
    this.#open.set(this.page.id, this.page);
  }

  /** The page, and the papers in the order in which they were opened. */
  get sheets(): Sheet[] {
    return [...this.#open.values()];
  }
  /** The papers alone. */
  get all(): Paper[] {
    return this.sheets.filter(isPaper);
  }
  get lastUsed(): Paper | undefined {
    return this.all.sort((one, other) => other.touched - one.touched)[0];
  }
  get(id: string): Sheet | undefined {
    return this.#open.get(id);
  }
  has(sheet: Sheet): boolean {
    return this.#open.has(sheet.id);
  }
  /** Whether no more papers can be opened in a sheet. */
  isFull(sheet: Sheet): boolean {
    return this.all.length >= MOST_PAPERS || depthIn(this.page, sheet) >= DEEPEST;
  }
  isFloating(paper: Paper): boolean {
    return this.canvases.some(({ root }) => root === paper);
  }
  canvasOf(sheet: Sheet): Canvas {
    const own = this.canvases.find(({ root }) => root === sheet);
    return own ?? (isPaper(sheet) ? this.canvasOf(sheet.parent) : this.canvases[0]!);
  }
  /** The papers in a sheet's room: those of its children that do not float. */
  inRoom(sheet: Sheet): Paper[] {
    return sheet.children.filter((paper) => !this.isFloating(paper));
  }
  /** What shares a sheet's room in the simple layout, in the order in which it is shown. */
  partsOf(sheet: Sheet): Part[] {
    const papers = this.inRoom(sheet);
    return [...papers.filter((paper) => paper.before), sheet.content, ...papers.filter((paper) => !paper.before)];
  }
  /** The paper in `parent` that shows `item`. */
  find(parent: Sheet, item: Item): Paper | undefined {
    return parent.children.find((paper) => sameItem(paper.item, item));
  }

  open(item: Item, { parent, next, before = false }: Place): Paper {
    const isPdf = "pdf" in item;
    this.#opened++;
    const paper: Paper = {
      id: `p${this.#opened}`,
      hue: HUES[(this.#opened - 1) % HUES.length]!,
      item,
      title: isPdf ? fileName(item.pdf) : "…",
      source: isPdf ? item.source : undefined,
      content: { weight: 1.2 },
      weight: 1,
      children: [],
      waiting: [],
      parent,
      before,
      touched: 0,
    };
    this.#open.set(paper.id, paper);
    insert(parent.children, paper, next);
    this.#addTo(this.canvasOf(parent), paper);
    return paper;
  }

  /** Closes a paper and all that is in it, whether it floats or not. */
  close(paper: Paper): void {
    this.canvasOf(paper).engine?.remove(paper.id);
    remove(paper.parent.children, paper);
    for (const sheet of this.sheets) if (isIn(sheet, paper)) this.#open.delete(sheet.id);
    this.canvases = this.canvases.filter(({ root }) => this.has(root));
    if (this.focused && !this.has(this.focused)) this.focused = undefined;
  }

  /** Closes a paper that an engine has closed. What floats out of it stays open, as if it came from the paper's parent. */
  closeFolded(paper: Paper): void {
    const { children } = paper.parent;
    const lift = (sheet: Sheet): void => {
      for (const child of [...sheet.children])
        if (this.isFloating(child)) {
          remove(sheet.children, child);
          insert(children, child, children[children.indexOf(paper) + 1]);
          child.parent = paper.parent;
        } else lift(child);
    };
    lift(paper);
    this.close(paper);
  }

  /** Puts a paper into another place, with all that is in it. If it was floating, it does so no longer. */
  move(paper: Paper, { parent, next, before = false }: Place): void {
    const from = this.canvasOf(paper);
    remove(paper.parent.children, paper);
    insert(parent.children, paper, next);
    paper.parent = parent;
    paper.before = before;
    this.#dropCanvas(paper);
    const to = this.canvasOf(paper);
    if (to === from) {
      to.engine?.move(paper.id, parent.id, this.#nextTo(paper));
      return;
    }
    from.engine?.remove(paper.id);
    this.#addTo(to, paper);
  }

  /** Lifts a paper above all others, with what is in it. */
  float(paper: Paper, box: Rect): void {
    this.canvasOf(paper).engine?.remove(paper.id);
    const canvas = { root: paper, box, engine: this.#makeEngine() };
    this.canvases.push(canvas);
    this.#addTo(canvas, paper);
  }
  /** Puts a floating paper back into the room where it was. */
  putBack(paper: Paper): void {
    this.#dropCanvas(paper);
    this.#addTo(this.canvasOf(paper), paper);
  }

  /** The reader uses a sheet. If it floats, or is in a paper that does, that comes to the top. */
  touch(sheet: Sheet): void {
    this.focused = isPaper(sheet) ? sheet : undefined;
    if (isPaper(sheet)) sheet.touched = ++this.#touches;
    const canvas = this.canvasOf(sheet);
    if (canvas.root !== this.page) this.canvases = [...this.canvases.filter((other) => other !== canvas), canvas];
  }
  /** Gives more room to a sheet that the reader uses, if there is an engine that does so. It moves the other sheets. */
  makeRoom(sheet: Sheet): void {
    this.canvasOf(sheet).engine?.focus(sheet.id);
  }
  /** Shows a paper that may be folded away. */
  reveal(paper: Paper): void {
    if (!this.isFloating(paper)) this.canvasOf(paper).engine?.reveal(paper.id);
  }
  rename(paper: Paper, title: string): void {
    paper.title = title;
    this.canvasOf(paper).engine?.title(paper.id, title);
  }
  /** Lays everything out anew, each canvas with an engine that `makeEngine` makes: none for the simple layout. */
  layOutWith(makeEngine: () => Engine | undefined): void {
    this.#makeEngine = makeEngine;
    for (const canvas of this.canvases) {
      canvas.engine = makeEngine();
      this.#addTo(canvas, canvas.root);
    }
  }

  /** Tells the engine of a canvas that a sheet has come there, with all that is in it. */
  #addTo(canvas: Canvas, sheet: Sheet): void {
    if (isPaper(sheet) && sheet !== canvas.root)
      canvas.engine?.add(sheet.id, sheet.parent.id, this.#nextTo(sheet), sheet.title);
    else canvas.engine?.add(sheet.id, null, null, sheet.title);
    for (const paper of this.inRoom(sheet)) this.#addTo(canvas, paper);
  }
  #dropCanvas(paper: Paper): void {
    paper.floated = this.canvases.find(({ root }) => root === paper)?.box ?? paper.floated;
    this.canvases = this.canvases.filter(({ root }) => root !== paper);
  }
  /** The id of the paper behind this one in the same room. */
  #nextTo(paper: Paper): string | null {
    const room = paper.parent.children;
    const next = room.slice(room.indexOf(paper) + 1).find((other) => !this.isFloating(other));
    return next?.id ?? null;
  }
}

/** Moves the line between two parts of a room: `one` gets `share` of what the two have. */
export function divide(one: Part, two: Part, share: number): void {
  const both = one.weight + two.weight;
  one.weight = both * share;
  two.weight = both - one.weight;
}

/** Whether a sheet is `other`, or in it at any depth. */
export const isIn = (sheet: Sheet, other: Sheet): boolean =>
  sheet === other || (isPaper(sheet) && isIn(sheet.parent, other));

/** How many papers deep a sheet lies in `other`, which it is in. */
export const depthIn = (other: Sheet, sheet: Sheet): number =>
  isPaper(sheet) && sheet !== other ? 1 + depthIn(other, sheet.parent) : 0;

function insert(list: Paper[], paper: Paper, next: Paper | undefined): void {
  const at = next ? list.indexOf(next) : -1;
  list.splice(at < 0 ? list.length : at, 0, paper);
}
function remove(list: Paper[], paper: Paper): void {
  list.splice(list.indexOf(paper), 1);
}
