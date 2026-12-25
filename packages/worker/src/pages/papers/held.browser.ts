/**
 * What the reader holds with the pointer, one thing at a time: the bar or the corner of a paper, a line, a link. While
 * they do, its name is at the pointer, and a line shows where it goes when they let go.
 */
import { make } from "../../ui/dom.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import type { Drop } from "./arrange.ts";
import { type Desk, put } from "./desk.browser.ts";
import { clamp, shift } from "./layout.ts";
import type { Sheet } from "./state.ts";
import { PAPER_WORDS } from "./words.ts";

const t = PAPER_WORDS[document.documentElement.lang as Lang];

// They are above all else on the screen, and no part of what the server draws there.
const above = (className: string, ...inner: Node[]) =>
  make("div", { className, hidden: true, ariaHidden: "true" }, ...inner);
const ghost = above("pp-ghost");
const zone = above("pp-zone");
const words = make("span");
const marker = above("pp-marker", words);
document.body.append(zone, marker, ghost);

interface Held {
  desk: Desk;
  /** What it belongs to, if to a sheet. */
  of: Sheet | undefined;
  end(done: boolean): void;
}
let held: Held | undefined;

/**
 * The reader takes hold of something. `end` hears once that they no longer do: because they have let it go where it was
 * to go (`done`), or because something came between.
 */
export function hold(one: Held): void {
  letGo();
  held = one;
}
/** Until the reader lets go, papers do not glide, and the pages in their frames do not hear of the pointer. */
export const keepStill = (): void => held?.desk.area.classList.add("pp-still");
/** Ends what is held. Says whether there was something. */
export function letGo(done = false): boolean {
  if (!held) return false;
  const { desk, end } = held;
  held = undefined;
  ghost.hidden = zone.hidden = marker.hidden = true;
  desk.area.classList.remove("pp-still");
  end(done);
  return true;
}
/** Nobody can hold what belongs to a paper that has closed. */
export function letGoOfClosed(): void {
  if (held?.of && !held.desk.papers.has(held.of)) letGo();
}
// Before anything else that closes on Escape
addEventListener(
  "keydown",
  (event) => {
    if (event.key === "Escape" && letGo()) event.preventDefault();
  },
  true,
);

/** Shows the name of what is held, beside a point of the window. With `within`, it does not leave that part of it. */
export function showName(name: string, x: number, y: number, within?: DOMRect): void {
  ghost.textContent = name;
  ghost.hidden = false;
  let [left, top] = [x + 14, y + 14];
  if (within) {
    left = Math.max(within.left, Math.min(left, within.right - ghost.offsetWidth - 4));
    top = Math.max(within.top, Math.min(top, within.bottom - ghost.offsetHeight - 4));
  }
  ghost.style.left = `${left}px`;
  ghost.style.top = `${top}px`;
}
export function hideName(): void {
  ghost.hidden = true;
}

/** Shows where it goes, if it goes anywhere: that something opens there, or that a paper moves there. */
export function showDrop({ area }: Desk, drop: Drop | undefined, what: "opens" | "moves"): void {
  zone.hidden = marker.hidden = !drop;
  if (!drop) return;
  const { room, line } = drop;
  const corner = area.getBoundingClientRect();
  put(zone, shift(room, corner));
  put(marker, shift({ ...line, w: Math.max(4, line.w), h: Math.max(4, line.h) }, corner));
  words.textContent = t[what];
  // The words are at the middle of the line, but inside the room: at its edge they would be cut off.
  const inside = (at: number, from: number, length: number, size: number): number =>
    length < size + 8 ? from + length / 2 : clamp(at, from + size / 2 + 4, from + length - size / 2 - 4);
  words.style.left = `${inside(line.x + line.w / 2, room.x, room.w, words.offsetWidth) - line.x}px`;
  words.style.top = `${inside(line.y + line.h / 2, room.y, room.h, words.offsetHeight) - line.y}px`;
}
