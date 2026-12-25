/**
 * A link to another page, or to a PDF of this one, can be carried out of the page with a mouse or a pen: the screen
 * around it opens a paper where the link is let go. After a few pixels the link holds the pointer, so that its moves
 * keep coming here even over the screen and over other papers, and each is passed on. The browser's own way to drag
 * these links is off, and the click that ends a carry is none.
 */
import { hear, tell } from "../frame/line.browser.ts";
import { isPlain, linkAt } from "../frame/link.browser.ts";
import type { Carried } from "../messages.ts";
import { targetOfLink } from "./links.browser.ts";

/** The link that the pointer is pressed on, and where that was. */
interface Held {
  link: Element;
  item: Carried;
  pointer: number;
  x: number;
  y: number;
  isCarried: boolean;
}
let held: Held | undefined;

/** On a narrow screen there is nowhere to carry a link to. The screen says so. */
let isOff = false;
/** A finger carries nothing, and the browser's own way to drag a link stays. */
let isFinger = false;
/** The click that ends a carry is still to come. */
let clickToCome = false;

export function letLinksBeCarried(): void {
  hear("artifact:carry-off", ({ off }) => {
    isOff = off === true;
  });
  document.addEventListener("dragstart", (e) => {
    const link = linkAt(e);
    if (link && !isOff && !isFinger && targetOfLink(link)) e.preventDefault();
  });
  document.addEventListener("pointerdown", hold);
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", (e) => end(e, "artifact:carry-drop"));
  document.addEventListener("pointercancel", (e) => end(e, "artifact:carry-cancel"));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && held?.isCarried && letGo(held)) tell({ type: "artifact:carry-cancel" });
  });
  window.addEventListener("click", dropClick, true);
}

function hold(e: PointerEvent): void {
  held = undefined;
  clickToCome = false;
  isFinger = e.pointerType === "touch";
  const link = linkAt(e);
  const target = link && !isOff && !isFinger && isPlain(e) && targetOfLink(link);
  if (!target) return;
  const label = (link.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  held = { link, item: { ...target, label }, pointer: e.pointerId, x: e.clientX, y: e.clientY, isCarried: false };
}

function move({ pointerId, clientX: x, clientY: y }: PointerEvent): void {
  if (held?.pointer !== pointerId) return;
  if (held.isCarried) {
    tell({ type: "artifact:carry-move", x, y });
  } else if (Math.abs(x - held.x) + Math.abs(y - held.y) >= 8) {
    held.isCarried = true;
    try {
      held.link.setPointerCapture(pointerId);
    } catch {} // the pointer is gone already
    tell({ type: "artifact:carry", item: held.item, x, y });
  }
}

function end(
  { pointerId, clientX: x, clientY: y }: PointerEvent,
  type: "artifact:carry-drop" | "artifact:carry-cancel",
) {
  if (held?.pointer !== pointerId || !letGo(held)) return;
  tell({ type, x, y });
  setTimeout(() => {
    clickToCome = false; // it comes at once or not at all
  }, 0);
}

/** Lets go of the link. Says whether it was carried. */
function letGo({ link, pointer, isCarried }: Held): boolean {
  held = undefined;
  if (!isCarried) return false;
  clickToCome = true;
  try {
    link.releasePointerCapture(pointer);
  } catch {} // the browser has done that itself
  return true;
}

function dropClick(e: MouseEvent): void {
  if (!clickToCome) return;
  clickToCome = false;
  e.preventDefault();
  e.stopImmediatePropagation();
}
