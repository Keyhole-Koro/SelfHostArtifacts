/**
 * What makes the frame feel like one place (ui/frame.ts): inside a project, links and forms change the screen where it
 * differs, the panes fold, sheets on a phone close with a swipe, long lines fade out at their ends. All of it is a
 * comfort: without this script every link and every form still works.
 */
import { AHEAD_COOKIE, FOLDED_COOKIE } from "./cookies.ts";
import "./copy.browser.ts";
import { all, elementOf } from "./dom.browser.ts";
import { keepFresh } from "./frame/fresh.browser.ts";
import { isNear, send, turn } from "./frame/turn.browser.ts";
import type { Lang } from "./lang.ts";
import { fullTime, shortTime, today } from "./when.ts";

const root = document.documentElement;
const phone = matchMedia("(max-width: 700px)");
const wide = matchMedia("(min-width: 1000px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

const remember = (name: string, value: string) => {
  // biome-ignore lint/suspicious/noDocumentCookie: Safari has no cookieStore before 18.4, and nothing in it needs escaping.
  document.cookie = `${name}=${value}; path=/; max-age=34560000; samesite=lax`;
};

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
    return fold(pane.dataset["pane"] as "left" | "right");
  }
  const link = target.closest<HTMLAnchorElement>("a[href]") ?? linkOfRow(target);
  if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
  if (link.getAttribute("href") === "#") {
    event.preventDefault();
    return closeSheet();
  }
  if (link.getAttribute("href")!.startsWith("#")) return; // A sheet, which the style opens (:target).
  if (link.matches("[data-choose-project]") && phone.matches) {
    event.preventDefault();
    location.hash = "projects";
    return;
  }
  const url = new URL(link.href);
  if (!isNear(url)) return;
  event.preventDefault();
  void turn(link.href, { held: link.closest("[data-open], tr") ? link : null });
});

/** A row of a table is a link as a whole. */
const linkOfRow = (target: Element): HTMLAnchorElement | null =>
  getSelection()?.isCollapsed === false ? null : (target.closest("tr[data-row]")?.querySelector("a[href]") ?? null);

addEventListener("popstate", () => {
  if (isNear(new URL(location.href)) && !location.hash) void turn(location.href, { how: "stay" });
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
  clearTimeout(soon);
  const query = new URLSearchParams(new FormData(form) as unknown as Record<string, string>);
  for (const [name, value] of [...query]) if (!value.trim()) query.delete(name);
  const url = new URL(form.action);
  url.search = query.toString();
  if (url.href !== location.href)
    void turn(url.href, { how: new URLSearchParams(location.search).has("q") ? "replace" : "push" });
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

// --- Panes ---

const project = () => document.querySelector<HTMLElement>(".proj");

/** On a wide screen a folded pane stays folded in this browser; on a narrower one it comes and goes. */
function fold(pane: "left" | "right"): void {
  const it = project();
  if (!it) return;
  if (wide.matches) {
    it.classList.toggle(`folded-${pane}`);
    const folded = ["left", "right"].map((one) => `${one}:${it.classList.contains(`folded-${one}`) ? 1 : 0}`);
    remember(FOLDED_COOKIE, folded.join(","));
  } else {
    it.querySelector(".left")?.classList.toggle("open");
  }
  told();
}

/** After the panes have come or gone in any way: the buttons say it, and a sheet is ready for the next pull. */
function told(): void {
  for (const button of all("a[data-pane]")) {
    const pane = project()?.querySelector(`.${button.dataset["pane"]}`);
    button.ariaExpanded = String(!!pane && getComputedStyle(pane).display !== "none");
  }
  if (!pull) for (const sheet of all(".sheet")) sheet.style.translate = "";
  cover();
  fades();
}
addEventListener("hashchange", told);

// --- Sheets on a phone ---

/** The one on top: what was chosen closes by its own link, one that was asked for goes back to where it was not. */
function closeSheet(): void {
  const open = document.querySelector(".left.open");
  open?.classList.remove("open");
  if (open) told();
  else if (location.hash) history.back();
}

/** What had the focus before a sheet came up. */
let before: HTMLElement | undefined;

/** What lies behind a sheet is out of reach, for the keyboard and for who hears the screen too. */
function cover(): void {
  const sheets = phone.matches ? all(".sheet:is(:target, .open, .chosen, .panel)") : [];
  const sheet = sheets.find((one) => one.matches(":target, .open")) ?? sheets[0];
  const focused = document.activeElement as HTMLElement;
  for (const part of all(".rail, .dock, .head, .pane, .panel, .foot, .mode")) part.inert = !!sheet && part !== sheet;
  if (sheet && !sheet.contains(focused)) {
    before ??= focused;
    sheet.tabIndex = -1;
    sheet.focus({ preventScroll: true });
  } else if (!sheet && before) {
    if (before.isConnected) before.focus({ preventScroll: true });
    before = undefined;
  }
}

/** A sheet that is pulled down at its upper edge. */
let pull: { sheet: HTMLElement; grab: HTMLAnchorElement; from: number; down: number } | undefined;
document.addEventListener("pointerdown", (event) => {
  const grab = elementOf(event.target)?.closest<HTMLAnchorElement>(".grab");
  if (!grab) return;
  grab.setPointerCapture(event.pointerId);
  pull = { sheet: grab.closest<HTMLElement>(".sheet")!, grab, from: event.clientY, down: 0 };
  pull.sheet.classList.add("pulled");
});
document.addEventListener("pointermove", (event) => {
  if (!pull) return;
  pull.down = Math.max(0, event.clientY - pull.from);
  pull.sheet.style.translate = `0 ${pull.down}px`;
});
for (const end of ["pointerup", "pointercancel"])
  document.addEventListener(end, async () => {
    if (!pull) return;
    const { sheet, grab, down } = pull;
    pull = undefined;
    sheet.classList.remove("pulled");
    // The browser takes the end of a pull with a mouse for a click, too.
    if (down) {
      const drop = (event: Event) => {
        if (!event.isTrusted) return; // our own, below
        event.preventDefault();
        event.stopPropagation();
      };
      addEventListener("click", drop, true);
      setTimeout(() => removeEventListener("click", drop, true));
    }
    const closes = end === "pointerup" && down > 80;
    sheet.style.translate = closes ? "0 100%" : "";
    if (!closes) return;
    await Promise.allSettled(sheet.getAnimations().map(({ finished }) => finished));
    grab.click();
  });
// With a mouse, and with a long press on an iPad, a link would be carried away instead.
document.addEventListener("dragstart", (event) => {
  if (pull) event.preventDefault();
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
// One that opens at the end of a pane is in sight as a whole.
document.addEventListener(
  "toggle",
  ({ target }) => {
    const menu = target as HTMLDetailsElement;
    if (menu.open && menu.matches("[data-menu]")) menu.querySelector(".pop")?.scrollIntoView({ block: "nearest" });
  },
  true,
);
function shut(menu: HTMLDetailsElement): void {
  menu.open = false;
  menu.querySelector("summary")?.focus({ preventScroll: true });
}

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  const [menu] = menus();
  if (menu) return shut(menu);
  if (location.hash || document.querySelector(".left.open")) return closeSheet();
  document.querySelector<HTMLAnchorElement>("a[data-close]")?.click();
});

// --- Lines that go on beyond their place ---

const LINES = ".facts, .foot, .chips, .tabs";
function fades(): void {
  for (const line of all(LINES)) {
    line.classList.toggle("goes-on", line.scrollLeft + line.clientWidth < line.scrollWidth - 2);
    line.classList.toggle("came-from", line.scrollLeft > 2);
  }
}
document.addEventListener("scroll", (event) => elementOf(event.target)?.matches(LINES) && fades(), true);
addEventListener("resize", told);

/** What is chosen in such a line is in sight. */
function reveal(): void {
  for (const chosen of all(".chips [aria-current], .tabs [aria-current]")) {
    const line = chosen.closest<HTMLElement>(LINES)!;
    const [from, to] = [chosen.offsetLeft - line.offsetLeft, chosen.offsetWidth];
    if (from < line.scrollLeft || from + to > line.scrollLeft + line.clientWidth)
      line.scrollLeft = from - line.clientWidth / 2 + to / 2;
  }
}

// --- Whatever a screen has ---

/** A field is as high as what is written in it, also where the browser cannot do that by itself. */
function grow(field: Element | null): void {
  if (!(field instanceof HTMLTextAreaElement) || CSS.supports("field-sizing", "content")) return;
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight}px`;
}
document.addEventListener("input", (event) => grow(event.target as Element));

let going: ReturnType<typeof setTimeout> | undefined;
/** The line that says what was done goes by itself, and a reload does not say it again. */
function toast(): void {
  const url = new URL(location.href);
  if (url.searchParams.has("did")) {
    url.searchParams.delete("did");
    history.replaceState(null, "", url);
  }
  clearTimeout(going);
  const line = document.querySelector<HTMLElement>(".toast");
  if (!line) return;
  const under = all(".mode, .dock").find((bar) => getComputedStyle(bar).display !== "none");
  if (under) line.style.bottom = `${innerHeight - under.getBoundingClientRect().top + 12}px`;
  going = setTimeout(() => line.remove(), line.querySelector("button, a") ? 8000 : 4000);
}

function drawn(): void {
  told();
  reveal();
  toast();
}
document.addEventListener("turned", drawn);
// Safari does not wait for the style before it runs this, and without it nothing is where it will be.
if (document.styleSheets.length) drawn();
else addEventListener("load", drawn);
keepFresh();
if (!calm.matches) root.classList.add("lively");
