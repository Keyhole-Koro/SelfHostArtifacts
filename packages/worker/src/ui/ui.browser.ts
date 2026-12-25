/**
 * What every page of the site loads (/assets/ui.js):
 * - times show the reader's own time zone and language (the server writes UTC), also in parts of a page that a script
 *   put in later, which it tells with a "parts" event;
 * - menus (details[data-menu]) close when another opens, on Escape, and on a click elsewhere, also a click into a page's
 *   frame;
 * - the sections of a menu (details[data-section]) open one at a time;
 * - [data-copy] buttons copy their value;
 * - forms with data-confirm ask first.
 */
import { all, elementOf, on } from "./dom.browser.ts";

// --- Times ---

const clock = new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function localize(root: ParentNode): void {
  for (const time of all<HTMLTimeElement>("time[datetime]", root)) {
    const at = new Date(time.dateTime);
    if (Number.isNaN(at.getTime())) continue;
    time.title = clock.format(at);
    if (time.hasAttribute("data-exact")) time.textContent = time.title;
  }
}
localize(document);
document.addEventListener("parts", ({ target }) => localize(target as HTMLElement));

// --- Menus ---

function closeMenus(but?: Element | null): void {
  for (const menu of all<HTMLDetailsElement>("details[data-menu][open]")) if (menu !== but) menu.open = false;
}

function closeOtherSections(section: HTMLDetailsElement): void {
  const open = all<HTMLDetailsElement>(":scope > details[data-section][open]", section.parentElement!);
  for (const other of open) if (other !== section) other.open = false;
}

// This event does not bubble.
document.addEventListener(
  "toggle",
  ({ target: opened }) => {
    if (!(opened instanceof HTMLDetailsElement) || !opened.open) return;
    if (opened.hasAttribute("data-menu")) closeMenus(opened);
    if (opened.hasAttribute("data-section")) closeOtherSections(opened);
  },
  true,
);
document.addEventListener("keydown", ({ key }) => {
  if (key === "Escape") closeMenus();
});
document.addEventListener("click", ({ target }) => closeMenus(elementOf(target)?.closest("details[data-menu]")));
// A click into a frame takes the focus there, and tells this window nothing else.
window.addEventListener("blur", () =>
  setTimeout(() => {
    if (document.activeElement?.tagName === "IFRAME") closeMenus();
  }),
);

// --- Buttons and forms ---

on("click", "button[data-copy]", async (button: HTMLButtonElement) => {
  const { copy = "", copied = "✓" } = button.dataset;
  const text = copy.startsWith("/") ? location.origin + copy : copy;
  button.dataset["label"] ||= button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = copied;
  } catch {
    window.prompt("", text);
  }
  setTimeout(() => {
    button.textContent = button.dataset["label"]!;
  }, 1500);
});

// This comes before the scripts that send a form in place. They leave it alone when the person has said no.
document.addEventListener(
  "submit",
  (e) => {
    const question = e.target instanceof HTMLFormElement && e.target.dataset["confirm"];
    if (question && !window.confirm(question)) e.preventDefault();
  },
  true,
);
