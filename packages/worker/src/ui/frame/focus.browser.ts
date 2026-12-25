/**
 * Where the keys go. Something always has the focus: when it goes with the screen before, a part of the next one has it,
 * so that one goes on from there with the keyboard, and the keys scroll what one reads.
 */

/** Whether nothing has it that one could see and use. */
export function isLost(): boolean {
  const one = document.activeElement;
  return !one || one === document.body || !one.checkVisibility() || one.matches(":disabled");
}

/** Gives it to a part of the screen, which is no link and no field. */
export function focusOn(part: HTMLElement | null): void {
  if (!part) return;
  part.tabIndex = -1;
  part.focus({ preventScroll: true });
}

const PARTS = [".mode", ".panel", ".chosen", ".left", ".right"];
/** Notes before the screen changes in which part of it the focus is. What it returns keeps it there. */
export function keepFocus(): () => void {
  const part = PARTS.find((one) => document.activeElement?.closest(one));
  return () => {
    if (part && isLost()) focusOn(document.querySelector<HTMLElement>(part));
  };
}
