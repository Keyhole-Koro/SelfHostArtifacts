import { tell } from "./line.browser.ts";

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
