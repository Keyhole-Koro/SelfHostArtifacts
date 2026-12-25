/** What comes into sight by itself: what is chosen somewhere, and the place at which one begins to look. */
import { all } from "../dom.browser.ts";

const CHOSEN = ":is(.rail .all, .left, .board) a[aria-current]";
let chosenBefore: (string | null)[] = [];
let begunAt = "";

export function reveal(): void {
  // What is chosen in the rail, in the left pane or on a board: as soon as it is, or as they come up.
  const chosen = all(CHOSEN).filter(shows);
  for (const one of chosen) if (!chosenBefore.includes(one.getAttribute("href"))) bring(one);
  chosenBefore = chosen.map((one) => one.getAttribute("href"));

  // Where one begins to look in each pane (fronts/view.ts), once. In a narrow window they are all in one, and the first
  // has the last word.
  const at = location.pathname + location.search;
  if (at === begunAt) return;
  begunAt = at;
  for (const first of all(".pane [data-first]").filter(shows).reverse()) {
    const { top } = first.getBoundingClientRect();
    const pane = first.closest(".pane")!.getBoundingClientRect();
    if (top < pane.top || top > pane.top + pane.height / 2) first.scrollIntoView({ block: "start", inline: "nearest" });
  }
}

const shows = (one: HTMLElement): boolean => one.getClientRects().length > 0;

/** What was out of sight comes to the middle, with what stands around it. */
export function bring(one: HTMLElement): void {
  const { top } = one.getBoundingClientRect();
  one.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (Math.abs(one.getBoundingClientRect().top - top) > one.offsetHeight) one.scrollIntoView({ block: "center" });
}
