/**
 * The sheet of an issue on a phone follows a finger that goes down on its head, as it does at its grip
 * (ui/frame/sheets.browser.ts): the grip is a small thing for a thumb. Only while the sheet shows its beginning, and
 * only downwards: any other way the finger scrolls it, as everywhere.
 */
import { elementOf } from "../dom.browser.ts";

/** How far a finger goes before it is known where it is going: less is a press. */
const STILL = 6;
/** From here on the sheet goes when it is let go, as at its grip. */
const GONE = 80;

let pull: { sheet: HTMLElement; finger: number; from: { x: number; y: number }; down: number | undefined } | undefined;
const fingerOf = (event: TouchEvent) => [...event.changedTouches].find((touch) => touch.identifier === pull?.finger);

document.addEventListener(
  "touchstart",
  (event) => {
    const pressed = elementOf(event.target);
    const sheet = pressed?.closest<HTMLElement>(".sheet.chosen");
    const [touch] = event.changedTouches;
    if (pull) pull.sheet.style.translate = "";
    pull = undefined;
    // What an open menu offers lies over the head, and the grip pulls by itself.
    if (!sheet || !touch || event.touches.length > 1 || sheet.scrollTop > 0) return;
    if (pressed?.closest(".grab, details[open] > :not(summary)")) return;
    // Its head: the line of its state and its title, or what there is in their place.
    const head = sheet.querySelector(".detail > h2") ?? sheet.querySelector(".over");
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
      // Upwards and sideways it is the browser's.
      if (down < Math.abs(right) || !event.cancelable) {
        pull = undefined;
        return;
      }
      // From here it follows, without a leap over the way that the finger has gone by now.
      pull.from = { x: touch.clientX, y: touch.clientY };
      pull.sheet.classList.add("pulled");
    }
    if (event.cancelable) event.preventDefault();
    pull.down = Math.max(0, touch.clientY - pull.from.y);
    pull.sheet.style.translate = `0 ${pull.down}px`;
  },
  { passive: false },
);

for (const end of ["touchend", "touchcancel"])
  document.addEventListener(end, async (event) => {
    if (!pull || !fingerOf(event as TouchEvent)) return;
    const { sheet, down = 0 } = pull;
    pull = undefined;
    sheet.classList.remove("pulled");
    const closes = end === "touchend" && down > GONE;
    sheet.style.translate = closes ? "0 100%" : "";
    if (!closes) return;
    await Promise.allSettled(sheet.getAnimations().map(({ finished }) => finished));
    sheet.querySelector<HTMLAnchorElement>(":scope > .grab")?.click();
  });
