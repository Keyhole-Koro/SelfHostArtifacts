/** What the pointer does to the papers on the screen itself: on their bars, lines, corners, tabs and buttons. */
import { elementOf } from "../../ui/dom.browser.ts";
import { close, float, move, putBack, reveal, touch } from "./actions.browser.ts";
import { contentOf, type Drop } from "./arrange.ts";
import type { Desk } from "./desk.browser.ts";
import { hold, keepStill, letGo, showDrop, showName } from "./held.browser.ts";
import { clamp } from "./layout.ts";
import { divide, isPaper, type Paper, type Part, type Sheet } from "./state.ts";

export function dragPapers(desk: Desk): void {
  const { area, papers } = desk;

  // A press anywhere in a paper touches it, before what is pressed there hears of it.
  const touched = ({ target }: Event) => {
    const paper = desk.paperOf(elementOf(target)?.closest(".pp"));
    if (paper) touch(desk, paper, true);
  };
  area.addEventListener("pointerdown", touched, true);

  area.addEventListener("pointerdown", (event) => {
    const pressed = elementOf(event.target);
    const handle = pressed?.closest<HTMLElement>(".pp-bar, .pp-corner, .pp-line");
    if (!pressed || !handle || pressed.closest("button, a")) return;
    const paper = desk.paperOf(handle);
    const isBar = handle.matches(".pp-bar");
    // The page that had the keys loses them to this paper, which Escape closes then.
    if (paper && isBar) desk.focusOn(paper);
    if (event.button !== 0 || desk.isNarrow) return;
    if (!paper) dragLine(desk, event, handle);
    else if (isBar) dragBar(desk, event, handle, paper);
    else dragCorner(desk, event, handle, paper);
  });

  area.addEventListener("click", ({ target, detail }) => {
    const clicked = elementOf(target);
    const paper = desk.paperOf(clicked);
    if (!clicked || !paper) return;
    if (clicked.closest(".pp-close")) close(desk, paper);
    else if (clicked.closest(".pp-tab")) {
      reveal(desk, paper);
      // The tab is gone, and the keys with it: they are for the paper that it has brought back.
      desk.focusOn(paper);
    } else if (clicked.closest(".pp-float")) {
      (papers.isFloating(paper) ? putBack : float)(desk, paper);
      // The button is gone, and the other one is in its place. Whoever pressed it with a key is at that one now, and
      // takes it back with the same key. After a press with the pointer, the keys are for the paper.
      const other = papers.isFloating(paper) ? ".pp-back" : ".pp-float:not(.pp-back)";
      if (detail === 0) desk.viewOf(paper).section.querySelector<HTMLElement>(other)?.focus({ preventScroll: true });
      else desk.focusOn(paper);
    }
  });
}

/** Follows the pointer that has pressed a handle, until the reader lets go of it. */
function follow(
  desk: Desk,
  press: PointerEvent,
  handle: HTMLElement,
  of: Sheet,
  moved: (event: PointerEvent) => void,
  ended: (done: boolean) => void = () => {},
): void {
  press.preventDefault();
  const following = new AbortController();
  const end = (done: boolean) => {
    following.abort();
    ended(done);
  };
  hold({ desk, of, end });
  keepStill();
  try {
    handle.setPointerCapture(press.pointerId);
  } catch {} // The pointer is gone already.
  const { signal } = following;
  handle.addEventListener("pointermove", moved, { signal });
  handle.addEventListener("pointerup", () => letGo(true), { signal });
  handle.addEventListener("pointercancel", () => letGo(), { signal });
  handle.addEventListener("lostpointercapture", () => letGo(), { signal });
}

function dragBar(desk: Desk, press: PointerEvent, bar: HTMLElement, paper: Paper): void {
  const { papers } = desk;
  const canvas = papers.canvasOf(paper);
  const from = papers.isFloating(paper) ? canvas.box : undefined;
  const { section } = desk.viewOf(paper);
  let moving = false;
  let drop: Drop | undefined;
  const moved = ({ clientX, clientY, shiftKey }: PointerEvent): void => {
    const [right, down] = [clientX - press.clientX, clientY - press.clientY];
    // Nobody holds a pointer quite still while they click.
    moving ||= Math.abs(right) + Math.abs(down) >= 6;
    if (!moving) return;
    if (from) {
      canvas.box = { ...from, x: from.x + right, y: from.y + down };
      desk.draw();
    } else {
      section.classList.add("lifted");
      showName(paper.title, clientX, clientY);
    }
    // A floating paper only goes with the pointer. With Shift it can be let go into a room, like one that does not float.
    drop = !from || shiftKey ? desk.dropUnder(clientX, clientY, paper) : undefined;
    showDrop(desk, drop, "moves");
  };
  follow(desk, press, bar, paper, moved, (done) => {
    section.classList.remove("lifted");
    if (done && drop && papers.has(drop.place.parent)) move(desk, paper, drop.place);
  });
}

function dragCorner(desk: Desk, press: PointerEvent, corner: HTMLElement, paper: Paper): void {
  const canvas = desk.papers.canvasOf(paper);
  const from = canvas.box;
  touch(desk, paper, true);
  follow(desk, press, corner, paper, ({ clientX, clientY }) => {
    canvas.box = { ...from, w: from.w + clientX - press.clientX, h: from.h + clientY - press.clientY };
    desk.draw();
  });
}

/** The two parts beside a line share what they have, and neither gets less than 15 % of it. */
function dragLine(desk: Desk, press: PointerEvent, line: HTMLElement): void {
  const { papers } = desk;
  const { parent = "", index, axis } = line.dataset;
  const sheet = papers.get(parent);
  const placed = sheet && desk.placeOf(sheet);
  if (!placed) return;
  // The line counts what shows: a paper that is folded away has no place between two others.
  const shown = papers.partsOf(sheet).filter((part) => !isPaper(part) || desk.placeOf(part));
  const [one, two] = shown.slice(Number(index));
  const boxOf = (part: Part | undefined) => (isPaper(part) ? desk.placeOf(part)?.box : contentOf(placed));
  const [first, second] = [boxOf(one), boxOf(two)];
  if (!one || !two || !first || !second) return;
  // The line goes as far as the pointer does. A finger takes it a little beside where it is, and it does not jump there.
  const [before, length] = axis === "x" ? [first.w, first.w + second.w] : [first.h, first.h + second.h];
  const along = ({ clientX, clientY }: PointerEvent) => (axis === "x" ? clientX : clientY);
  const from = along(press);
  const moved = (event: PointerEvent) => {
    divide(one, two, clamp((before + along(event) - from) / Math.max(1, length), 0.15, 0.85));
    desk.draw();
  };
  line.classList.add("on");
  follow(desk, press, line, sheet, moved, () => line.classList.remove("on"));
}
