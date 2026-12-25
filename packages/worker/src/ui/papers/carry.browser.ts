/**
 * Links that are carried to where they are to open: out of a page's frame, whose script tells how the pointer moves
 * there, or out of the list at the side. On a narrow screen nothing is carried: there is no room beside the page.
 */
import { elementOf, find } from "../dom.browser.ts";
import { open } from "./actions.browser.ts";
import type { Drop } from "./arrange.ts";
import { dropUnder, frameOf } from "./draw.browser.ts";
import { hideName, hold, keepStill, letGo, showDrop, showName } from "./held.browser.ts";
import { fileName, type Item, type PageItem, pageOfPath } from "./items.ts";
import type { Sheet } from "./state.ts";
import { area, narrow } from "./viewer.browser.ts";

/** A point of the window. */
export interface Point {
  x: number;
  y: number;
}
/** What is carried, and from which sheet: from none when it is from the list. */
let carry: { item: Item; name: string; from: Sheet | undefined; drop?: Drop } | undefined;
let silence: number | undefined;

export function startCarry(item: Item, label: unknown, from?: Sheet): void {
  hold(from, (done) => {
    const drop = carry?.drop;
    carry = undefined;
    clearTimeout(silence);
    if (done && drop) open(item, drop.place);
  });
  // A page that a link is carried out of has to go on hearing of the pointer.
  if (!from) keepStill();
  const name = typeof label === "string" ? label.trim().slice(0, 80) : "";
  carry = { item, name: name || ("pdf" in item ? fileName(item.pdf) : "Page"), from };
  waitForNews();
}
/** What is carried from a sheet, or from the list, is at a point now. */
export function moveCarry({ x, y }: Point, from?: Sheet): void {
  if (!carry || carry.from !== from) return;
  waitForNews();
  const bounds = area.getBoundingClientRect();
  const over = x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
  carry.drop = over ? dropUnder(x, y) : undefined;
  showDrop(carry.drop, "open");
  if (over) showName(carry.name, x, y, bounds);
  else hideName();
}
/** It is let go where it was last (`done`), or not carried any longer. */
export function endCarry(from?: Sheet, done = false): void {
  if (carry && carry.from === from) letGo(done);
}

// While something is carried out of a frame, only the page there knows what the pointer does, and it may never say that
// this is over. It is, when nothing has been heard for a while, when another page loads there, and when the pointer is
// pressed here.
function waitForNews(): void {
  clearTimeout(silence);
  silence = setTimeout(() => letGo(), 15_000);
}
area.addEventListener("load", ({ target }) => carry?.from && target === frameOf(carry.from) && letGo(), true);
document.addEventListener("pointerdown", () => carry?.from && letGo(), true);

const list = find("#side");
/** A link that is pressed in the list, and where. It is carried as soon as the pointer has moved away from there. */
let pressed: { link: HTMLAnchorElement; item: PageItem; by: number; at: Point; carried: boolean } | undefined;
let byFinger = false;
let justCarried = false;

function linkAt(target: EventTarget | null): { link: HTMLAnchorElement; item: PageItem } | undefined {
  const link = elementOf(target)?.closest<HTMLAnchorElement>("a[href]");
  const item = pageOfPath(link?.getAttribute("href"));
  return link && item ? { link, item } : undefined;
}
const pointOf = ({ clientX, clientY }: PointerEvent): Point => ({ x: clientX, y: clientY });

list.addEventListener("pointerdown", (e) => {
  byFinger = e.pointerType === "touch";
  justCarried = false;
  pressed = undefined;
  // A finger scrolls the list. With a key the link opens in a tab or a window of its own.
  if (e.button !== 0 || byFinger || narrow.matches || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const found = linkAt(e.target);
  pressed = found && { ...found, by: e.pointerId, at: pointOf(e), carried: false };
});
// Else the browser itself carries the link's address.
list.addEventListener("dragstart", (e) => {
  if (!byFinger && !narrow.matches && linkAt(e.target)) e.preventDefault();
});
list.addEventListener("pointermove", (e) => {
  if (pressed?.by !== e.pointerId) return;
  const { link, item, at } = pressed;
  if (!pressed.carried) {
    if (Math.abs(e.clientX - at.x) + Math.abs(e.clientY - at.y) < 8) return;
    pressed.carried = true;
    try {
      link.setPointerCapture(e.pointerId);
    } catch {}
    startCarry(item, link.textContent);
  }
  moveCarry(pointOf(e));
});
function release(e: PointerEvent, done: boolean): void {
  if (pressed?.by !== e.pointerId) return;
  const { carried } = pressed;
  pressed = undefined;
  if (!carried) return;
  // The browser takes this for a click on the link, and says so at once.
  justCarried = true;
  setTimeout(() => {
    justCarried = false;
  });
  if (done) moveCarry(pointOf(e));
  endCarry(undefined, done);
}
list.addEventListener("pointerup", (e) => release(e, true));
list.addEventListener("pointercancel", (e) => release(e, false));
list.addEventListener(
  "click",
  (e) => {
    if (!justCarried) return;
    justCarried = false;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);
