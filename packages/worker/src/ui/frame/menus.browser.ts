/**
 * What a menu does that has a form in it (details[data-menu], which ui/frame.browser.ts opens and closes).
 *
 * A value that is changed where it stands (ui/pieces.ts) counts as it is when its menu closes: what is ticked there is
 * sent then, as a press on one of several values is. Escape gives up instead, and the menu is again as the site has it:
 * so it never shows what is not so. And after the site has not taken what was written in a menu, one is in the field
 * again that has to be corrected.
 *
 * On a slow line there is time to open a menu again while its form is on its way, and to tick more. The answer shows what
 * the site has, and the form is drawn as the site has it: what was ticked or written since is put into it again, and
 * sent after the answer when the menu has closed with it meanwhile.
 */
import { all, isConverting } from "../dom.browser.ts";

/** A field in which one writes. What is ticked or picked needs no caret. */
const WRITTEN = "textarea, input:not([type=hidden], [type=checkbox], [type=radio])";
const BOXES = "input[type=checkbox]";
const menuOf = (form: HTMLFormElement) => form.closest<HTMLDetailsElement>("details.stands[data-menu]");

/** The forms on their way whose menu has closed once more since, or whose button was pressed: they are sent again. */
const wanted = new WeakSet<HTMLFormElement>();

/**
 * The form of a menu is on its way, and is sent once more. That is done after the answer, with what is ticked by then:
 * unless the reader has given it up (`isMeant`). Whether it is such a form.
 */
export function tickNext(form: HTMLFormElement, isMeant = true): boolean {
  if (!menuOf(form) || !form.querySelector(BOXES)) return false;
  if (isMeant) wanted.add(form);
  else wanted.delete(form);
  return true;
}

type Field = HTMLInputElement | HTMLTextAreaElement;

/**
 * The answer to a form has come, and the screen that follows shows what the site has. What the reader has ticked or
 * written in its menu since it was sent is theirs: it is put into the form of that screen, each by its value, on top of
 * what the site has by then. In a menu that they are still in it stays; in one that has closed it is sent. Whether there
 * is something of that kind: then the form stays as it is until that screen is there.
 */
export function keepTicks(form: HTMLFormElement, sent: URLSearchParams): boolean {
  const menu = menuOf(form);
  const isWanted = wanted.delete(form);
  if (!menu || !(isWanted || menu.open)) return false;
  const wasSent = ({ name, value }: Field) => sent.getAll(name).includes(value);
  const ticks = all<HTMLInputElement>(BOXES, form)
    .filter((box) => box.checked !== wasSent(box))
    .map(({ name, value, checked }) => ({ name, value, checked }));
  const words = all<Field>(WRITTEN, form)
    .filter((field) => field.value.trim() && !wasSent(field))
    .map(({ name, value }) => ({ name, value }));
  if (!ticks.length && !words.length) return false;
  const action = form.getAttribute("action");
  const names = new Set([...ticks, ...words].map(({ name }) => name));
  const isThat = (one: HTMLFormElement) =>
    one.getAttribute("action") === action &&
    !!menuOf(one) &&
    all<Field>(BOXES, one).some(({ name }) => names.has(name));
  const putBack = () => {
    const again = all<HTMLFormElement>("form[data-soft]").find(isThat);
    if (!again) return;
    again.reset();
    for (const { name, value, checked } of ticks) {
      const box = all<HTMLInputElement>(BOXES, again).find((one) => one.name === name && one.value === value);
      if (box) box.checked = checked;
      // It is not offered any more, with what the site has now: it is written, as a new one is.
      else if (checked) words.push({ name, value });
    }
    for (const { name, value } of words) {
      const field = all<Field>(WRITTEN, again).find((one) => one.name === name && !one.value);
      if (field) field.value = value;
    }
    if (!menuOf(again)!.open) again.requestSubmit();
  };
  document.addEventListener("turned", putBack, { once: true });
  return true;
}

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
      // One that is on its way already was sent before, by its button or when the menu closed the last time: what is
      // ticked now goes after its answer.
      if (form.ariaBusy === "true") tickNext(form, !isGivenUp);
      else if (isGivenUp) form.reset();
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
