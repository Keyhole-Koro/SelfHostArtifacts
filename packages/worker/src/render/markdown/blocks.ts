/**
 * What a text is made of, line by line: headings, lists, tables, code, quotes, parts that fold ("+++ Title" … "+++", and
 * <details>), and paragraphs. What is within a line is the business of line.ts.
 */
import { taskBoxes } from "@rolltop/shared";
import { escapeHtml } from "./escape.ts";

/** How deep lists, quotes and folds may nest. */
const MAX_NESTING = 16;

// However a line is written, these take no longer than it is long: no two parts in a row match the same signs, except a
// last one that takes all that is left (with the flag "s" past a U+2028, too, which "." stops at otherwise).
const FENCE = /^(\s{0,3})(`{3,}|~{3,})([^`]*)$/;
const FENCE_END = /^\s{0,3}(`+|~+)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(\S.*)$/s;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/s;
const FOLD = /^\s{0,3}\+\+\+\s+(\S.*)$/s;
const FOLD_END = /^\s{0,3}\+\+\+\s*$/;
const DETAILS = /^\s{0,3}<details(?:\s+open)?>/i;
const DETAILS_END = /^\s{0,3}<\/details>\s*$/i;

/** Some lines while they become HTML. */
interface Part {
  lines: string[];
  /** Makes the HTML of what is within a line. */
  inLine: (text: string) => string;
  /** Makes the HTML of the lines within a quote, an item or a fold. */
  within: (lines: string[]) => string;
  /** What each task box that can be ticked says, by its line in the whole text. */
  boxes: ReadonlyMap<number, string>;
}

/** What begins at a line: its HTML, and the line after it. */
interface Block {
  html: string;
  next: number;
}

export function blocksToHtml(text: string, inLine: Part["inLine"], canTick: boolean): string {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000\u0001]/g, "")
    .split("\n");
  const boxes = canTick ? markBoxes(lines) : new Map<number, string>();
  const toHtml = (part: string[], depth: number): string => {
    if (depth > MAX_NESTING) return escapeHtml(part.join("\n"));
    return partToHtml({ lines: part, inLine, within: (inner) => toHtml(inner, depth + 1), boxes });
  };
  return toHtml(lines, 0).replace(/\u0001\d*\u0001?/g, "");
}

/** Each task box carries its line in the text through the nesting, so that ticking it changes that line. */
function markBoxes(lines: string[]): Map<number, string> {
  const boxes = taskBoxes(lines.join("\n"));
  for (const { line } of boxes) lines[line] = lines[line]!.replace(/(\[[ xX]\](?:\s+|$))/, `$1\u0001${line}\u0001`);
  return new Map(boxes.map(({ line, text }) => [line, text]));
}

function partToHtml(part: Part): string {
  let html = "";
  let i = 0;
  while (i < part.lines.length) {
    const block = BLOCKS[kindOf(part.lines, i)](part, i);
    html += block.html;
    i = block.next;
  }
  return html;
}

const BLOCKS = { nothing, fence, heading, rule, quote, fold, details, table, list, paragraph };

function kindOf(lines: string[], i: number): keyof typeof BLOCKS {
  const line = lines[i]!;
  if (!line.trim()) return "nothing";
  if (/^\s*[`~#\-*_>+\d<]/.test(line)) {
    if (FENCE.test(line)) return "fence";
    if (HEADING.test(line)) return "heading";
    if (RULE.test(line)) return "rule";
    if (QUOTE.test(line)) return "quote";
    if (FOLD.test(line)) return "fold";
    if (detailsOf(line) !== undefined) return "details";
    if (FOLD_END.test(line) || DETAILS_END.test(line)) return "nothing"; // an end without a beginning
  }
  if (isTable(lines, i)) return "table";
  return ITEM.test(line) ? "list" : "paragraph";
}

function nothing(_: Part, from: number): Block {
  return { html: "", next: from + 1 };
}

function paragraph({ lines, inLine }: Part, from: number): Block {
  let next = from + 1;
  while (next < lines.length && kindOf(lines, next) === "paragraph") next++;
  const words = lines.slice(from, next).map((line) => line.trim().replace(/\\$/, ""));
  return { html: `<p>${inLine(words.join("\n"))}</p>`, next };
}

function fence({ lines }: Part, from: number): Block {
  const [, indent = "", marks = "", about = ""] = FENCE.exec(lines[from]!) ?? [];
  const isEnd = (line: string) => {
    const [, end = ""] = FENCE_END.exec(line) ?? [];
    return end.startsWith(marks);
  };
  let end = from + 1;
  while (end < lines.length && !isEnd(lines[end]!)) end++;
  const ownIndent = new RegExp(`^ {0,${indent.length}}`);
  const code = lines.slice(from + 1, end).map((line) => line.replace(ownIndent, ""));
  const [language] = /\S+/.exec(about) ?? [];
  const lang = language ? ` data-lang="${escapeHtml(language)}"` : "";
  return { html: `<pre${lang}><code>${escapeHtml(code.join("\n"))}</code></pre>`, next: end + 1 };
}

function heading({ lines, inLine }: Part, from: number): Block {
  const [, marks = "", words = ""] = HEADING.exec(lines[from]!) ?? [];
  const tag = `h${Math.min(6, marks.length + 1)}`; // the page's own title is the h1
  return { html: `<${tag}>${inLine(withoutClosing(words))}</${tag}>`, next: from + 1 };
}

/** The text of a heading without the marks that may close it: "Goal ##". */
function withoutClosing(words: string): string {
  const text = words.trimEnd();
  let end = text.length;
  while (text[end - 1] === "#") end--;
  return end < text.length && /\s/.test(text[end - 1] ?? " ") ? text.slice(0, end).trimEnd() : text;
}

function rule(_: Part, from: number): Block {
  return { html: "<hr>", next: from + 1 };
}

function quote({ lines, within }: Part, from: number): Block {
  let next = from + 1;
  while (next < lines.length && QUOTE.test(lines[next]!)) next++;
  const inner = lines.slice(from, next).map((line) => line.replace(/^\s{0,3}> ?/, ""));
  return { html: `<blockquote>${within(inner)}</blockquote>`, next };
}

function fold({ lines, inLine, within }: Part, from: number): Block {
  const [, title = ""] = FOLD.exec(lines[from]!) ?? [];
  const { inner, next } = upToEnd(lines, from + 1, (line) => FOLD.test(line), FOLD_END);
  return { html: folded(inLine(title.trimEnd()), within(inner)), next };
}

function details({ lines, inLine, within }: Part, from: number): Block {
  const { inner, next } = upToEnd(lines, from + 1, (line) => detailsOf(line) !== undefined, DETAILS_END);
  let summary = detailsOf(lines[from]!);
  if (!summary) {
    const first = inner.findIndex((line) => line.trim());
    summary = summaryOf(inner[first] ?? "");
    if (summary !== undefined) inner.splice(first, 1);
  }
  return { html: folded(inLine(summary || "…"), within(inner)), next };
}

const folded = (summary: string, inner: string): string => `<details><summary>${summary}</summary>${inner}</details>`;

/** The lines of a part that folds, up to the one that ends it, and the line after that. */
function upToEnd(
  lines: string[],
  from: number,
  begins: (line: string) => boolean,
  end: RegExp,
): { inner: string[]; next: number } {
  let open = 1;
  for (let i = from; i < lines.length; i++) {
    if (end.test(lines[i]!)) open--;
    if (open === 0) return { inner: lines.slice(from, i), next: i + 1 };
    if (begins(lines[i]!)) open++;
  }
  return { inner: lines.slice(from), next: lines.length };
}

/** What a line that opens <details> says after it: its summary, or "" when that comes later. Undefined for any other line. */
function detailsOf(line: string): string | undefined {
  const [tag] = DETAILS.exec(line) ?? [];
  const rest = tag && line.slice(tag.length).trim();
  return rest ? summaryOf(rest) : rest;
}

/** What a line says that is a <summary>. */
const summaryOf = (line: string): string | undefined => /^<summary>(.*)<\/summary>$/is.exec(line.trim())?.[1];

/** A line of a table: | a | b |. A "|" after a backslash is part of a cell. */
function cellsOf(line: string): string[] {
  const inner = line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "");
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

/** Whether a line is the head of a table: the line after it is |---|:-:|, with as many cells. */
function isTable(lines: string[], i: number): boolean {
  const [head = "", divider = ""] = [lines[i], lines[i + 1]];
  if (!head.includes("|") || !/^[\s|:-]+$/.test(divider)) return false;
  const cells = cellsOf(divider);
  return cells.every((cell) => /^:?-+:?$/.test(cell)) && cells.length === cellsOf(head).length;
}

function table({ lines, inLine }: Part, from: number): Block {
  const head = cellsOf(lines[from]!);
  const sides = cellsOf(lines[from + 1]!).map((cell) =>
    /^:-+:$/.test(cell) ? "to-middle" : cell.endsWith("-:") ? "to-end" : "",
  );
  const row = (tag: "th" | "td", cells: string[]) =>
    cells.map((cell, i) => `<${tag}${sides[i] ? ` class="${sides[i]}"` : ""}>${inLine(cell)}</${tag}>`).join("");
  let html = `<div class="table"><table><thead><tr>${row("th", head)}</tr></thead><tbody>`;
  let next = from + 2;
  for (; lines[next]?.trim() && lines[next]?.includes("|"); next++) {
    const cells = cellsOf(lines[next]!);
    // One cell stands for all that a row leaves out: many short rows under a wide head stay short.
    const left = head.length - cells.length;
    const rest = left > 1 ? `<td colspan="${left}"></td>` : left === 1 ? "<td></td>" : "";
    html += `<tr>${row("td", cells.slice(0, head.length))}${rest}</tr>`;
  }
  return { html: `${html}</tbody></table></div>`, next };
}

function list(part: Part, from: number): Block {
  const { lines } = part;
  const [, indent = "", firstMark = ""] = ITEM.exec(lines[from]!) ?? [];
  const isNumbered = /\d/.test(firstMark);
  /** The lines of each item, without what they are indented by. */
  const items: string[][] = [];
  let textFrom = 0;
  let empty = 0; // lines, which belong to the list only when it goes on after them
  let next = from;
  for (; next < lines.length; next++) {
    const line = lines[next]!;
    const lead = line.search(/\S/);
    if (lead < 0) {
      empty++;
      continue;
    }
    const [, itemIndent, mark = "", words = ""] = RULE.test(line) ? [] : (ITEM.exec(line) ?? []);
    if (itemIndent?.length === indent.length && /\d/.test(mark) === isNumbered) {
      items.push([words]);
      textFrom = indent.length + mark.length + 1;
    } else if (lead > indent.length) {
      const item = items.at(-1)!;
      for (; empty > 0; empty--) item.push("");
      item.push(line.slice(Math.min(lead, textFrom)));
    } else break;
    empty = 0;
  }
  const html = items.map((item) => itemToHtml(item, part)).join("");
  const start = Number.parseInt(firstMark, 10);
  const open = isNumbered ? `<ol${start === 1 ? "" : ` start="${start}"`}>` : "<ul>";
  return { html: `${open}${html}</${isNumbered ? "ol" : "ul"}>`, next };
}

function itemToHtml([head = "", ...rest]: string[], { inLine, within, boxes }: Part): string {
  // (Behind the box: a blank, or nothing at all, which is a task that has no words yet.)
  const [box = "", done, line] = /^\[([ xX])\](?:\s+|(?=\u0001)|$)(?:\u0001(\d+)\u0001)?/.exec(head) ?? [];
  const words = head.slice(box.length);
  const text = inLine(words);
  const html = rest.length ? within([words, ...rest]) : text;
  if (!box) return `<li>${html}</li>`;
  const says = text.replace(/<[^>]*>/g, "");
  const label = says ? ` aria-label="${says}"` : "";
  const isDone = done !== " ";
  const tick = line ? ` data-box="${line}" data-text="${escapeHtml(boxes.get(Number(line)) ?? "")}"` : " disabled";
  return `<li class="task${isDone ? " done" : ""}"><input type="checkbox"${isDone ? " checked" : ""}${tick}${label}> ${html}</li>`;
}
