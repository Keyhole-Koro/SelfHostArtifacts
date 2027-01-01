/**
 * What makes the frame feel like one place (ui/frame.ts): links and forms change the screen where it differs, the panes
 * fold, sheets on a phone close with a swipe, long lines fade out at their ends. All of it is a comfort: without this
 * script every link and every form still works.
 */
import "./comment.browser.ts";
import { AHEAD_COOKIE } from "./cookies.ts";
import "./copy.browser.ts";
import { all, elementOf, on, onceStyled, remember } from "./dom.browser.ts";
import "./frame/diagrams.browser.ts";
import "./frame/folds.browser.ts";
import { keepFresh } from "./frame/fresh.browser.ts";
import { spendPress } from "./frame/hand.browser.ts";
import "./frame/keys.browser.ts";
import { revealInLines } from "./frame/lines.browser.ts";
import "./frame/menus.browser.ts";
import "./frame/sheet-head.browser.ts";
import { calm, closeSheet, dropSheet, fold, isUp, phone, told } from "./frame/sheets.browser.ts";
import { pressedBy, take } from "./frame/taken.browser.ts";
import { toast } from "./frame/toast.browser.ts";
import {
  beganBeside,
  goingTo,
  type How,
  isNear,
  isShown,
  isSteppingBack,
  leadsBack,
  send,
  stepBack,
  turn,
} from "./frame/turn.browser.ts";
import "./frame/ways.browser.ts";
import { writeOn } from "./frame/writing.browser.ts";
import type { Way } from "./go.browser.ts";
import type { Lang } from "./lang.ts";
import { fullTime, shortTime, today } from "./when.ts";

const root = document.documentElement;

// --- Times: the server writes them for the clock that the browser told it last ---

const ahead = -new Date().getTimezoneOffset();
if (root.dataset["ahead"] !== String(ahead)) {
  remember(AHEAD_COOKIE, String(ahead));
  // What stands under the names of days has to be asked for again, unless the site cannot be told.
  if (document.querySelector("[data-days]") && document.cookie.includes(`${AHEAD_COOKIE}=${ahead}`)) location.reload();
  const clock = { now: Date.now(), ahead, lang: root.lang as Lang };
  for (const time of all<HTMLTimeElement>("time[title]")) {
    time.textContent = shortTime(time.dateTime, clock);
    time.title = fullTime(time.dateTime, clock);
  }
  for (const time of all<HTMLTimeElement>("time[data-whole]")) time.textContent = fullTime(time.dateTime, clock);
  for (const heading of all("[data-today]"))
    today(clock).forEach((words, i) => {
      heading.children[i]!.textContent = words;
    });
}

// --- Going somewhere ---

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  const target = elementOf(event.target);
  if (!target) return;
  const pane = target.closest<HTMLElement>("a[data-pane]");
  if (pane) {
    event.preventDefault();
    if (pane.ariaDisabled !== "true") void showOrFold(pane.dataset["pane"] as "left" | "right");
    return;
  }
  const link = target.closest<HTMLAnchorElement>("a[href]");
  if (!link) return linkOfRow(target)?.click();
  // In a text that one is writing, it is a part of that.
  if (link.isContentEditable) return;
  if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return;
  const href = link.getAttribute("href")!;
  if (href === "#") closeSheet();
  else if (href.startsWith("#"))
    return; // a sheet, which the style opens (:target)
  else if (link.matches("[data-choose-project]") && phone.matches) location.hash = "projects";
  else if (isNear(new URL(link.href))) void (backUp(link) || press(link));
  // The sheet in which another project was chosen does not stand open when one comes back.
  else return dropSheet();
  event.preventDefault();
});

// A link that says that it is a button is pressed like one: once, however long one holds the key.
on("keydown", "a[role=button]", (button: HTMLElement, event) => {
  if (event.key !== " ") return;
  event.preventDefault();
  if (!event.repeat) button.click();
});

/** Shows a pane, or folds it. Where there is no room beside a panel, that closes for it. */
async function showOrFold(side: "left" | "right"): Promise<void> {
  const wasUp = isUp(side);
  fold(side);
  const panel = document.querySelector<HTMLAnchorElement>(".panel [data-close]");
  if (wasUp || isUp(side) || !panel) return;
  await go(panel.href, "push", null, true);
  if (!isUp(side)) fold(side);
}

/**
 * A link is pressed: the screen turns to where it leads, and the link looks pressed until then. Pressed again meanwhile,
 * it is on its way already, and does not set out anew.
 */
function press(link: HTMLAnchorElement): Promise<void> {
  const address = addressOf(link);
  if (address !== location.href && address === goingTo()) return Promise.resolve(take(pressedBy(link)));
  return go(address, "push", heldBy(link), staysAtStep(link), link.matches("[data-give-up]"), pressedBy(link));
}

/**
 * The place where one already is, pressed again, is the way back up what one has read down there, as in the bars of the
 * apps of a phone: nothing is asked for. At the top it is a link like any other, and the screen comes anew.
 */
function backUp(link: HTMLAnchorElement): boolean {
  const read = document.querySelector("main");
  if (!read?.scrollTop || !link.matches(":is(.dock, .places, .tabs) [aria-current=page]")) return false;
  if (addressOf(link) !== location.href) return false;
  read.scrollTo({ top: 0, behavior: calm.matches ? "instant" : "smooth" });
  return true;
}

/** What stays where it is on the screen: the row that is pressed, and once more when that closes what it has opened. */
function heldBy(link: HTMLAnchorElement): Element | null {
  if (link.matches("[data-close]"))
    return document.querySelector("main :is(.row[aria-current], tr[aria-selected=true])");
  return link.closest("[data-open], tr") && link;
}

/** A row of a table is a link as a whole. */
const linkOfRow = (target: Element): HTMLAnchorElement | null =>
  getSelection()?.isCollapsed === false ? null : (target.closest("tr[data-row]")?.querySelector("a[href]") ?? null);

/**
 * Back takes one step out of what one has stepped into. So what one looks at beside a screen is one step at most, however
 * often one looks: a link that only changes what a step shows goes there in the place of that step. Such is one in a
 * switch (`.seg`), one that says so (`data-swap`), one that closes or gives up what is open, and any to the same screen
 * while something stands beside it. Only what opens beside a screen that has nothing there is a step of its own.
 */
const staysAtStep = (link: HTMLAnchorElement): boolean =>
  link.matches(".seg a, [data-swap], [data-close], [data-give-up], .grab, .shade") ||
  (link.pathname === location.pathname && isBesideOpen());
/** Something stands where the right pane does: a panel, or what was chosen in a list. */
const isBesideOpen = (): boolean => !!document.querySelector(".panel, .chosen");

/**
 * Where a link leads. On a phone, what stands beside a screen covers it: a link there that chooses what the screen shows
 * says where that is without what covers it (`data-alone`).
 */
const addressOf = (link: HTMLAnchorElement): string =>
  phone.matches && link.dataset["alone"] ? new URL(link.dataset["alone"], location.href).href : link.href;

/**
 * `inPlace`: in the place of this step. Where the step was opened from there, that is the step back, which is there at
 * once. `endsRound`: it leaves a form for the screen from which that was opened. If something stood beside that screen
 * then, the step with it is left as well. `pressed` is what the reader has pressed for it.
 */
function go(
  address: string,
  how: How,
  held?: Element | null,
  inPlace = false,
  endsRound = how === "replace",
  pressed?: Element,
): Promise<void> {
  clearTimeout(soon); // whoever goes on has left the search
  take(pressed);
  if (inPlace && leadsBack(address)) return stepBack().then(() => turn(location.href, "back", held, false, pressed));
  if (endsRound && beganBeside(address))
    return stepBack().then(() => go(address, how, held, inPlace, endsRound, pressed));
  return turn(address, how, held, inPlace, pressed);
}

addEventListener("popstate", () => {
  if (!isShown() && !isSteppingBack()) void go(location.href, "back");
});

// The script of a screen leads somewhere (go.browser.ts).
document.addEventListener("go", (event) => {
  const { address, how } = (event as CustomEvent<Way>).detail;
  void go(address, how);
});

document.addEventListener("submit", (event) => {
  const form = event.target as HTMLFormElement;
  if (event.defaultPrevented || !form.matches("[data-soft]")) return;
  event.preventDefault();
  if (form.method === "get") return find(form);
  void send(form, event.submitter as HTMLElement | null);
});

/**
 * A form that asks for another screen. While one goes on writing in it, the way back leads to where one began. One that
 * only changes what its step shows says so (`data-swap`), as a link does: the two versions that are compared.
 */
function find(form: HTMLFormElement): void {
  const query = new URLSearchParams(new FormData(form) as unknown as Record<string, string>);
  for (const [name, value] of [...query]) if (!value.trim()) query.delete(name);
  const now = new URLSearchParams(location.search);
  // What stands open beside the list need not be among what is found, but is among all.
  if (now.has("open") && !query.has("q")) query.set("open", now.get("open")!);
  const url = new URL(form.action);
  url.search = query.toString();
  const inPlace = isBesideOpen() || form.matches("[data-swap]");
  if (url.href !== goingTo()) void go(url.href, now.has("q") ? "replace" : "push", null, inPlace);
}

let soon: ReturnType<typeof setTimeout> | undefined;
/** Some fields find by themselves: as soon as one stops writing for a moment, and never in the middle of a Japanese word. */
for (const wrote of ["input", "compositionend"] as const)
  document.addEventListener(wrote, (event) => {
    const field = event.target as HTMLInputElement;
    if (!field.matches("[data-live]")) return;
    clearTimeout(soon);
    if (!(event as InputEvent).isComposing) soon = setTimeout(() => find(field.form!), 250);
  });

// --- Menus (details[data-menu]) close with a choice, on a press elsewhere, and on Escape ---

const menus = () => all<HTMLDetailsElement>("details[data-menu][open]");
// A press beside a menu closes it, and does nothing else: whatever lies there was not what the reader looked at.
document.addEventListener("pointerdown", (event) => {
  const beside = menus().filter((menu) => !menu.contains(event.target as Node));
  for (const menu of beside) menu.open = false;
  if (beside.length) spendPress();
});
// A press on a page in its frame is not heard here. The page says so itself (pages/script/).
document.addEventListener("touched", () => {
  for (const menu of menus()) menu.open = false;
});
// Nor is one on any other frame, which may tell nothing of it, such as the page as it becomes beside its code. The
// window says that the keys have gone into a frame.
addEventListener("blur", () => {
  if (document.activeElement instanceof HTMLIFrameElement) for (const menu of menus()) menu.open = false;
});
document.addEventListener("click", (event) => {
  const menu = elementOf(event.target)?.closest("a, button")?.closest<HTMLDetailsElement>("details[data-menu]");
  if (menu) shut(menu);
});
// One that opens at the end of a pane is in sight as a whole, and one is in the field that it is for. So is a line that
// opens in its place (.opens), and what opens in that: all of it where it fits, and else from its beginning. A small line
// that unfolds more (.fold) has brought that in sight itself, in one calm movement (frame/folds.browser.ts).
document.addEventListener(
  "toggle",
  ({ target }) => {
    const menu = target as HTMLDetailsElement;
    if (menu.open && menu.closest(".opens") && !menu.matches(".fold")) menu.scrollIntoView({ block: "nearest" });
    if (!menu.open || !menu.matches("[data-menu]")) return;
    menu.querySelector(".pop")?.scrollIntoView({ block: "nearest" });
    menu.querySelector<HTMLElement>(".pop textarea")?.focus({ preventScroll: true });
  },
  true,
);
// What was written in one, and did not go through, is in sight again.
for (const failed of ["refused", "unsent"])
  document.addEventListener(failed, (event) => {
    const form = event.target as HTMLFormElement;
    const menu = form.closest<HTMLDetailsElement>("details[data-menu]");
    if (menu && form.querySelector("textarea, input:not([type=hidden])")) menu.open = true;
  });
function shut(menu: HTMLDetailsElement): void {
  menu.open = false;
  menu.querySelector("summary")?.focus({ preventScroll: true });
}

/** One thing at a time, the innermost first: the words of a search, a menu, a sheet, what stands beside the centre. */
document.addEventListener("keydown", (event) => {
  // While one composes a word the key belongs to that, which Safari says by the number alone.
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
  const field = event.target as HTMLInputElement;
  const [menu] = menus();
  const beside = document.querySelector<HTMLAnchorElement>("a[data-close]");
  if (field.matches("input[data-live]") && field.value) {
    field.value = "";
    find(field.form!);
  } else if (menu) shut(menu);
  else if (!closeSheet()) {
    if (!beside) return;
    beside.click();
  }
  event.preventDefault(); // It has closed something, and nobody else does so for the same press.
});

// --- Whatever a screen has ---

function drawn(): void {
  told();
  revealInLines();
  writeOn();
  toast();
}
document.addEventListener("turned", drawn);
onceStyled(drawn);
// Only after that the sheet is there that the address names. Where the style has come late, Safari takes until then.
addEventListener("load", () => setTimeout(drawn));
keepFresh();
