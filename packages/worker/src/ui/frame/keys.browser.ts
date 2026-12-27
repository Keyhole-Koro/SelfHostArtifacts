/**
 * Single keys: "/" goes to the field that finds something, "c" begins a new issue or page. What a key presses says so itself
 * (aria-keyshortcuts), so a key does nothing on a screen that has no such thing. And the keys that go through a list.
 */
import { all, elementOf, setWalks } from "../dom.browser.ts";

document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
  const within = elementOf(event.target);
  if (within?.matches("input, textarea, select") || (within as HTMLElement | null)?.isContentEditable) return;
  const those = all(`[aria-keyshortcuts="${CSS.escape(event.key)}"]`).filter((one) => one.checkVisibility());
  // The search of the whole site is for the screens that have none of their own.
  const pressed = those.find((one) => one.closest("main")) ?? those[0];
  if (!pressed) return;
  event.preventDefault();
  if (pressed instanceof HTMLInputElement) {
    pressed.select();
    pressed.scrollIntoView({ block: "nearest" }); // where one has scrolled away from it
  } else pressed.click();
});

/**
 * The rows that one reads down: the places and the tree of pages in the left pane, a list of issues or of pages, and the
 * link to all of them under it.
 */
const ROWS = "a.row, .rows + a.more, tr[data-row] td:first-child a[href]";
/** One list of them. A pane may have several, one under the other. */
const LIST = "nav, section";

/** Where a key leads from a row: the arrows down and up the pane, Home and End to the ends of the row's own list. */
function rowFrom(row: HTMLElement, key: string): HTMLElement | undefined {
  const rows = all(ROWS, row.closest<HTMLElement>(".pane, main") ?? document.body).filter((one) =>
    one.checkVisibility(),
  );
  const list = rows.filter((one) => one.closest(LIST) === row.closest(LIST));
  const at = rows.indexOf(row);
  if (key === "ArrowDown") return rows[at + 1];
  if (key === "ArrowUp") return rows[at - 1];
  return key === "Home" ? list[0] : list.at(-1);
}

// With a row that has the focus, the arrow keys go from row to row, and Home and End to the first and the last. Enter
// opens the row, as it does any link, and the keys stay on it: the next arrow goes on. Anywhere else these keys scroll.
document.addEventListener("keydown", (event) => {
  const row = elementOf(event.target) as HTMLElement | null;
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) || !row?.matches(ROWS)) return;
  if (event.defaultPrevented || event.isComposing) return;
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  // At an end it stays: one sees that there is no more.
  const next = rowFrom(row, event.key) ?? row;
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest" }); // below the places that stay at the top of the pane (style/frame.css)
  setWalks(true);
});
// Whoever leaves the row has left the list: with Tab, with the pointer, or because something else has asked for the keys.
document.addEventListener("focusout", () => setWalks(false));
