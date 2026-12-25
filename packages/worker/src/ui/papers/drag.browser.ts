/** What the pointer does to the papers in the viewer itself: on their bars, lines, corners, tabs and buttons. */
import { elementOf } from "../dom.browser.ts";
import { close, float, move, putBack, show, touch } from "./actions.browser.ts";
import { contentOf, type Drop } from "./arrange.ts";
import { draw, dropUnder, placeOf, viewOf } from "./draw.browser.ts";
import { hold, letGo, showDrop, showName } from "./held.browser.ts";
import { clamp } from "./layout.ts";
import { divide, isPaper, type Paper, type Part, type Sheet } from "./state.ts";
import { area, narrow, papers } from "./viewer.browser.ts";

/** The paper that an element belongs to: it is in it, or is its tab or its corner. */
function paperOf(element: Element | null | undefined): Paper | undefined {
  const sheet = papers.get(element?.closest<HTMLElement>("[data-paper]")?.dataset.paper ?? "");
  return isPaper(sheet) ? sheet : undefined;
}

// A press anywhere in a paper touches it, before what is pressed there hears of it.
area.addEventListener(
  "pointerdown",
  ({ target }) => {
    const paper = paperOf(elementOf(target)?.closest(".pp"));
    if (paper) touch(paper, true);
  },
  true,
);
area.addEventListener("pointerdown", (e) => {
  const pressed = elementOf(e.target);
  const handle = pressed?.closest<HTMLElement>(".pp-bar, .pp-corner, .pp-divider");
  if (!pressed || !handle || pressed.closest("button, a")) return;
  const paper = paperOf(handle);
  const isBar = handle.matches(".pp-bar");
  // The page that had the keys loses them to this paper, which Escape closes then.
  if (paper && isBar) viewOf(paper).section.focus({ preventScroll: true });
  if (e.button !== 0 || narrow.matches) return;
  if (!paper) dragLine(e, handle);
  else if (isBar) dragBar(e, handle, paper);
  else dragCorner(e, handle, paper);
});
area.addEventListener("click", ({ target }) => {
  const clicked = elementOf(target);
  const paper = paperOf(clicked);
  if (!clicked || !paper) return;
  if (clicked.closest(".pp-close")) close(paper);
  else if (clicked.closest(".pp-label")) show(paper);
  else if (clicked.closest(".pp-float")) {
    if (papers.isFloating(paper)) putBack(paper);
    else float(paper);
  }
});

/** Follows the pointer that has pressed a handle, until the reader lets go of it. */
function follow(
  press: PointerEvent,
  handle: HTMLElement,
  of: Sheet,
  moved: (e: PointerEvent) => void,
  ended: (done: boolean) => void = () => {},
): void {
  press.preventDefault();
  const following = new AbortController();
  hold(of, (done) => {
    following.abort();
    ended(done);
  });
  area.classList.add("pp-still");
  try {
    handle.setPointerCapture(press.pointerId);
  } catch {} // The pointer is gone already.
  const { signal } = following;
  handle.addEventListener("pointermove", moved, { signal });
  handle.addEventListener("pointerup", () => letGo(true), { signal });
  handle.addEventListener("pointercancel", () => letGo(), { signal });
  handle.addEventListener("lostpointercapture", () => letGo(), { signal });
}

function dragBar(press: PointerEvent, bar: HTMLElement, paper: Paper): void {
  const canvas = papers.canvasOf(paper);
  const from = papers.isFloating(paper) ? canvas.box : undefined;
  let moving = false;
  let drop: Drop | undefined;
  const moved = ({ clientX, clientY, shiftKey }: PointerEvent): void => {
    const [right, down] = [clientX - press.clientX, clientY - press.clientY];
    // Nobody holds a pointer quite still while they click.
    moving ||= Math.abs(right) + Math.abs(down) >= 6;
    if (!moving) return;
    if (from) {
      canvas.box = { ...from, x: from.x + right, y: from.y + down };
      draw();
    } else showName(paper.title, clientX, clientY);
    // A floating paper only goes with the pointer. With Shift it can be let go into a room, like one that does not float.
    drop = !from || shiftKey ? dropUnder(clientX, clientY, paper) : undefined;
    showDrop(drop, "move");
  };
  follow(press, bar, paper, moved, (done) => {
    if (done && drop && papers.has(drop.place.parent)) move(paper, drop.place);
  });
}

function dragCorner(press: PointerEvent, corner: HTMLElement, paper: Paper): void {
  const canvas = papers.canvasOf(paper);
  const from = canvas.box;
  touch(paper, true);
  follow(press, corner, paper, ({ clientX, clientY }) => {
    canvas.box = { ...from, w: from.w + clientX - press.clientX, h: from.h + clientY - press.clientY };
    draw();
  });
}

/** The two parts beside a line share what they have, and neither gets less than 15 % of it. */
function dragLine(press: PointerEvent, line: HTMLElement): void {
  const { parent = "", index, axis } = line.dataset;
  const sheet = papers.get(parent);
  const placed = sheet && placeOf(sheet);
  if (!placed) return;
  const [one, two] = papers.partsOf(sheet).slice(Number(index));
  const boxOf = (part: Part | undefined) => (isPaper(part) ? placeOf(part)?.box : contentOf(placed));
  const [first, second] = [boxOf(one), boxOf(two)];
  if (!one || !two || !first || !second) return;
  const corner = area.getBoundingClientRect();
  const [start, length] =
    axis === "x" ? [corner.left + first.x, first.w + second.w] : [corner.top + first.y, first.h + second.h];
  line.classList.add("on");
  follow(
    press,
    line,
    sheet,
    ({ clientX, clientY }) => {
      const at = (axis === "x" ? clientX : clientY) - start;
      divide(one, two, clamp(at / Math.max(1, length), 0.15, 0.85));
      draw();
    },
    () => line.classList.remove("on"),
  );
}
