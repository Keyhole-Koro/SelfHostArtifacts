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

// --- A board that is wider than the window is at the column that one has moved it to, also after a phone or a tablet
// was turned. On its side all columns may have room: the window moves the board then, and turned back it would be at
// another column than before. ---

/** The column that one has brought to the board's start, by its state, and the screen that it is on. */
let column: { state: string | undefined; at: string } | undefined;
/**
 * A board moves by the hand of its reader: after a press, a touch, the wheel or a key. After the window has changed, it
 * is the window that has moved it, also before it has said so (a browser may tell of the board first). A phone changes
 * its window once by itself, when the page has come.
 */
let isByHand = false;
let width = innerWidth;

/** Where the columns begin in a board. */
const startOf = (board: HTMLElement): number =>
  board.getBoundingClientRect().left + parseFloat(getComputedStyle(board).paddingLeft);
/** The first column that is in sight as a whole, or the last one of all. */
const firstIn = (board: HTMLElement): HTMLElement | undefined => {
  const columns = all(".column", board);
  const start = startOf(board);
  return columns.find((one) => one.getBoundingClientRect().left >= start - 2) ?? columns.at(-1);
};

document.addEventListener(
  "scroll",
  ({ target }) => {
    if (!isByHand || innerWidth !== width) return;
    if (!(target instanceof HTMLElement) || !target.matches(".board")) return;
    column = { state: firstIn(target)?.dataset["state"], at: location.pathname + location.search };
  },
  { capture: true, passive: true },
);
const byHand = () => {
  isByHand = true;
  width = innerWidth;
};
for (const type of ["pointerdown", "touchstart", "wheel", "keydown"])
  addEventListener(type, byHand, { capture: true, passive: true });
addEventListener("resize", () => {
  isByHand = false;
  width = innerWidth;
  if (column?.at !== location.pathname + location.search) return;
  for (const board of all(".board").filter(shows)) {
    const kept = all(".column", board).find((one) => one.dataset["state"] === column?.state);
    if (kept && kept !== firstIn(board)) board.scrollLeft += kept.getBoundingClientRect().left - startOf(board);
  }
});
