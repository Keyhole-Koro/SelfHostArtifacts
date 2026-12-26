/**
 * What a menu does that has a form in it (details[data-menu], which ui/frame.browser.ts opens and closes).
 *
 * A value that is changed where it stands (ui/pieces.ts) counts as it is when its menu closes: what is ticked there is
 * sent then, as a press on one of several values is. Escape gives up instead, and the menu is again as the site has it:
 * so it never shows what is not so. And after the site has not taken what was written in a menu, one is in the field
 * again that has to be corrected.
 */
import { all, isConverting } from "../dom.browser.ts";

/** A field in which one writes. What is ticked or picked needs no caret. */
const WRITTEN = "textarea, input:not([type=hidden], [type=checkbox], [type=radio])";

/** The forms of a menu in which something is ticked, and has been changed. */
const changedIn = (menu: Element): HTMLFormElement[] =>
  all<HTMLFormElement>("form[data-soft]", menu).filter((form) => {
    const boxes = all<HTMLInputElement>("input[type=checkbox]", form);
    const isTicked = boxes.some((box) => box.checked !== box.defaultChecked);
    return boxes.length > 0 && (isTicked || all<HTMLInputElement>(WRITTEN, form).some(({ value }) => value.trim()));
  });

/** The menus that stood open when Escape was pressed last, and when that was. */
let givenUp: { menus: Set<Element>; at: number } | undefined;
document.addEventListener(
  "keydown",
  (event) => {
    const isMeant = event.key === "Escape" && !isConverting(event);
    givenUp = isMeant ? { menus: new Set(all("details.stands[data-menu][open]")), at: event.timeStamp } : undefined;
  },
  true, // before the frame closes one of them
);
// Whatever closes a menu after the next press, it is not that key.
document.addEventListener("pointerdown", () => (givenUp = undefined), true);

document.addEventListener(
  "toggle",
  (event) => {
    const menu = event.target as HTMLDetailsElement;
    if (menu.open || !menu.isConnected || !menu.matches("details.stands[data-menu]")) return;
    // The browser tells of it a moment after it has closed.
    const isGivenUp = !!givenUp?.menus.has(menu) && event.timeStamp - givenUp.at < 500;
    for (const form of changedIn(menu)) {
      // One that is on its way already has been sent with the button.
      if (form.ariaBusy === "true") continue;
      if (isGivenUp) form.reset();
      else form.requestSubmit();
    }
  },
  true, // It does not bubble.
);

for (const failed of ["refused", "unsent"])
  document.addEventListener(failed, ({ target }) => {
    const form = target as HTMLFormElement;
    const menu = form.closest<HTMLDetailsElement>("details[data-menu]");
    const field = form.querySelector<HTMLElement>(WRITTEN);
    if (!menu || !field) return;
    menu.open = true;
    field.focus();
  });
