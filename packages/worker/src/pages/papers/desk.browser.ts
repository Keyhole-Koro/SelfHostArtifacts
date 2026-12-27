/**
 * The desk that a page lies on, with the papers that are open there. Nothing else puts a paper into the document, gives
 * it a place or takes it away.
 *
 * A frame that moves in the document loads anew: what the reader has typed there is gone, and their place. So a paper is
 * a section of the desk from when it opens until it closes, behind those that opened before it, and never goes anywhere
 * else. Where the reader sees it, and what it covers, is done with left, top, width, height and z-index.
 */
import type { ToFrame } from "../../render/messages.ts";
import { find, giveKeys, make } from "../../ui/dom.browser.ts";
import type { Stage } from "../script/stage.browser.ts";
import { type Arrangement, arrange, contentOf, type Drop, dropAt, nothing, type Placed, stack } from "./arrange.ts";
import type { Rect } from "./engine.ts";
import { GAP, LEAST_WIDTH, TABS } from "./layout.ts";
import { isPaper, type Paper, Papers, type Sheet } from "./state.ts";

/** What the document has for a paper. */
interface View {
  section: HTMLElement;
  frame: HTMLIFrameElement;
  /** What is said while the frame has nothing to show. */
  note: HTMLElement;
  /** What it shows is in the frame, and takes keys there. */
  isThere: boolean;
  /** Ends when the paper closes. */
  over: AbortController;
}

/**
 * So wide a desk has to be for two things that lie beside each other, each wide enough to be read, and for the tabs of
 * the papers that are folded away then.
 */
const ROOM = 2 * LEAST_WIDTH + GAP + TABS;

export class Desk {
  readonly stage: Stage;
  readonly area: HTMLElement;
  readonly papers: Papers;
  /** There is no room for two things beside each other. */
  isNarrow = false;
  /** Then the page is on top while the panel speaks of it, until a paper is opened there. */
  showsPage = false;
  readonly #views = new Map<Paper, View>();
  /** The lines, tabs and corners, by what they stand for. */
  readonly #marks = new Map<string, HTMLElement>();
  readonly #drawn: () => void;
  #arrangement = nothing();
  #planned = 0;

  /** `drawn` hears whenever something may have changed. */
  constructor(stage: Stage, drawn: () => void) {
    this.stage = stage;
    this.area = stage.area;
    this.papers = new Papers(stage.about.title, stage.source);
    this.#drawn = drawn;
    this.fit();
    stage.over.addEventListener("abort", () => {
      cancelAnimationFrame(this.#planned);
      for (const { over } of this.#views.values()) over.abort();
    });
  }

  /** Finds out how much room there is. Says whether papers lie in another way now. */
  fit(): boolean {
    const wasNarrow = this.isNarrow;
    this.isNarrow = this.area.clientWidth < ROOM;
    this.area.classList.toggle("narrow", this.isNarrow);
    return this.isNarrow !== wasNarrow;
  }

  viewOf(paper: Paper): View {
    const view = this.#views.get(paper) ?? this.#open(paper);
    this.#views.set(paper, view);
    return view;
  }
  #open(paper: Paper): View {
    const { content } = find<HTMLTemplateElement>("template[data-paper]");
    const section = find(".pp", document.importNode(content, true));
    const frame = find<HTMLIFrameElement>("iframe", section);
    frame.name = crypto.randomUUID(); // as in stage.browser.ts
    markAs(section, paper);
    this.area.append(section);
    return { section, frame, note: find(".pp-note", section), isThere: false, over: new AbortController() };
  }
  frameOf(sheet: Sheet): HTMLIFrameElement {
    return isPaper(sheet) ? this.viewOf(sheet).frame : this.stage.open.frame;
  }
  /** Says something to what a sheet shows. Nobody hears it while nothing is there yet. */
  tell(sheet: Sheet, message: ToFrame): void {
    this.frameOf(sheet).contentWindow?.postMessage(message, "*");
  }
  /** The paper that an element belongs to: it is in it, or it is its tab or its corner. */
  paperOf(element: Element | null | undefined): Paper | undefined {
    const sheet = this.papers.get(element?.closest<HTMLElement>("[data-paper]")?.dataset["paper"] ?? "");
    return isPaper(sheet) ? sheet : undefined;
  }
  /**
   * The keys are for this sheet now: Space and the arrows scroll what it shows, and Escape closes a paper. Until a paper
   * has something to show, the paper itself has them, which hears Escape too.
   */
  focusOn(sheet: Sheet): void {
    const view = isPaper(sheet) ? this.viewOf(sheet) : undefined;
    if (view && !view.isThere) view.section.focus({ preventScroll: true });
    else giveKeys(view?.frame ?? this.stage.open.frame);
  }
  /** What a paper shows is in its frame. The keys that the paper had until then are for that. */
  isThere(paper: Paper): void {
    const view = this.viewOf(paper);
    view.isThere = true;
    if (document.activeElement === view.section) giveKeys(view.frame);
  }

  placeOf(sheet: Sheet): Placed | undefined {
    return this.#arrangement.sheets.get(sheet);
  }
  /** Where a link, or the paper `dragged`, goes when it is let go at a point of the window. */
  dropUnder(x: number, y: number, dragged?: Paper): Drop | undefined {
    if (!this.area.contains(document.elementFromPoint(x, y))) return undefined;
    const { left, top } = this.area.getBoundingClientRect();
    return dropAt(this.papers, this.#arrangement, x - left, y - top, dragged);
  }

  /** Draws before the browser shows its next picture, once for all that ask. */
  drawSoon(): void {
    this.#planned ||= requestAnimationFrame(() => this.draw());
  }
  draw(): void {
    cancelAnimationFrame(this.#planned);
    this.#planned = 0;
    if (this.stage.over.aborted) return;
    const { papers } = this;
    const { clientWidth, clientHeight } = this.area;
    this.#arrangement = this.isNarrow
      ? stack(papers, clientWidth, clientHeight, this.showsPage)
      : arrange(papers, clientWidth, clientHeight);
    for (const [paper, { section, over }] of this.#views)
      if (!papers.has(paper)) {
        over.abort();
        section.remove();
        this.#views.delete(paper);
      }
    for (const paper of papers.all) this.#drawBar(paper);
    this.#drawSheets(this.#arrangement);
    this.#drawMarks(this.#arrangement);
    // A new paper is in its place at once. From then on it glides when it gets another.
    requestAnimationFrame(() => {
      for (const { section } of this.#views.values()) section.classList.remove("pp-new");
    });
    this.#drawn();
  }

  #drawBar(paper: Paper): void {
    const { section } = this.viewOf(paper);
    section.setAttribute("aria-label", paper.title);
    section.classList.toggle("focused", paper === this.papers.focused);
    section.classList.toggle("floating", this.papers.isFloating(paper));
    write(find(".pp-parent", section), paper.parent.title);
    write(find(".pp-title", section), paper.title);
  }
  #drawSheets({ sheets }: Arrangement): void {
    for (const [paper, { section, frame, note }] of this.#views) {
      const placed = sheets.get(paper);
      section.classList.toggle("pp-away", !placed);
      if (!placed) continue;
      section.classList.toggle("pp-nobar", !placed.bar);
      section.style.zIndex = `${placed.layer}`;
      put(section, placed.box);
      show(frame, placed.content);
      if (placed.content) put(note, placed.content);
    }
    const page = sheets.get(this.papers.page);
    this.#showPage(page && contentOf(page));
  }
  #showPage(box: Rect | undefined): void {
    show(this.stage.open.frame, box);
    if (!box) return;
    // What has its place at the lower edge of the page, whatever lies beside that.
    this.area.style.setProperty("--middle", `${box.x + box.w / 2}px`);
    this.area.style.setProperty("--under", `${this.area.clientHeight - box.y - box.h}px`);
  }

  /** What is not needed any more is only hidden: the pointer may hold it. */
  #drawMarks({ lines, tabs, corners }: Arrangement): void {
    const needed = new Set<HTMLElement>();
    const mark = (
      name: string,
      create: () => HTMLElement,
      { box, layer }: { box: Rect; layer: number },
    ): HTMLElement => {
      let element = this.#marks.get(name);
      if (!element) {
        element = create();
        this.#marks.set(name, element);
        this.area.append(element);
      }
      needed.add(element);
      element.style.zIndex = `${layer}`;
      put(element, box);
      return element;
    };
    for (const line of lines) {
      const { sheet, index, axis } = line;
      const element = mark(`line ${sheet.id} ${index}`, () => make("div", { className: "pp-line" }), line);
      element.setAttribute("role", "separator");
      element.setAttribute("aria-orientation", axis === "x" ? "vertical" : "horizontal");
      Object.assign(element.dataset, { parent: sheet.id, index, axis });
    }
    for (const tab of tabs) {
      const { id, title } = tab.paper;
      const create = () => make("button", { type: "button", className: "pp-tab" }, make("span"));
      const element = mark(`tab ${id}`, create, tab);
      markAs(element, tab.paper);
      write(find("span", element), title);
      element.title = title;
    }
    for (const corner of corners) {
      const element = mark(`corner ${corner.paper.id}`, () => make("div", { className: "pp-corner" }), corner);
      markAs(element, corner.paper);
      element.setAttribute("aria-hidden", "true");
    }
    for (const element of this.#marks.values()) element.hidden = !needed.has(element);
  }

  /** Tells the reader which paper it is that they have asked for, or in which there can be no more. */
  flash(paper: Paper): void {
    const { section } = this.viewOf(paper);
    const colour = getComputedStyle(section).getPropertyValue("--p");
    section.animate([{ boxShadow: `0 0 0 4px ${colour}` }, { boxShadow: "0 0 0 0 transparent" }], 700);
  }
}

/** Gives an element its place and its size. */
export function put({ style }: HTMLElement, { x, y, w, h }: Rect): void {
  style.left = `${x}px`;
  style.top = `${y}px`;
  style.width = `${w}px`;
  style.height = `${h}px`;
}
function show(frame: HTMLIFrameElement, box: Rect | undefined): void {
  frame.style.visibility = box ? "" : "hidden";
  if (box) put(frame, box);
}

/** An element is a paper, or stands for one: it has the paper's colour, and whoever is pressed finds the paper by it. */
function markAs(element: HTMLElement, paper: Paper): void {
  element.dataset["paper"] = paper.id;
  element.style.setProperty("--h", `${paper.hue}`);
}

/**
 * Writes a text, unless it is there already. A press on a paper draws all of them, and Safari takes a press and its
 * release for a click only when the text under the pointer has not been replaced in between.
 */
function write(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
