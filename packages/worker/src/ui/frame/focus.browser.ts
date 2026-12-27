/**
 * Where the keys go. Something always has the focus: when it goes with the screen before, a part of the next one has it,
 * so that one goes on from there with the keyboard, and the keys scroll what one reads.
 */
import { all, on } from "../dom.browser.ts";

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

// A line that goes when what it stands for unfolds: the field or the first link in there has it then, or the text above
// that goes on.
on("click", ":is(.other, .others, .rest) > summary", (line, event) => {
  event.preventDefault();
  const fold = line.parentElement as HTMLDetailsElement;
  fold.open = true;
  const first = fold.querySelector<HTMLElement>("textarea, a");
  if (first) first.focus();
  else focusOn(fold.previousElementSibling as HTMLElement);
});

/** On what had it in a screen that one has left and comes back to. */
export const HAD_FOCUS = "data-had-focus";

const PARTS = [".mode", ".panel", ".chosen", ".left", ".right"];
/** What leads to other screens from around them. */
const WAYS = ".rail, .dock, .head, .tabs, .places";
/** On a field that asks for the focus, in the place of `autofocus` when no page loads. */
const ASKS = "data-asks";
const asking = () => document.querySelector<HTMLElement>(`[autofocus], [${ASKS}]`);
/**
 * A field that asks for the keys when its screen opens does not keep them out of sight. Whoever comes back to where they
 * had scrolled to goes on from there, and would write into it without seeing so. `panes`: what scrolls.
 */
export function leaveUnseen(panes: string): void {
  const field = document.activeElement;
  const pane = field?.closest<HTMLElement>(panes);
  if (!field?.matches(`[autofocus], [${ASKS}]`) || !pane) return;
  const [box, sight] = [field.getBoundingClientRect(), pane.getBoundingClientRect()];
  if (box.bottom <= sight.top || box.top >= sight.bottom) focusOn(pane.closest("main") ?? pane);
}

/**
 * Notes before the screen changes into `to` in which part of it the focus is. What it returns keeps it there, or gives it
 * to a field that has come and asks for it. Whoever has gone to another screen goes on in its centre, and whoever comes
 * back to one where they were.
 */
export function keepFocus(to: Element): () => void {
  // Safari would give it to the field once more when it draws the screen, wherever the reader has gone on by then.
  for (const field of all("[autofocus]", to)) {
    field.removeAttribute("autofocus");
    field.setAttribute(ASKS, "");
  }
  const focused = document.activeElement;
  const part = PARTS.find((one) => focused?.closest(one));
  const isOnItsWay = !!focused?.closest(WAYS);
  const [asked, centre] = [asking(), document.querySelector("main")];
  return () => {
    const before = document.querySelector<HTMLElement>(`[${HAD_FOCUS}]`);
    const asks = asking();
    before?.removeAttribute(HAD_FOCUS);
    // Whoever reads in a page that stays goes on reading there, whatever has closed around it.
    if (focused instanceof HTMLIFrameElement && document.activeElement === focused && !isLost()) return;
    if (before) before.focus({ preventScroll: true });
    else if (asks && asks !== asked) asks.focus();
    else if (part && isLost()) focusOn(document.querySelector<HTMLElement>(part));
    else if (isOnItsWay && !centre?.isConnected)
      focusOn(document.querySelector<HTMLElement>(".panel") ?? document.querySelector("main"));
  };
}
