/**
 * A sheet on a phone under what pulls it: at its grip (sheets.browser.ts) or on its head (sheet-head.browser.ts). It
 * follows downwards, and goes when it is let go far enough down. One that `lifts` has two heights, as the card at a
 * passage: pulled up it shows more of a long thread, pulled down from there it is as it came, and from there it goes.
 */

/** From here on a sheet goes when it is let go. */
const GONE = 80;
/** And so far brings one that lifts to its other height. */
const LIFTED = 40;

const lifts = (sheet: HTMLElement): boolean => sheet.matches(".lifts");
const isHigh = (sheet: HTMLElement): boolean => sheet.matches(".high");

/** The sheet is so far `down` from where the pull began: upwards it is less than nothing. */
export function followPull(sheet: HTMLElement, down: number): void {
  sheet.classList.add("pulled");
  sheet.style.translate = `0 ${Math.max(0, down)}px`;
  // How much higher it is meanwhile: its style keeps that between its two heights.
  if (lifts(sheet)) sheet.style.setProperty("--lift", `${Math.max(0, -down)}px`);
}

/**
 * It is let go so far down, or the pull has come to nothing (`isOver`). Resolves to whether it goes: then it is out of
 * sight, and whoever pulled closes it.
 */
export async function endPull(sheet: HTMLElement, down: number, isOver = false): Promise<boolean> {
  const from = sheet.getBoundingClientRect().top;
  sheet.classList.remove("pulled");
  sheet.style.removeProperty("--lift");
  const wasHigh = isHigh(sheet);
  // From its full height a short pull leads to the height that it came with, and a long one away.
  const goes = !isOver && down > (wasHigh ? sheet.offsetHeight / 2 : GONE);
  if (lifts(sheet) && !isOver && !goes) {
    const height = sheet.offsetHeight;
    sheet.classList.toggle("high", wasHigh ? down <= LIFTED : down < -LIFTED);
    // One that has all of its thread in sight has no other height to be at.
    if (!wasHigh && sheet.offsetHeight === height) sheet.classList.remove("high");
  }
  if (isHigh(sheet) !== wasHigh) glide(sheet, from);
  sheet.style.translate = goes ? "0 100%" : "";
  if (goes) await Promise.allSettled(sheet.getAnimations().map(({ finished }) => finished));
  return goes;
}

/** Its upper edge goes from where the hand has left it to where it belongs now, and does not leap there. */
function glide(sheet: HTMLElement, from: number): void {
  sheet.classList.add("pulled");
  sheet.style.translate = "";
  sheet.style.translate = `0 ${from - sheet.getBoundingClientRect().top}px`;
  sheet.getBoundingClientRect();
  sheet.classList.remove("pulled");
}
