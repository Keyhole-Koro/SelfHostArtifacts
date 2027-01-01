/**
 * A sheet on a phone follows a finger that goes down on its head, as it does at its grip (ui/frame/sheets.browser.ts):
 * the grip is a small thing for a thumb. The sheet of an issue only while it shows its beginning, and only downwards:
 * any other way the finger scrolls it, as everywhere. The card at a passage, whose thread scrolls below its head, also
 * upwards, to its full height (ui/frame/pulled.browser.ts).
 */
import { elementOf } from "../dom.browser.ts";
import { endPull, followPull } from "./pulled.browser.ts";
import { phone } from "./sheets.browser.ts";

/** How far a finger goes before it is known where it is going: less is a press. */
const STILL = 6;

/** The head of a sheet: of an issue the line of its state and its title, or what there is in their place. */
const headOf = (sheet: HTMLElement): Element | null =>
  sheet.matches(".lifts")
    ? sheet.querySelector(":scope > header")
    : (sheet.querySelector(".detail > h2") ?? sheet.querySelector(".over"));

let pull: { sheet: HTMLElement; finger: number; from: { x: number; y: number }; down: number | undefined } | undefined;
const fingerOf = (event: TouchEvent) => [...event.changedTouches].find((touch) => touch.identifier === pull?.finger);

document.addEventListener(
  "touchstart",
  (event) => {
    const pressed = elementOf(event.target);
    const sheet = pressed?.closest<HTMLElement>(".sheet:is(.chosen, .lifts)");
    const [touch] = event.changedTouches;
    if (pull?.down !== undefined) void endPull(pull.sheet, 0, true);
    pull = undefined;
    // Where it stands beside the centre, or floats at its passage, it is no sheet: a finger on it pulls nothing.
    if (!phone.matches) return;
    // What an open menu offers lies over the head, and the grip pulls by itself.
    if (!sheet || !touch || event.touches.length > 1 || sheet.scrollTop > 0) return;
    if (pressed?.closest(".grab, details[open] > :not(summary)")) return;
    const head = headOf(sheet);
    if (!head || touch.clientY > head.getBoundingClientRect().bottom) return;
    pull = { sheet, finger: touch.identifier, from: { x: touch.clientX, y: touch.clientY }, down: undefined };
  },
  { passive: true },
);

// Not passive: the browser would scroll, or pull the whole page, with the same finger.
document.addEventListener(
  "touchmove",
  (event) => {
    const touch = fingerOf(event);
    if (!pull || !touch) return;
    const [right, down] = [touch.clientX - pull.from.x, touch.clientY - pull.from.y];
    if (pull.down === undefined) {
      if (Math.hypot(right, down) < STILL) return;
      // Sideways it is the browser's, and upwards too where the sheet has only one height.
      const along = pull.sheet.matches(".lifts") ? Math.abs(down) : down;
      if (along < Math.abs(right) || !event.cancelable) {
        pull = undefined;
        return;
      }
      // From here it follows, without a leap over the way that the finger has gone by now.
      pull.from = { x: touch.clientX, y: touch.clientY };
    }
    if (event.cancelable) event.preventDefault();
    pull.down = touch.clientY - pull.from.y;
    followPull(pull.sheet, pull.down);
  },
  { passive: false },
);

for (const end of ["touchend", "touchcancel"])
  document.addEventListener(end, async (event) => {
    if (!pull || !fingerOf(event as TouchEvent)) return;
    const { sheet, down } = pull;
    pull = undefined;
    // It has not gone far enough to be a pull: nothing has moved.
    if (down === undefined) return;
    if (await endPull(sheet, down, end === "touchcancel"))
      sheet.querySelector<HTMLAnchorElement>(":scope > .grab")?.click();
  });
