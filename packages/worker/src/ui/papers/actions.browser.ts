/** All that can be done with papers. The pointer, the pages in the frames and the keys lead here. */
import { find } from "../dom.browser.ts";
import { draw, drawSoon, flash, placeOf } from "./draw.browser.ts";
import type { Item } from "./items.ts";
import { remember, remembered } from "./kept.browser.ts";
import { floatNear } from "./layout.ts";
import { load } from "./load.browser.ts";
import { itemOf, type SavedPaper, type SavedPapers } from "./saved.ts";
import { isPaper, type Paper, type Place, type Sheet } from "./state.ts";
import { area, narrow, papers } from "./viewer.browser.ts";

/** Opens something at a place. What is open in the same sheet already is shown instead. */
export function open(item: Item, place: Place): Paper | undefined {
  const { parent } = place;
  const there = papers.find(parent, item);
  if (there) {
    show(there);
    flash(there);
    return there;
  }
  if (papers.isFull(parent)) {
    if (isPaper(parent)) flash(parent);
    return undefined;
  }
  const paper = papers.open(item, place);
  showTip();
  touch(paper);
  draw();
  void load(paper).then(() => {
    reopenWaiting();
    drawSoon();
  });
  return paper;
}
/** Shows a paper, also one that is folded away. */
export function show(paper: Paper): void {
  papers.reveal(paper);
  touch(paper);
  draw();
}
export function close(paper: Paper): void {
  papers.close(paper);
  draw();
}
export function move(paper: Paper, place: Place): void {
  papers.move(paper, place);
  touch(paper);
  draw();
}
/** Lifts a paper above the others: to where it has floated before, or else near its place. */
export function float(paper: Paper): void {
  const place = placeOf(paper)?.box ?? { x: 40, y: 40, w: 480, h: 360 };
  papers.float(paper, paper.floated ?? floatNear(place, area.clientWidth, area.clientHeight));
  touch(paper);
  draw();
}
export function putBack(paper: Paper): void {
  papers.putBack(paper);
  touch(paper);
  draw();
}

let whenReleased: (() => void) | undefined;
/** The reader uses a sheet. `pressed`: with the pointer in the viewer, which has not been released yet. */
export function touch(sheet: Sheet, pressed = false): void {
  papers.touch(sheet);
  drawSoon();
  whenReleased?.();
  if (!pressed || !papers.canvasOf(sheet).engine) {
    papers.makeRoom(sheet);
    return;
  }
  // An engine moves the papers for that. Under a pressed pointer they stay, or the button that it is on would be gone.
  const released = new AbortController();
  whenReleased = () => {
    whenReleased = undefined;
    clearTimeout(timer);
    released.abort();
    if (papers.has(sheet)) papers.makeRoom(sheet);
    drawSoon();
  };
  const timer = setTimeout(whenReleased, 1500);
  for (const type of ["pointerup", "pointercancel"])
    document.addEventListener(type, whenReleased, { capture: true, signal: released.signal });
}

/** Opens what was open the last time. */
export function reopenAll({ cw, kids }: SavedPapers): void {
  papers.page.content.weight = cw;
  for (const saved of kids) reopen(saved, papers.page);
}
function reopen(saved: SavedPaper, parent: Sheet): void {
  const item = itemOf(saved, papers);
  if (!item) {
    parent.waiting.push(saved);
    return;
  }
  const paper = open(item, { parent, before: saved.before });
  if (!paper) return;
  paper.weight = saved.w;
  paper.content.weight = saved.cw;
  for (const kid of saved.kids) reopen(kid, paper);
  if (saved.float && !narrow.matches) {
    paper.floated = saved.float;
    float(paper);
  }
}
/** Opens the PDFs whose page has opened in the meantime. The others go on waiting. */
function reopenWaiting(): void {
  for (const sheet of papers.sheets) for (const saved of sheet.waiting.splice(0)) reopen(saved, sheet);
}

const TIP = "artifact.paperTip";
const tip = find("#paper-tip");
/** Says what papers are, whenever one opens, until the reader has read it. */
function showTip(): void {
  if (!remembered(TIP)) tip.hidden = false;
}
find(".paper-tip-ok", tip).addEventListener("click", () => {
  tip.hidden = true;
  remember(TIP, "1");
});
