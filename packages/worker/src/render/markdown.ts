/**
 * Markdown to HTML for issues and their comments, which our own pages show. (The Markdown of a page is drawn in its
 * sandbox instead: see doc.ts.) Whatever a text holds, only the tags written here and in markdown/ come out: everything
 * else is escaped, links lead to http(s), mailto or this site, and pictures are the ones that this site keeps for its
 * issues.
 */
import { shortened } from "../core/text.ts";
import { blocksToHtml } from "./markdown/blocks.ts";
import { lineToHtml } from "./markdown/line.ts";
import { linksOf } from "./markdown/links.ts";
import { unescaped } from "./markdown/marks.ts";

export interface MarkdownOptions {
  /** Those that the site has and had, the present one first. */
  origins: readonly string[];
  /** An issue the text names ("HAR-12"), when there is one that the reader may see. */
  issue?: (key: string) => { title: string; closed: boolean } | undefined;
  /** The title of a page of this site that the text links to. */
  page?: (id: string) => string | undefined;
  /** Whoever a text can name: "@Sam" stands out. */
  people?: readonly string[] | undefined;
  /** Task boxes can be ticked: each carries its line in the text and what it says there (data-box, data-text). */
  boxes?: boolean;
}

export function renderMarkdown(md: string, options: MarkdownOptions): string {
  const links = linksOf(options);
  return blocksToHtml(md, (text) => lineToHtml(text, links), options.boxes ?? false);
}

/**
 * The first line of a text that says something, without its marks, after the heading it stands under: for a list. What it
 * quotes was said by somebody else, and counts only where nothing else stands.
 */
export function firstLine(md: string, max = 160): string {
  let [heading, quoted] = ["", ""];
  const under = (text: string) => (heading ? `${heading}${/[:：.。!！?？]$/.test(heading) ? "" : ":"} ${text}` : text);
  for (const line of md.split("\n")) {
    if (!line.trim()) continue;
    const text = wordsOf(line.trim().slice(0, max * 12));
    if (!text || ONLY_MARKS.test(text)) continue;
    if (/^\s{0,3}#{1,6}\s/.test(line)) heading = text;
    else if (/^\s{0,3}>/.test(line)) quoted ||= under(text);
    else return shortened(under(text), max);
  }
  return shortened(quoted || heading, max);
}

/**
 * Some lines of a text without their marks, as an excerpt. It may be cut anywhere, and begins with "…" where it is: what is
 * left there of the address of a link says nothing, and goes as well.
 */
export function plainText(md: string): string {
  const isCut = md.startsWith("…");
  const words = (isCut ? md.slice(1).replace(/^[!-'*-~]*\)/, "") : md)
    .split("\n")
    .filter((line) => !/^\s*(?:```|~~~)/.test(line))
    .map((line) => wordsOf(/^\s*\||\|\s*$/.test(line) ? line.replaceAll("|", " ") : line))
    .filter((line) => !ONLY_MARKS.test(line))
    .join(" ")
    .replace(/\]\([^\s)]*(?:\)|$)/g, "")
    .replace(/\[([^[\]]*)$/, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return isCut ? `…${words}` : words;
}

/** The line under the head of a table, and one that parts two texts. */
const ONLY_MARKS = /^[-|:\s`~+*…]*$/;

/** What a line says, without the marks before it and in it. */
function wordsOf(line: string): string {
  const words = line
    .replace(/^\s*(?:>\s*)*(?:(?:#{1,6}|[-*+]|\d{1,9}[.)]|\+\+\+)\s+)?/, "")
    .replace(/^\[[ xX]\]\s+/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1");
  return unescaped(words)
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*]+)\*(?![\w*])/g, "$1$2")
    .replace(/\*\*|__|~~|`/g, "")
    .trim();
}
