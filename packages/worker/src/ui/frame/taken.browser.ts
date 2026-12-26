/**
 * What was pressed, and is on its way: it looks pressed (`aria-busy`) from the press until what it has asked for is there,
 * or does not come. So the answer to a press is at the thing itself and at once, however slow the line is.
 */

let taken: Element | undefined;

/** Marks what was pressed, in the place of what was before. */
export function take(pressed: Element | null | undefined): void {
  letGo();
  if (!pressed) return;
  taken = pressed;
  pressed.ariaBusy = "true";
}

export function letGo(): void {
  if (taken) taken.ariaBusy = null;
  taken = undefined;
}

/** What shows that a link is taken: the row of a table that is a link as a whole, or the link. */
export const pressedBy = (link: Element): Element => link.closest("tr[data-row]") ?? link;
