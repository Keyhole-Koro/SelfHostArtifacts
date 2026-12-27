import { hear, tell } from "./line.browser.ts";

/**
 * Tells the screen that the reader is at work in this frame, for paper-in-paper's layout gives more room to that paper,
 * and a key that the page says counts only then (Escape). It is told when the pointer is let go, so that the paper does
 * not move under a click: each time, for the reader may have pressed something on the screen since the last one, and
 * Safari goes on naming the frame that had the keys before. Of a key that is held down, a few times a second are enough.
 */
export function tellOfTouches(): void {
  let last = 0;
  const touched = (event: Event) => {
    const now = Date.now();
    if ((event as KeyboardEvent).repeat && now - last < 400) return;
    last = now;
    tell({ type: "artifact:touch" });
  };
  document.addEventListener("keydown", touched, true);
  document.addEventListener("pointerup", touched, true);
}

/** Whether the page has something of its own open that Escape closes. */
function hasOpen(): boolean {
  if (document.fullscreenElement) return true;
  try {
    return !!document.querySelector("dialog[open], :popover-open");
  } catch {
    return !!document.querySelector("dialog[open]"); // A browser that knows no popovers.
  }
}

/**
 * Keys that are for the screen around the page, wherever the reader has clicked last: "/" leads to the search of the
 * site, so from a page that has no use for it too, and Escape closes what is open there, unless it is the page's own.
 */
export function passKeysOn(): void {
  window.addEventListener("keydown", (e) => {
    const { key, target } = e;
    if (key !== "/" && key !== "Escape") return;
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey) return;
    if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select")))
      return;
    if (key === "Escape" && hasOpen()) return;
    e.preventDefault(); // Nobody else does something for the same press.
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
