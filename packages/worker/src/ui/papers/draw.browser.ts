/**
 * Shows what is open. Nothing else puts a paper into the document, gives it a place or takes it away.
 *
 * A frame that moves in the document loads anew: what the reader has typed there is gone, and their place. So a paper is
 * a section of the frame's area from when it opens until it closes, behind those that opened before it, and never goes
 * anywhere else. Where the reader sees it, and what it covers, is done with left, top, width, height and z-index.
 */
import { find, make } from "../dom.browser.ts";
import { type Arrangement, arrange, contentOf, type Drop, dropAt, nothing, type Placed } from "./arrange.ts";
import type { Rect } from "./engine.ts";
import { letGoOfClosed } from "./held.browser.ts";
import { keepSoon } from "./kept.browser.ts";
import { isPaper, type Paper, type Sheet } from "./state.ts";
import { area, narrow, papers, put } from "./viewer.browser.ts";

/** What the document has for a paper. */
interface View {
  section: HTMLElement;
  frame: HTMLIFrameElement;
  /** What is said while the frame has nothing to show. */
  note: HTMLElement;
  parent: HTMLElement;
  title: HTMLElement;
  float: HTMLButtonElement;
}
const views = new Map<Paper, View>();
const template = find<HTMLTemplateElement>("#paper-template");
const pageFrame = find<HTMLIFrameElement>("#frame");

export function viewOf(paper: Paper): View {
  let view = views.get(paper);
  if (!view) {
    const section = find(".pp", document.importNode(template.content, true));
    const kind = find(".pp-kind", section);
    kind.textContent = kind.dataset["pdf" in paper.item ? "pdf" : "page"] ?? "";
    markAs(section, paper);
    view = {
      section,
      frame: find<HTMLIFrameElement>(".pp-frame", section),
      note: find(".pp-note", section),
      parent: find(".pp-parent", section),
      title: find(".pp-title", section),
      float: find<HTMLButtonElement>(".pp-float", section),
    };
    views.set(paper, view);
    area.append(section);
  }
  return view;
}
/** An element is a paper, or stands for one: it has the paper's colour, and whoever is clicked finds the paper by it. */
function markAs(element: HTMLElement, paper: Paper): void {
  element.dataset.paper = paper.id;
  element.style.setProperty("--hue", `${paper.hue}`);
}
export const frameOf = (sheet: Sheet): HTMLIFrameElement => (isPaper(sheet) ? viewOf(sheet).frame : pageFrame);

let arrangement = nothing();
export const placeOf = (sheet: Sheet): Placed | undefined => arrangement.sheets.get(sheet);
/** Where a link, or the paper `dragged`, goes when it is let go at a point of the window. */
export function dropUnder(x: number, y: number, dragged?: Paper): Drop | undefined {
  const { left, top } = area.getBoundingClientRect();
  return dropAt(papers, arrangement, x - left, y - top, dragged);
}

let planned = 0;
/** Draws before the browser shows its next picture, once for all that ask. */
export function drawSoon(): void {
  planned ||= requestAnimationFrame(draw);
}
export function draw(): void {
  cancelAnimationFrame(planned);
  planned = 0;
  arrangement = narrow.matches ? nothing() : arrange(papers, area.clientWidth, area.clientHeight);
  for (const [paper, { section }] of views)
    if (!papers.has(paper)) {
      section.remove();
      views.delete(paper);
    }
  letGoOfClosed();
  for (const paper of papers.all) drawBar(paper);
  if (narrow.matches) drawStack();
  else drawSheets(arrangement);
  drawMarks(arrangement);
  document.body.style.setProperty("--paper-cover", `${arrangement.cover}px`);
  // A new paper is in its place at once. From then on it glides when it gets another.
  requestAnimationFrame(() => {
    for (const { section } of views.values()) section.classList.remove("pp-new");
  });
  keepSoon();
}

function drawBar(paper: Paper): void {
  const { section, parent, title, float } = viewOf(paper);
  section.setAttribute("aria-label", paper.title);
  section.classList.toggle("focused", paper === papers.focused);
  write(parent, paper.parent.title);
  write(title, paper.title);
  const floats = papers.isFloating(paper);
  const { on = "", onTitle = "", off = "", offTitle = "" } = float.dataset;
  float.setAttribute("aria-pressed", `${floats}`);
  float.title = floats ? onTitle : offTitle;
  write(find(".pp-tool-text", float), floats ? on : off);
}
/**
 * Writes a text, unless it is there already. A press on a paper draws all of them, and Safari takes a press and its
 * release for a click only when the text under the pointer has not been replaced in between.
 */
function write(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

function drawSheets({ sheets }: Arrangement): void {
  for (const [paper, { section, frame, note }] of views) {
    const placed = sheets.get(paper);
    section.classList.toggle("pp-away", !placed);
    if (!placed) continue;
    section.classList.toggle("pp-nobar", !placed.bar);
    section.classList.toggle("floating", papers.isFloating(paper));
    section.style.zIndex = `${placed.layer}`;
    put(section, placed.box);
    showFrame(frame, placed.content);
    if (placed.content) put(note, placed.content);
  }
  const page = sheets.get(papers.page);
  showFrame(pageFrame, page && contentOf(page));
}
/** On a narrow screen the page fills the area, and each paper covers the screen, the last one touched on top. */
function drawStack(): void {
  const stack = papers.all.sort((a, b) => a.touched - b.touched);
  for (const [below, paper] of stack.entries()) {
    const { section } = viewOf(paper);
    section.classList.remove("pp-away", "floating");
    section.style.zIndex = `${100 + below}`;
  }
  showFrame(pageFrame, { x: 0, y: 0, w: area.clientWidth, h: area.clientHeight });
}
function showFrame(frame: HTMLIFrameElement, box: Rect | undefined): void {
  frame.style.visibility = box ? "" : "hidden";
  if (box) put(frame, box);
}

/** The lines, tabs and corners, by what they stand for. One that is not needed is only hidden: the pointer may hold it. */
const marks = new Map<string, HTMLElement>();
function drawMarks({ lines, tabs, corners }: Arrangement): void {
  const needed = new Set<HTMLElement>();
  const mark = (name: string, create: () => HTMLElement, { box, layer }: { box: Rect; layer: number }): HTMLElement => {
    let element = marks.get(name);
    if (!element) {
      element = create();
      marks.set(name, element);
      area.append(element);
    }
    needed.add(element);
    element.style.zIndex = `${layer}`;
    put(element, box);
    return element;
  };
  for (const line of lines) {
    const { sheet, index, axis } = line;
    const element = mark(`line ${sheet.id} ${index}`, () => make("div", { className: "pp-divider" }), line);
    element.setAttribute("role", "separator");
    element.setAttribute("aria-orientation", axis === "x" ? "vertical" : "horizontal");
    Object.assign(element.dataset, { parent: sheet.id, index, axis });
  }
  for (const tab of tabs) {
    const { id, title } = tab.paper;
    const element = mark(`tab ${id}`, () => make("button", { type: "button", className: "pp-label" }), tab);
    markAs(element, tab.paper);
    write(element, title);
    element.title = title;
  }
  for (const corner of corners) {
    const element = mark(`corner ${corner.paper.id}`, () => make("div", { className: "pp-corner" }), corner);
    markAs(element, corner.paper);
    element.setAttribute("aria-hidden", "true");
  }
  for (const element of marks.values()) element.hidden = !needed.has(element);
}

/** Tells the reader which paper it is that they have asked for, or in which there can be no more. */
export function flash(paper: Paper): void {
  const colour = `hsl(${paper.hue} 70% 55%)`;
  viewOf(paper).section.animate([{ boxShadow: `0 0 0 4px ${colour}` }, { boxShadow: "0 0 0 0 transparent" }], 700);
}
