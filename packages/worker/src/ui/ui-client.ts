/**
 * The script every app page loads from /assets/ui.js:
 * - times show the reader's own time zone and language (the server writes UTC), also in parts of a page
 *   that a script put in later (it tells so with a "parts" event);
 * - menus (details[data-menu]) close when another opens, on Escape (the keys go back to the menu's button),
 *   and on a click elsewhere, also a click into a page's frame;
 * - sections of a menu (details[data-section]) open one at a time;
 * - [data-copy] buttons copy their value;
 * - forms with data-confirm ask first.
 */
export const UI_JS = `(() => {
  const lang = document.documentElement.lang || undefined;
  const exact = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" });
  const thisYear = new Intl.DateTimeFormat(lang, { month: "short", day: "numeric" });
  const withYear = new Intl.DateTimeFormat(lang, { year: "numeric", month: "short", day: "numeric" });
  const localize = (root) => {
    for (const t of root.querySelectorAll("time[datetime]")) {
      const d = new Date(t.getAttribute("datetime"));
      if (isNaN(d.getTime())) continue;
      t.title = exact.format(d);
      if (t.hasAttribute("data-day")) t.textContent = (d.getFullYear() === new Date().getFullYear() ? thisYear : withYear).format(d);
      if (t.hasAttribute("data-exact")) t.textContent = exact.format(d);
    }
  };
  localize(document);
  document.addEventListener("parts", (e) => localize(e.target));
  const openMenus = () => [...document.querySelectorAll("details[data-menu][open]")];
  document.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!(d instanceof HTMLDetailsElement) || !d.open) return;
    if (d.hasAttribute("data-menu")) for (const o of openMenus()) if (o !== d && !o.contains(d) && !d.contains(o)) o.open = false;
    if (d.hasAttribute("data-section")) for (const o of d.parentElement.querySelectorAll(":scope > details[data-section][open]")) if (o !== d) o.open = false;
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const o of openMenus()) {
      // The keys were in the menu: they go to its button, not nowhere.
      const button = o.querySelector(":scope > summary");
      if (button && o.contains(document.activeElement) && document.activeElement !== button) button.focus();
      o.open = false;
    }
  });
  document.addEventListener("click", (e) => { for (const o of openMenus()) if (!o.contains(e.target)) o.open = false; });
  // A press in a page's frame never comes here. The browser moves the focus into the frame, and where it does not,
  // the page says that it was touched (nav.js).
  window.addEventListener("blur", () => setTimeout(() => {
    if (document.activeElement && document.activeElement.tagName === "IFRAME") for (const o of openMenus()) o.open = false;
  }));
  window.addEventListener("message", (e) => {
    if (!e.data || e.data.type !== "artifact:touch" || !openMenus().length) return;
    if ([...document.querySelectorAll("iframe")].some((f) => f.contentWindow === e.source)) for (const o of openMenus()) o.open = false;
  });
  document.addEventListener("submit", (e) => {
    const f = e.target;
    if (f instanceof HTMLFormElement && f.dataset.confirm && !window.confirm(f.dataset.confirm)) e.preventDefault();
  }, true);
  document.addEventListener("click", async (e) => {
    const b = e.target instanceof Element ? e.target.closest("button[data-copy]") : null;
    if (!b) return;
    const text = b.dataset.copy.startsWith("/") ? location.origin + b.dataset.copy : b.dataset.copy;
    const label = b.dataset.label || (b.dataset.label = b.textContent);
    try { await navigator.clipboard.writeText(text); b.textContent = b.dataset.copied || "✓"; }
    catch { window.prompt("", text); }
    setTimeout(() => { b.textContent = label; }, 1500);
  });
})();`;
