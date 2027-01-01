/**
 * Macros in Markdown pages. A line of its own such as {{children}} becomes something that the page's script draws in the
 * sandbox (doc/macros.browser.ts):
 *
 *   {{toc}}             the page's sections (built from its headings, needs nothing else)
 *   {{children}}        the pages under this one
 *   {{recent}}          the pages of this project changed last
 *   {{label decision}}  the pages with a label
 *   {{include <url>}}   another Markdown page of the same project, shown in place
 *
 * Here is how they are written, and what the script gets for them: !artifact/macros.json, which macro-data.ts makes.
 */

export interface Macro {
  name: string;
  arg: string;
}

const MACRO = /^ {0,3}\{\{\s*(children|toc|recent|include|label)(?:\s+([^{}\n]*?))?\s*\}\}[ \t]*(?:\n+|$)/;

/** The macro that a text begins with, and the part of the text that it is, with the empty lines after it. */
export function macroAt(text: string): (Macro & { raw: string }) | undefined {
  const [raw, name, arg = ""] = MACRO.exec(text) ?? [];
  return raw && name ? { name, arg: arg.trim(), raw } : undefined;
}

/**
 * A macro as marked takes it out of a text, for the page, which draws it, and for the editor, which leaves it as it is
 * written: both take a text for the same.
 */
export const MACRO_BLOCK = {
  name: "macro",
  level: "block",
  /** Where the next one could begin: a paragraph ends before that line. */
  start(md: string): number | undefined {
    const before = md.search(/\n {0,3}\{\{/);
    return before < 0 ? undefined : before + 1;
  },
  tokenizer(md: string): (Macro & { type: "macro"; raw: string }) | undefined {
    const macro = macroAt(md);
    return macro && { type: "macro", ...macro };
  },
} as const;

/** The macros that a page uses: lines of their own, outside fenced code. */
export function macrosIn(md: string): Macro[] {
  const found: Macro[] = [];
  let fence = ""; // the marks that have opened a block of code
  for (const line of md.split(/\r?\n/)) {
    const [, marks] = /^ {0,3}(`{3,}|~{3,})/.exec(line) ?? [];
    if (marks) {
      if (!fence) fence = marks;
      else if (marks.startsWith(fence)) fence = "";
      continue;
    }
    const macro = fence ? undefined : macroAt(line);
    if (macro) found.push({ name: macro.name, arg: macro.arg });
  }
  return found;
}

/** The page an {{include}} names: its URL, /a/<id>, or the id. */
export function includedId(arg: string): string | undefined {
  const [, id, inPath] =
    /^(?:([0-9a-z]{16})|(?:https?:\/\/[^/\s]+)?\/a\/([0-9a-z]{16})(?:[/?#]\S*)?)$/.exec(arg.trim()) ?? [];
  return id ?? inPath;
}

export interface MacroPage {
  title: string;
  href: string;
  updated_at?: string;
}

/**
 * Why a page is not shown inside another: it is not in the same project, or the reader does not see it; it is that page
 * itself; it is not in Markdown; it is too long.
 */
export type WhyNotEmbedded = "elsewhere" | "itself" | "html" | "large";

/** What the macros of a page show: only pages that the reader may see. */
export interface MacroData {
  /** On a public link: nothing beyond the page itself is shown. */
  public?: boolean;
  children?: MacroPage[];
  recent?: MacroPage[];
  /** Keyed by the label as written in the macro. */
  labels?: Record<string, MacroPage[]>;
  /** Keyed by the page as written in the macro. */
  include?: Record<string, { title: string; href: string; markdown: string } | { error: WhyNotEmbedded }>;
}
