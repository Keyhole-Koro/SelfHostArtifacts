/**
 * Shows a page that is written in Markdown (doc.html, which ../doc.ts makes): draws its text, puts in what its macros
 * show, and lets those who may change the page fill in its fields.
 */
import { diagrams } from "../../ui/diagrams.browser.ts";
import { all, find, make } from "../../ui/dom.browser.ts";
import { isJapanese, type Lang } from "../../ui/lang.ts";
import { draw as drawDiagram } from "../diagrams/draw.browser.ts";
import { write } from "../diagrams/kind.browser.ts";
import { textOf } from "../frame/file.browser.ts";
import { openLine, tell, tokenIn } from "../frame/line.browser.ts";
import { leadToPresent, urlOf } from "../frame/link.browser.ts";
import { drawer } from "./draw.browser.ts";
import { letFillIn } from "./fill.browser.ts";
import { showMacros } from "./macros.browser.ts";
import { DOC_WORDS } from "./words.ts";

const page = document.documentElement;
const main = find("#doc");
/** The server has written what the reader speaks. From here on the page says what its text is written in. */
const t = DOC_WORDS[page.lang as Lang];
const line = openLine(); // before the text is there, for that may have links in it
void show().finally(() => main.removeAttribute("aria-busy")); // nav/passages.browser.ts waits for it

async function show(): Promise<void> {
  const file = main.dataset["src"] ?? "";
  let md: string;
  try {
    md = await textOf(file);
  } catch {
    main.textContent = t.notLoaded;
    return;
  }
  page.lang = isJapanese(md) ? "ja" : "en";
  const draw = drawer();
  if (!draw) {
    main.replaceChildren(make("pre", { className: "raw" }, md));
    return;
  }
  const fields = draw(main, md, { folder: file.slice(0, file.lastIndexOf("/") + 1) });
  nameSections();
  // The text waits for no diagram.
  const scriptsOf = async (names: string[]) => JSON.parse(await textOf(`diagrams.json?kinds=${names.join()}`));
  const showDiagrams = diagrams({ draw: drawDiagram, write, scriptsOf });
  showDiagrams();
  await showMacros(main, draw);
  showDiagrams(); // those of a page that it embeds
  openOtherSitesInTabs();
  const title = main.querySelector("h1")?.textContent;
  if (title && !document.title) document.title = title;
  goToSection();
  letFillIn(main, md, fields, line);
  // Now that the text is there, the screen can say which passages have comments.
  tell({ type: "artifact:ready", token: tokenIn(location.pathname) });
}

/** Headings get ids, for the table of contents and for links to a section. */
function nameSections(): void {
  const used = new Set<string>();
  for (const heading of all("h1, h2, h3, h4", main)) {
    if (!heading.id) {
      const words = (heading.textContent ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? ["section"];
      const name = words.join("-");
      let id = name;
      for (let i = 2; used.has(id); i++) id = `${name}-${i}`;
      heading.id = id;
    }
    used.add(heading.id);
  }
}

/** And those with an address from before the site has moved lead to where it is now. */
function openOtherSitesInTabs(): void {
  for (const link of all("a[href]", main)) {
    leadToPresent(link);
    const url = urlOf(link);
    if (!url || url.host === location.host) continue;
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
  }
}

/** The address may name a section, which was not there yet when the browser looked for it. */
function goToSection(): void {
  try {
    document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  } catch {} // a "%" that begins nothing
}
