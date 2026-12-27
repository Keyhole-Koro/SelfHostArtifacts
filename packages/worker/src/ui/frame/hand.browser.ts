/**
 * Where the hand is: the pointer that rests on the screen, and the press that was made last. A press does what was
 * pressed, so nothing takes one that has come under the pointer or the finger since the reader looked: not what a press
 * has just brought there, and not what the screen has moved there by itself.
 */
import { elementOf } from "../dom.browser.ts";
import { PUT } from "../go.browser.ts";

/** What takes a press. A row and a label take it for what is in them. */
const PRESSED = "tr[data-row], label, a[href], button, summary, select, input:is([type=checkbox], [type=radio])";
const pressedIn = (part: Element | null | undefined): Element | null =>
  part?.closest("tr[data-row], label") ?? part?.closest(PRESSED) ?? null;

/**
 * What it is to the reader: the same words at the same place are the same thing. Unless it sends a form about something
 * else, as the button of the next row does, which has moved up when the row above it has gone.
 */
function sayOf(what: Element | null): string {
  if (!what) return "";
  const more = ["name", "value", "aria-label"].map((name) => what.getAttribute(name));
  const sends = what.matches("button, input") ? what.closest("form")?.getAttribute("action") : undefined;
  return [what.nodeName, what.textContent?.trim(), ...more, sends].join("\n");
}

interface Point {
  x: number;
  y: number;
}
const pointOf = ({ clientX, clientY }: MouseEvent): Point => ({ x: clientX, y: clientY });
const isNear = (one: Point, other: Point): boolean => Math.hypot(one.x - other.x, one.y - other.y) < 8;

// --- The pointer that rests, and the finger or the button that is down ---

/** A finger that has been lifted is nowhere. */
let rests: Point | undefined;
const down = new Set<number>();
for (const sign of ["pointermove", "pointerdown"] as const)
  addEventListener(
    sign,
    (event) => {
      rests = event.pointerType === "mouse" ? pointOf(event) : undefined;
      if (sign === "pointerdown") down.add(event.pointerId);
      else if (!event.buttons) down.delete(event.pointerId); // It was let go where nothing told so.
    },
    { capture: true, passive: true },
  );
for (const sign of ["pointerup", "pointercancel"] as const)
  addEventListener(sign, (event) => down.delete(event.pointerId), { capture: true, passive: true });
document.documentElement.addEventListener("pointerleave", () => {
  rests = undefined;
});
// What happens to a pointer over another window, or over a page in its frame, is not told here.
addEventListener("blur", () => down.clear());

/** Whether something is held down right now. */
export const isHolding = (): boolean => down.size > 0;

/** Where the pointer rests: what a press would be taken by there, and what that is to the reader. */
export function underPointer(): { what: Element; is: string } | undefined {
  const what = rests && pressedIn(document.elementFromPoint(rests.x, rests.y));
  if (!what) return;
  const leads = what.matches("a[href]") ? what : what.querySelector("a[href]");
  return { what, is: leads?.getAttribute("href") ?? sayOf(what) };
}

/**
 * What has come under the pointer takes no press for a moment. It may have come there just now, and the press that is
 * on its way was not meant for it.
 */
export function letRead(part: Element): void {
  part.classList.add("just-come");
  setTimeout(() => part.classList.remove("just-come"), 1000);
}

// --- The press that was made last, and the screen that it has brought ---

/** Nobody has read a screen and aimed at something on it before this. */
const TOO_SOON = 500;

interface Press {
  at: Point;
  says: string;
}
let last: Press | undefined;
/** The press after which a screen has come, and when it came. */
let brought: (Press & { came: number }) | undefined;

addEventListener(
  "click",
  (event) => {
    // A key presses what has the focus, which is where the eyes are. What a script presses, it means.
    if (!event.isTrusted || event.detail === 0) return;
    const press = { at: pointOf(event), says: sayOf(pressedIn(elementOf(event.target))) };
    const isSecond = brought && Date.now() - brought.came < TOO_SOON && isNear(press.at, brought.at);
    // The same thing may be pressed again: the next part of a list, a box that is ticked and unticked.
    if (isSecond && press.says !== brought!.says) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    last = press;
    // Whoever has pressed something else on the screen that came has read it: the next press is aimed.
    if (!isSecond) brought = undefined;
  },
  true,
);
document.addEventListener("turned", (event) => {
  // The screen that follows what agents do is not brought by a press (fresh.browser.ts looks after that one).
  if (!last || (event as CustomEvent<string>).detail === "refresh") return;
  brought = { ...last, came: Date.now() };
  last = undefined;
});
// A sheet has come up, or gone, for its name in the address (#left, #projects): no screen comes for that, and what lies
// where the press was is another thing all the same. The second tap of two on "Menu" was taken by a row of the sheet.
addEventListener("hashchange", () => {
  if (last) brought = { ...last, came: Date.now() };
});
// A script of the screen has put something else where a button was, without another screen (go.browser.ts): the press
// was in that part of it. A screen may still come for the same press.
document.addEventListener(PUT, ({ target }) => {
  const part = elementOf(target)?.getBoundingClientRect();
  if (!last || !part) return;
  const { x, y } = last.at;
  if (x >= part.left && x <= part.right && y >= part.top && y <= part.bottom) brought = { ...last, came: Date.now() };
});

/**
 * The press of a pointer that is under way has done what it was for, such as closing a menu: the click that it becomes
 * goes nowhere.
 */
export function spendPress(): void {
  const over = new AbortController();
  const options = { capture: true, signal: over.signal };
  addEventListener(
    "click",
    (event) => {
      if (!event.isTrusted) return; // It is one of our own.
      over.abort();
      event.preventDefault();
      event.stopPropagation();
    },
    options,
  );
  // It has become no click, as when it scrolled: the next press is another one.
  addEventListener("pointerdown", () => over.abort(), options);
}
