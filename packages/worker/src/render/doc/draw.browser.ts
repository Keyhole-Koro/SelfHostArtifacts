/** Draws Markdown: marked makes HTML of it, and DOMPurify takes out all that could run. doc.html loads both. */
import { make } from "../../ui/dom.browser.ts";
import { type Macro, macroAt } from "../macros.ts";
import { fieldsIn, withMarks } from "./fields.ts";
import { type Files, findFiles } from "./files.browser.ts";
import { showFields } from "./fill.browser.ts";

type MacroToken = Macro & { type: "macro"; raw: string };

declare global {
  interface Window {
    marked?: {
      use(more: { extensions: (typeof MACROS)[] }): void;
      parse(md: string, options: { gfm: true }): string;
    };
    DOMPurify?: { sanitize(html: string): string };
  }
}

/** Has a macro draw an empty place, in which macros.browser.ts puts what the macro shows. */
const MACROS = {
  name: "macro",
  level: "block",
  /** Where the next one could begin: a paragraph ends there. */
  start: (md: string): number | undefined => /(?<=^|\n) {0,3}\{\{/.exec(md)?.index,
  tokenizer(md: string): MacroToken | undefined {
    const macro = macroAt(md);
    return macro && { type: "macro", ...macro };
  },
  renderer({ name, arg }: MacroToken): string {
    const place = make("div", { className: "macro" });
    Object.assign(place.dataset, { macro: name, arg });
    return `${place.outerHTML}\n`;
  },
};

/** Draws a text into an element. Gives what stands there for each of its fields, by the field's number. */
export type Draw = (element: HTMLElement, md: string, files: Files) => Map<number, HTMLElement>;

/** Undefined when the libraries have not loaded. */
export function drawer(): Draw | undefined {
  const { marked, DOMPurify } = window;
  if (!marked || !DOMPurify) return undefined;
  marked.use({ extensions: [MACROS] });
  const key = crypto.getRandomValues(new Uint32Array(2)).join("");
  return (element, md, files) => {
    const fields = fieldsIn(md);
    const innerHTML = DOMPurify.sanitize(marked.parse(withMarks(md, fields, key), { gfm: true }));
    const drawn = make("template", { innerHTML }).content; // where no picture loads yet
    findFiles(drawn, files);
    element.replaceChildren(drawn);
    return showFields(element, fields, key);
  };
}
