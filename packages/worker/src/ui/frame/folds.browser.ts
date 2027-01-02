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

// The name of a file stays at the upper edge over its lines (issues/diff.css). Folded there, with one's place somewhere in
// them, it would be gone with what is above it: one goes on from its name instead.
on("click", ".file > summary", (line, event) => {
  const file = line.parentElement as HTMLDetailsElement;
  if (!file.open || event.defaultPrevented) return;
  event.preventDefault();
  file.open = false;
  file.scrollIntoView({ block: "nearest", behavior: "instant" });
});
