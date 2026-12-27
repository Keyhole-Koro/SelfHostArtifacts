/** All that can be done with papers. The pointer, the pages in the frames and the keys lead here. */
import { pathOfPage } from "../../render/links.ts";
import { find } from "../../ui/dom.browser.ts";
import type { Desk } from "./desk.browser.ts";
import { type Item, placeIn } from "./items.ts";
import { floatNear } from "./layout.ts";
import { load } from "./load.browser.ts";
import { itemOf, type SavedPaper, type SavedPapers } from "./saved.ts";
import { isPaper, type Paper, type Place, type Sheet } from "./state.ts";
import { stepOnto, stepsBackFrom } from "./steps.browser.ts";

/** The reader opens something at a place. What is open in the same sheet already is shown instead. */
export function open(desk: Desk, item: Item, place: Place): void {
  const there = desk.papers.find(place.parent, item);
  if (there) {
    lead(desk, there, item);
    reveal(desk, there);
    desk.flash(there);
  }
  const paper = there ?? add(desk, item, place);
  if (paper && !there) stepOnto(desk);
  // The next key is for what has opened: Escape closes it.
  if (paper) desk.focusOn(paper);
  else if (isPaper(place.parent)) desk.flash(place.parent);
}
/**
 * A link to a place in what a paper shows already leads there in that paper, as a link in a tab of a browser leads to
 * another place of the page that the tab has. From then on the paper is at that place, also when it is opened again.
 * After a link to all of it, the reader stays where they are in it.
 */
function lead(desk: Desk, paper: Paper, item: Item): void {
  const place = placeIn(item);
  if (!place) return;
  const shown = paper.item;
  if ("pdf" in shown) shown.page = "pdf" in item ? item.page : undefined;
  else {
    shown.hash = place;
    find<HTMLAnchorElement>(".pp-open", desk.viewOf(paper).section).href = pathOfPage(shown);
  }
  desk.tell(paper, { type: "artifact:hash", hash: place });
}
/** Opens a paper, if there can be one more in that place. */
function add(desk: Desk, item: Item, place: Place): Paper | undefined {
  const { papers } = desk;
  if (!papers.has(place.parent) || papers.isFull(place.parent)) return undefined;
  const paper = papers.open(item, place);
  touch(desk, paper);
  desk.draw();
  void load(desk, paper).then(() => {
    reopenWaiting(desk);
    desk.drawSoon();
  });
  return paper;
}
/** Shows a paper, also one that is folded away. */
export function reveal(desk: Desk, paper: Paper): void {
  desk.papers.reveal(paper);
  touch(desk, paper);
  desk.draw();
}
/** The reader closes a paper. */
export function close(desk: Desk, paper: Paper): void {
  if (!stepsBackFrom(desk, paper)) take(desk, paper);
}
/** Takes a paper off the desk, with all that is in it. */
export function take(desk: Desk, paper: Paper): void {
  const { papers } = desk;
  const { parent } = paper;
  const hadFocus = desk.viewOf(paper).section.contains(document.activeElement);
  papers.close(paper);
  // The next that a key closes is the one that it came from, or else the one that was used before it.
  const next = isPaper(parent) ? parent : papers.lastUsed;
  if (next) papers.touch(next);
  desk.draw();
  if (hadFocus) desk.focusOn(next ?? papers.page);
}
export function move(desk: Desk, paper: Paper, place: Place): void {
  desk.papers.move(paper, place);
  touch(desk, paper);
  desk.draw();
}
/** Lifts a paper above the others: to where it has floated before, or else near its place. */
export function float(desk: Desk, paper: Paper): void {
  const { papers, area } = desk;
  const place = desk.placeOf(paper)?.box ?? { x: 40, y: 40, w: 480, h: 360 };
  papers.float(paper, paper.floated ?? floatNear(place, area.clientWidth, area.clientHeight));
  touch(desk, paper);
  desk.draw();
}
export function putBack(desk: Desk, paper: Paper): void {
  desk.papers.putBack(paper);
  touch(desk, paper);
  desk.draw();
}

let whenReleased: (() => void) | undefined;
/** The reader uses a sheet. `pressed`: with the pointer on this screen, which has not been released yet. */
export function touch(desk: Desk, sheet: Sheet, pressed = false): void {
  const { papers } = desk;
  papers.touch(sheet);
  if (isPaper(sheet)) desk.showsPage = false;
  desk.drawSoon();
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
    desk.drawSoon();
  };
  const timer = setTimeout(whenReleased, 1500);
  for (const type of ["pointerup", "pointercancel"])
    document.addEventListener(type, whenReleased, { capture: true, signal: released.signal });
}

/** Opens what was open the last time. */
export function reopenAll(desk: Desk, { cw, kids }: SavedPapers): void {
  desk.papers.page.content.weight = cw;
  for (const saved of kids) reopen(desk, saved, desk.papers.page);
}
function reopen(desk: Desk, saved: SavedPaper, parent: Sheet): void {
  const item = itemOf(saved, desk.papers);
  if (!item) {
    parent.waiting.push(saved);
    return;
  }
  const paper = add(desk, item, { parent, before: saved.before });
  if (!paper) return;
  paper.weight = saved.w;
  paper.content.weight = saved.cw;
  for (const kid of saved.kids) reopen(desk, kid, paper);
  if (saved.float && !desk.isNarrow) {
    paper.floated = saved.float;
    float(desk, paper);
  }
}
/** Opens the PDFs whose page has opened in the meantime. The others go on waiting. */
function reopenWaiting(desk: Desk): void {
  for (const sheet of desk.papers.sheets) for (const saved of sheet.waiting.splice(0)) reopen(desk, saved, sheet);
}
