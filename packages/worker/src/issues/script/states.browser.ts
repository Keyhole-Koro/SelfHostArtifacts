/** Another state for an issue, from a menu at its icon in a list. */
import { ISSUE_STATES, type IssueState, STATE_NAMES } from "@artifact/shared/issue-states";
import { all, csrf, find, make } from "../../ui/dom.browser.ts";
import { change } from "./send.browser.ts";

/** `from` is the issue's button or card, which looks busy until the page shows the state. */
export async function move(key: string, state: string, from: HTMLElement): Promise<void> {
  const row = from.closest("li") ?? from;
  const back = location.pathname + location.search;
  row.classList.add("busy");
  await change(`/issues/${key}`, new URLSearchParams({ csrf: csrf(), state, back }), from);
  row.classList.remove("busy");
}

/** The menu, and the button that it is at. */
let open: { menu: HTMLElement; button: HTMLElement } | undefined;

export function closeStateMenu(): void {
  open?.menu.remove();
  open = undefined;
}

export function toggleStateMenu(button: HTMLElement): void {
  const again = open?.button === button;
  closeStateMenu();
  if (again) return;
  const items = ISSUE_STATES.map((state) => menuItem(state, button));
  const menu = make("div", { className: "menu-state", role: "menu" }, ...items);
  open = { menu, button };
  document.body.append(menu);
  place(menu, button);
  find("[aria-checked=true]", menu).focus({ preventScroll: true });
}

function menuItem(state: IssueState, button: HTMLElement): HTMLButtonElement {
  const { stateOf = "", state: now } = button.dataset;
  const item = make("button", { type: "button", role: "menuitemradio", ariaChecked: String(state === now) });
  item.innerHTML = `<svg class="st st-${state}" width="15" height="15" aria-hidden="true"><use href="#st-${state}"/></svg>`;
  item.append(STATE_NAMES[state]);
  item.onclick = () => {
    closeStateMenu();
    if (state !== now) return move(stateOf, state, button);
  };
  return item;
}

/** Below the button, or above it where there is no room, and inside the window. */
function place(menu: HTMLElement, button: HTMLElement): void {
  const { top, bottom, left } = button.getBoundingClientRect();
  const { offsetHeight: height, offsetWidth: width } = menu;
  const below = bottom + height + 8 < innerHeight || top < height + 8;
  menu.style.top = `${scrollY + (below ? bottom + 4 : top - height - 4)}px`;
  menu.style.left = `${scrollX + Math.max(8, Math.min(left, innerWidth - width - 8))}px`;
}

/** Tells whether the menu is open: then the keys are for it. */
export function stateMenuKey(e: KeyboardEvent): boolean {
  if (!open) return false;
  const { menu, button } = open;
  const items = all("button", menu);
  const at = items.findIndex((item) => item.matches(":focus"));
  if (e.key === "Escape") {
    closeStateMenu();
    button.focus();
  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    items.at(e.key === "ArrowDown" ? (at + 1) % items.length : at - 1)!.focus();
  }
  return true;
}
