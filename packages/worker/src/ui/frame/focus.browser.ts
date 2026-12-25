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

/** On what had it in a screen that one has left and comes back to. */
export const HAD_FOCUS = "data-had-focus";

const PARTS = [".mode", ".panel", ".chosen", ".left", ".right"];
/** What leads to other screens from around them. */
const WAYS = ".rail, .dock, .head, .tabs, .places";
const asking = () => document.querySelector<HTMLElement>("[autofocus]");
/**
 * Notes before the screen changes in which part of it the focus is. What it returns keeps it there, or gives it to a field
 * that has come and asks for it: the browser does that only for a page that loads. Whoever has gone to another screen goes
 * on in its centre, and whoever comes back to one where they were.
 */
export function keepFocus(): () => void {
  const focused = document.activeElement;
  const part = PARTS.find((one) => focused?.closest(one));
  const isOnItsWay = !!focused?.closest(WAYS);
  const [asked, centre] = [asking(), document.querySelector("main")];
  return () => {
    const before = document.querySelector<HTMLElement>(`[${HAD_FOCUS}]`);
    const asks = asking();
    before?.removeAttribute(HAD_FOCUS);
    if (before) before.focus({ preventScroll: true });
    else if (asks && asks !== asked) asks.focus();
    else if (part && isLost()) focusOn(document.querySelector<HTMLElement>(part));
    else if (isOnItsWay && !centre?.isConnected)
      focusOn(document.querySelector<HTMLElement>(".panel") ?? document.querySelector("main"));
  };
}
