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

const lang = document.documentElement.lang || undefined;
const exact = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" });
const thisYear = new Intl.DateTimeFormat(lang, { month: "short", day: "numeric" });
const withYear = new Intl.DateTimeFormat(lang, { year: "numeric", month: "short", day: "numeric" });

function localize(root: ParentNode): void {
  for (const time of root.querySelectorAll<HTMLTimeElement>("time[datetime]")) {
    const at = new Date(time.dateTime);
    if (Number.isNaN(at.getTime())) continue;
    time.title = exact.format(at);
    const day = at.getFullYear() === new Date().getFullYear() ? thisYear : withYear;
    if (time.hasAttribute("data-day")) time.textContent = day.format(at);
    if (time.hasAttribute("data-exact")) time.textContent = exact.format(at);
  }
}
localize(document);
document.addEventListener("parts", (e) => localize(e.target as ParentNode));

function closeMenus(but: (menu: HTMLDetailsElement) => boolean = () => false): void {
  for (const menu of document.querySelectorAll<HTMLDetailsElement>("details[data-menu][open]"))
    if (!but(menu)) menu.open = false;
}

document.addEventListener(
  "toggle",
  ({ target: opened }) => {
    if (!(opened instanceof HTMLDetailsElement) || !opened.open) return;
    if (opened.hasAttribute("data-menu")) closeMenus((menu) => menu.contains(opened) || opened.contains(menu));
    if (opened.hasAttribute("data-section"))
      for (const other of opened.parentElement!.querySelectorAll<HTMLDetailsElement>(
        ":scope > details[data-section][open]",
      ))
        if (other !== opened) other.open = false;
  },
  true,
);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMenus();
});
document.addEventListener("click", (e) => closeMenus((menu) => menu.contains(e.target as Node)));
// A click into a frame takes the focus there, and tells this window nothing else.
window.addEventListener("blur", () =>
  setTimeout(() => {
    if (document.activeElement?.tagName === "IFRAME") closeMenus();
  }),
);

document.addEventListener(
  "submit",
  (e) => {
    const question = e.target instanceof HTMLFormElement && e.target.dataset["confirm"];
    if (question && !window.confirm(question)) e.preventDefault();
  },
  true,
);

document.addEventListener("click", async ({ target }) => {
  const button = target instanceof Element && target.closest<HTMLButtonElement>("button[data-copy]");
  if (!button) return;
  const { copy = "", copied = "✓" } = button.dataset;
  const text = copy.startsWith("/") ? location.origin + copy : copy;
  button.dataset["label"] ||= button.textContent ?? "";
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
