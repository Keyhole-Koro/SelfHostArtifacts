/**
 * What the reader holds with the pointer, one thing at a time: the bar or the corner of a paper, a line, a link. While
 * they do, its name is at the pointer, and a line shows where it goes when they let go.
 */
import { find } from "../dom.browser.ts";
import type { Drop } from "./arrange.ts";
import { clamp, shift } from "./layout.ts";
import type { Sheet } from "./state.ts";
import { area, papers, put } from "./viewer.browser.ts";

const ghost = find("#paper-ghost");
const zone = find("#paper-zone");
const marker = find("#paper-marker");
const words = find(".paper-marker-text", marker);

let held: { of: Sheet | undefined; end: (done: boolean) => void } | undefined;

/**
 * The reader takes hold of something that belongs to a sheet, or to none. `end` hears once that they no longer do:
 * because they have let it go where it was to go (`done`), or because something came between.
 */
export function hold(of: Sheet | undefined, end: (done: boolean) => void): void {
  letGo();
  held = { of, end };
}
/** Until the reader lets go, papers do not glide, and the pages in their frames do not hear of the pointer. */
export const keepStill = (): void => area.classList.add("pp-still");
/** Ends what is held. Says whether there was something. */
export function letGo(done = false): boolean {
  if (!held) return false;
  const { end } = held;
  held = undefined;
  ghost.hidden = zone.hidden = marker.hidden = true;
  area.classList.remove("pp-still");
  end(done);
  return true;
}
/** Nobody can hold what belongs to a paper that has closed. */
export function letGoOfClosed(): void {
  if (held?.of && !papers.has(held.of)) letGo();
}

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
export function showDrop(drop: Drop | undefined, what: "open" | "move"): void {
  zone.hidden = marker.hidden = !drop;
  if (!drop) return;
  const { room, line } = drop;
  const corner = area.getBoundingClientRect();
  put(zone, shift(room, corner));
  put(marker, shift({ ...line, w: Math.max(4, line.w), h: Math.max(4, line.h) }, corner));
  words.textContent = marker.dataset[what] ?? "";
  // The words are at the middle of the line, but inside the room: at its edge they would be cut off.
  const inside = (at: number, from: number, length: number, size: number): number =>
    length < size + 8 ? from + length / 2 : clamp(at, from + size / 2 + 4, from + length - size / 2 - 4);
  words.style.left = `${inside(line.x + line.w / 2, room.x, room.w, words.offsetWidth) - line.x}px`;
  words.style.top = `${inside(line.y + line.h / 2, room.y, room.h, words.offsetHeight) - line.y}px`;
}
