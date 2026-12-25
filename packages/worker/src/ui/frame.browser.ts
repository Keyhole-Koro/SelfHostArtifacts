/**
 * What makes the frame feel like one place (ui/frame.ts): inside a project, links and forms change the screen where it
 * differs, the panes fold, sheets on a phone close with a swipe, long lines fade out at their ends. All of it is a
 * comfort: without this script every link and every form still works.
 */
import { AHEAD_COOKIE } from "./cookies.ts";
import { all, elementOf, remember } from "./dom.browser.ts";
import { keepFresh } from "./frame/fresh.browser.ts";
import { reveal } from "./frame/lines.browser.ts";
import { phrases } from "./frame/phrases.browser.ts";
import { closeSheet, dropSheet, fold, phone, told } from "./frame/sheets.browser.ts";
import { toast } from "./frame/toast.browser.ts";
import { goingTo, type How, isNear, isShown, send, turn } from "./frame/turn.browser.ts";
import type { Lang } from "./lang.ts";
import { fullTime, shortTime } from "./when.ts";

const root = document.documentElement;

// --- Times: the server writes them for the clock that the browser told it last ---

const ahead = -new Date().getTimezoneOffset();
if (root.dataset["ahead"] !== String(ahead)) {
  remember(AHEAD_COOKIE, String(ahead));
  const clock = { now: Date.now(), ahead, lang: root.lang as Lang };
  for (const time of all<HTMLTimeElement>("time[title]")) {
    time.textContent = shortTime(time.dateTime, clock);
    time.title = fullTime(time.dateTime, clock);
  }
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
    return fold(pane.dataset["pane"] as "left" | "right");
  }
  const link = target.closest<HTMLAnchorElement>("a[href]") ?? linkOfRow(target);
  if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
  const href = link.getAttribute("href")!;
  if (href === "#") closeSheet();
  else if (href.startsWith("#"))
    return; // a sheet, which the style opens (:target)
  else if (link.matches("[data-choose-project]") && phone.matches) location.hash = "projects";
  else if (isNear(new URL(link.href))) go(link.href, "push", link.closest("[data-open], tr") && link);
  // The sheet in which another project was chosen does not stand open when one comes back.
  else return dropSheet();
  event.preventDefault();
});

/** A row of a table is a link as a whole. */
const linkOfRow = (target: Element): HTMLAnchorElement | null =>
  getSelection()?.isCollapsed === false ? null : (target.closest("tr[data-row]")?.querySelector("a[href]") ?? null);

function go(address: string, how: How, held?: Element | null): void {
  clearTimeout(soon); // whoever goes on has left the search
  void turn(address, how, held);
}

addEventListener("popstate", () => {
  if (!isShown()) go(location.href, "back");
});

document.addEventListener("submit", (event) => {
  const form = event.target as HTMLFormElement;
  if (event.defaultPrevented || !form.matches("[data-soft]")) return;
  event.preventDefault();
  if (form.method === "get") return find(form);
  void send(form, event.submitter as HTMLElement | null);
});

/** A form that asks for another screen. While one goes on writing in it, the way back leads to where one began. */
function find(form: HTMLFormElement): void {
  const query = new URLSearchParams(new FormData(form) as unknown as Record<string, string>);
  for (const [name, value] of [...query]) if (!value.trim()) query.delete(name);
  const url = new URL(form.action);
  url.search = query.toString();
  if (url.href !== goingTo()) go(url.href, new URLSearchParams(location.search).has("q") ? "replace" : "push");
}

let soon: ReturnType<typeof setTimeout> | undefined;
/** Some fields find while one writes: as soon as one stops for a moment, and never in the middle of a Japanese word. */
for (const wrote of ["input", "compositionend"] as const)
  document.addEventListener(wrote, (event) => {
    const field = event.target as HTMLInputElement;
    if (!field.matches("[data-live]")) return;
    clearTimeout(soon);
    if (!(event as InputEvent).isComposing) soon = setTimeout(() => find(field.form!), 250);
  });

// --- Menus (details[data-menu]) close with a choice, on a press elsewhere, and first of all on Escape ---

const menus = () => all<HTMLDetailsElement>("details[data-menu][open]");
document.addEventListener("pointerdown", (event) => {
  for (const menu of menus()) if (!menu.contains(event.target as Node)) menu.open = false;
});
document.addEventListener("click", (event) => {
  const menu = elementOf(event.target)?.closest("a, button")?.closest<HTMLDetailsElement>("details[data-menu]");
  if (menu) shut(menu);
});
function shut(menu: HTMLDetailsElement): void {
  menu.open = false;
  menu.querySelector("summary")?.focus({ preventScroll: true });
}

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  const [menu] = menus();
  if (menu) shut(menu);
  else if (!closeSheet()) document.querySelector<HTMLAnchorElement>("a[data-close]")?.click();
});

// --- Whatever a screen has ---

/** A field is as high as what is written in it, also where the browser cannot do that by itself. */
function grow(field: Element | null): void {
  if (!(field instanceof HTMLTextAreaElement) || CSS.supports("field-sizing", "content")) return;
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight}px`;
}
document.addEventListener("input", (event) => grow(event.target as Element));

function drawn(): void {
  told();
  reveal();
  toast();
}
document.addEventListener("turned", drawn);
phrases(document);
drawn();
keepFresh();
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) root.classList.add("lively");
