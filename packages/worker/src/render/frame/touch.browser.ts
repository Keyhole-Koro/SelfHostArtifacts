import { hear, tell } from "./line.browser.ts";

/**
 * Tells the screen that the reader is at work in this frame, for paper-in-paper's layout gives more room to that paper.
 * It is told when the pointer is let go, so that the paper does not move under a click.
 */
export function tellOfTouches(): void {
  let last = 0;
  const touched = () => {
    const now = Date.now();
    if (now - last < 400) return;
    last = now;
    tell({ type: "artifact:touch" });
  };
  document.addEventListener("keydown", touched, true);
  document.addEventListener("pointerup", touched, true);
}

/** "/" leads to the search of the site from everywhere, so from a page that has no use for it too. */
export function passKeysOn(): void {
  window.addEventListener("keydown", (e) => {
    const { key, target } = e;
    if (key !== "/" || e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select")))
      return;
    e.preventDefault();
    tell({ type: "artifact:key", key });
  });
}

/**
 * When the reader has pressed something on the screen around the page, the browser forgets what had the keys in the
 * page. The screen says when they are the page's again (artifact:keys): then they go on where they were.
 */
export function takeKeysBack(): void {
  let last: EventTarget | null = null;
  document.addEventListener("focusin", ({ target }) => {
    last = target;
  });
  hear("artifact:keys", () => {
    const isFree = !document.activeElement || document.activeElement === document.body;
    if (isFree && last instanceof HTMLElement && last.isConnected) last.focus({ preventScroll: true });
  });
}
