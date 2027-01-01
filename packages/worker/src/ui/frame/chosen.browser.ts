/**
 * A value that is changed where it stands (`valueMenu` in ui/pieces.ts). What is chosen stands there at once, before the
 * site has answered: the menu has closed by then, and its form with it. What is chosen meanwhile is sent after that
 * answer. If the site cannot be told, the value is as it was.
 */

type Choice = HTMLButtonElement;

/** Where the menu of a form says what the value is. */
const placeOf = (form: HTMLFormElement) =>
  form.closest("details.stands")?.querySelector<HTMLElement>(":scope > summary");
/** Whether a button of a form is one of the values that such a menu has. */
const isChoice = (button: HTMLElement | null): button is Choice => !!button?.matches("button.row[name]");

/** What stood there before the reader chose, for each value that is on its way. */
const before = new WeakMap<Element, { label: string | null; shown: Node[] }>();
/** What was chosen last while the form of a menu was on its way. */
const waiting = new Map<HTMLFormElement, Choice>();

/**
 * The value stands where the menu says what it is: with its sign and in its words. Returns that place, which is what
 * the reader looks at when they have chosen, or nothing for any other form.
 */
export function standAs(form: HTMLFormElement, button: HTMLElement | null): HTMLElement | undefined {
  const value = placeOf(form);
  const words = isChoice(button) ? button.querySelector(".t") : null;
  if (!value || !words) return undefined;
  if (!before.has(value)) before.set(value, { label: value.ariaLabel, shown: [...value.childNodes] });
  // Its sign comes before its words. What comes after them only says which one it was.
  const shown = [...button!.childNodes].slice(0, [...button!.childNodes].indexOf(words) + 1);
  const copies = shown.map((part) => part.cloneNode(true));
  for (const copy of copies) if (copy instanceof Element) copy.classList.remove("t");
  value.replaceChildren(...copies, ...[...value.children].slice(-1));
  // "State: Not begun" becomes "State: Done".
  value.ariaLabel = `${value.ariaLabel?.replace(/: .*$/s, "")}: ${words.textContent}`;
  return value;
}

/** A form is on its way, and something else of it is pressed: a value is kept for afterwards. Whether it was one. */
export function chooseNext(form: HTMLFormElement, button: HTMLElement | null): boolean {
  if (!isChoice(button) || !standAs(form, button)) return false;
  waiting.set(form, button);
  return true;
}

/** The answer of a form is there. Returns what was chosen meanwhile and can still be sent, once. */
export function chosenNext(form: HTMLFormElement): Choice | undefined {
  const next = waiting.get(form);
  waiting.delete(form);
  const value = placeOf(form);
  if (value) before.delete(value); // The screen says what it is now.
  // By now it may be what the value is, which the menu says with a button that sends nothing.
  return next?.isConnected && next.type === "submit" ? next : undefined;
}

/** The site was not told: the value stands as it did, and nothing more is sent. */
document.addEventListener("unsent", ({ target }) => {
  const form = target as HTMLFormElement;
  const value = placeOf(form);
  const was = value && before.get(value);
  waiting.delete(form);
  if (!was) return;
  value.replaceChildren(...was.shown);
  value.ariaLabel = was.label;
  before.delete(value);
});

// Another screen, or the same one with the answer: it says what the site knows, and what is still on its way stands there.
document.addEventListener("turned", () => {
  for (const [form, button] of waiting) {
    const value = placeOf(form);
    if (!value || !button.isConnected) waiting.delete(form);
    else {
      before.delete(value);
      standAs(form, button);
    }
  }
});
