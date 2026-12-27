/**
 * Single keys: "/" goes to the field that finds something, "c" begins a new issue or page. What a key presses says so itself
 * (aria-keyshortcuts), so a key does nothing on a screen that has no such thing. And the keys that go through a list,
 * and Tab, which leads from the row of an issue into what that has opened beside the list.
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

// --- The issue beside a list ---

/** What Tab leads to. */
const REACHED = "a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex]";
const reached = (within: ParentNode): HTMLElement[] =>
  all(REACHED, within).filter(
    (one) => one.tabIndex >= 0 && !one.matches(":disabled, [inert] *") && one.checkVisibility(),
  );
/** The row whose issue stands beside the list. */
const OPEN_ROW = '.row[data-open][aria-current="true"], tr[aria-selected="true"] a[data-open]';

/** The row from which one has gone into the issue, to which the way back leads. */
let cameFrom: Element | undefined;

// The issue stands after the whole list in the page, which can be fifty rows: nobody would get there with the keys. So it
// comes right after its row for them: Tab on the row leads into it, Tab at its end to what follows the row, and Shift
// with Tab the same way back. The focus stays in the list when an issue opens, for whoever looks through that.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Tab" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const pane = document.querySelector<HTMLElement>("aside.chosen");
  const active = document.activeElement;
  if (!pane || !active) return;
  const inside = reached(pane);
  const row =
    (cameFrom?.isConnected && cameFrom.matches(OPEN_ROW) ? cameFrom : null) ?? document.querySelector(OPEN_ROW);
  if (!inside.length || !row) return;
  const around = reached(document).filter((one) => !pane.contains(one));
  const after = around[around.indexOf(row as HTMLElement) + 1];
  let to: Element | undefined;
  if (!event.shiftKey && active.matches(OPEN_ROW)) to = inside[0];
  else if (!event.shiftKey && active === inside.at(-1)) to = after;
  else if (event.shiftKey && (active === inside[0] || active === pane)) to = row;
  else if (event.shiftKey && active === after) to = inside.at(-1);
  if (!(to instanceof HTMLElement)) return;
  if (active.matches(OPEN_ROW)) cameFrom = active;
  event.preventDefault();
  to.focus();
});
