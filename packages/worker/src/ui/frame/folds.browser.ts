/**
 * More about a thing, under a small line that unfolds it (details.fold, style/forms.css). What a press unfolds is in
 * sight, and where it asks for something to be written, the keys are in that field.
 */
import { all, on } from "../dom.browser.ts";
import { calm } from "./sheets.browser.ts";

/** What one writes or picks there. */
const FIELDS = "input:not([type=hidden]), select, textarea";

/** How high the part of the screen is in which it scrolls. */
function roomFor(one: Element): number {
  for (let around = one.parentElement; around; around = around.parentElement)
    if (/auto|scroll/.test(getComputedStyle(around).overflowY)) return around.clientHeight;
  return innerHeight;
}

// The browser would unfold it after this, too late for a phone to bring up its keys with the field.
on("click", ".fold > summary", (line, event) => {
  const fold = line.parentElement as HTMLDetailsElement;
  if (fold.open || event.defaultPrevented) return;
  event.preventDefault();
  fold.open = true;
  // All of it, with the line that has unfolded it. Of a long one the beginning is where one looks already.
  const fits = fold.offsetHeight <= roomFor(fold);
  if (fits) fold.scrollIntoView({ block: "nearest", behavior: calm.matches ? "instant" : "smooth" });
  const field = all(FIELDS, fold).find((one) => one.checkVisibility());
  field?.focus({ preventScroll: fits });
});
