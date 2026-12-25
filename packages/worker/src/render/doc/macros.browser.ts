/** Puts what the macros of a page show (macros.ts) into the places that they have in it. */
import { all, make } from "../../ui/dom.browser.ts";
import { textOf } from "../frame/file.browser.ts";
import type { MacroData, MacroPage } from "../macros.ts";
import type { Draw } from "./draw.browser.ts";

export async function showMacros(main: HTMLElement, draw: Draw): Promise<void> {
  const places = all("div.macro[data-macro]", main);
  const data = places.some(({ dataset }) => dataset["macro"] !== "toc") ? await load() : {};

  function shown(name: string | undefined, arg: string): HTMLElement | string {
    if (name === "toc") return contentsOf(main);
    if (!data) return note("This list could not be loaded.");
    if (data.public) return note("Not shown on a public link.");
    if (name === "children") return listOf(data.children);
    if (name === "recent") return listOf(data.recent, true);
    if (name === "label") return listOf(data.labels?.[arg]);
    if (name === "include") return embedded(data.include?.[arg], draw);
    return ""; // it is HTML in the page that looks like a macro, and none that we know
  }
  for (const place of places) place.replaceWith(shown(place.dataset["macro"], place.dataset["arg"] ?? ""));
}

/** Undefined when it could not be loaded. */
async function load(): Promise<MacroData | undefined> {
  try {
    return JSON.parse(await textOf("macros.json")) as MacroData;
  } catch {
    return undefined;
  }
}

const note = (text: string): HTMLElement => make("p", { className: "macro-note" }, text);

function listOf(pages: MacroPage[] = [], dated = false): HTMLElement {
  if (!pages.length) return note("No pages yet.");
  const items = pages.map(({ title, href, updated_at }) => {
    const item = make("li", {}, make("a", { href }, title));
    if (dated && updated_at)
      item.append(make("span", { className: "macro-when" }, ` · ${new Date(updated_at).toLocaleDateString()}`));
    return item;
  });
  return make("ul", { className: "macro-list" }, ...items);
}

/** The sections of the page itself, without those of a page that it embeds. */
function contentsOf(main: HTMLElement): HTMLElement {
  const sections = all(":scope > h2, :scope > h3", main);
  if (!sections.length) return note("No sections yet.");
  const items = sections.map(({ id, tagName, textContent }) =>
    make("li", tagName === "H3" ? { className: "sub" } : {}, make("a", { href: `#${id}` }, textContent ?? "")),
  );
  const head = make("div", { className: "macro-toc-head" }, "Contents");
  return make("nav", { className: "macro-toc", ariaLabel: "Contents" }, head, make("ul", {}, ...items));
}

type Included = NonNullable<MacroData["include"]>[string];

/** Another whole page under a link to it: with what is filled in there, which is not changed from here, and no macros. */
function embedded(page: Included | undefined, draw: Draw): HTMLElement {
  if (!page || "error" in page) return note(page?.error ?? "Only a page of the same project can be embedded.");
  const head = make("div", { className: "macro-include-head" }, make("a", { href: page.href }, page.title));
  const body = make("div", { className: "macro-include-body" });
  draw(body, page.markdown, { page: page.href });
  for (const macro of all("div.macro", body)) macro.remove();
  return make("section", { className: "macro-include" }, head, body);
}
