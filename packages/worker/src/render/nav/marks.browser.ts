/**
 * The marks on the passages of a page that people comment on. A passage is found by its words, whatever stands between
 * them in the page: bold, a link, a line that breaks. So the text of the page is read as its reader sees it, every run of
 * blanks as one, and what is found there is wrapped piece by piece, each piece inside one text node: no mark reaches
 * from one element into the next.
 */
import { all } from "../../ui/dom.browser.ts";
import { type Box, DRAFT, type Quote } from "../messages.ts";

export const MARKS = "mark.artifact-comment";

/** The sign of the site for a comment (ui/icons.ts), as a picture: a page has none of our styles. */
const SIGN = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#2b2200" stroke-width="2.4" stroke-linejoin="round"><path d="M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4 3v-3H5.5A1.5 1.5 0 0 1 4 15.5z"/></svg>',
)}")`;

/**
 * A marked passage, and the marker behind its last letter: generated, so that nobody selects or copies it, and in a line
 * of its own height, which it does not make higher. Its colours are its own, for a page may be light or dark: the passage
 * of the open card has the marker's ink, which reads on its fill whatever the page's own is, and the marker has a
 * hairline, which shows it on a ground of its own colour. Its sides are those of the text, which may be read from the right.
 */
export const STYLE = `${MARKS}{background:rgba(245,196,0,.35);color:inherit;cursor:pointer;border-radius:0}
${MARKS}[data-says]{padding-inline-end:.2em;border-start-end-radius:.8em;border-end-end-radius:.8em}
${MARKS}.on,${MARKS}.new{color:#2b2200}
${MARKS}.on{background:rgba(245,196,0,.7)}
${MARKS}.new{box-shadow:inset 0 -2px #f5c400}
${MARKS}:focus-visible{outline:auto;outline-offset:0}
${MARKS}[data-says]::after{content:"\\2060" attr(data-says);margin-inline-start:.3em;padding-block:.15em;padding-inline:1.65em .5em;border-radius:1em;background:#f5c400 ${SIGN} .45em 50%/1em 1em no-repeat;box-shadow:0 0 0 1px rgba(43,34,0,.28);color:#2b2200;font:600 clamp(10px,.6875em,13px)/1 system-ui,sans-serif;letter-spacing:0;text-transform:none;white-space:nowrap;vertical-align:middle;-webkit-user-select:none;user-select:none}
${MARKS}[data-says=""]::after{padding-inline:1.45em .45em}
${MARKS}[data-says]:dir(rtl)::after{background-position:right .45em top 50%}
html.artifact-below::after{content:"";display:block;height:var(--artifact-below)}`;

/** What has no text that a reader could mean, or that would not bear a mark in it. */
const NOT_TEXT = "script,style,textarea,noscript,template,svg,math,select,[hidden],[contenteditable]";
/** What begins a line of its own: between two of these a reader sees a blank, also where the source has none. */
const BLOCKS =
  "address,article,aside,blockquote,caption,dd,details,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,li,main,nav,ol,p,pre,section,summary,table,td,th,tr,ul";
/** What has only other elements in it: a mark between those would be a cell or an item of its own. */
const NO_TEXT_IN = "table,thead,tbody,tfoot,tr,colgroup,ul,ol,dl";
/** What ends a sentence or a part of one: the marker stands behind it, and not between it and its words. */
const ENDS = /[.,;:!?。、．，！？،؛؟)\]）」』”’]/;
/** A letter of a word that is written with blanks between the words. */
const LETTER = /[0-9A-Za-z\u00c0-\u024f]/;

/** A text node, and where what a reader sees of it stands in the line. */
export interface Piece {
  node: Text;
  start: number;
  length: number;
  /** The line ends with a blank before it, so that one at its own beginning is not seen. */
  lead: boolean;
}

/** The text of the page in one line. */
export interface Line {
  text: string;
  pieces: Piece[];
}

const BLANK = /\s/;

export function read(): Line {
  const pieces: Piece[] = [];
  let text = "";
  let blank = true;
  let block: Element | null | undefined;
  const gap = () => {
    if (!blank) text += " ";
    blank = true;
  };
  const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
    node instanceof Element && node.matches(NOT_TEXT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  );
  while (nodes.nextNode()) {
    const node = nodes.currentNode;
    if (!(node instanceof Text)) {
      if (node instanceof Element && node.matches("br,hr")) gap();
      continue;
    }
    const around = node.parentElement?.closest(BLOCKS);
    if (around !== block) gap();
    block = around;
    const words = node.data.replace(/\s+/g, " ");
    const seen: string = blank && words.startsWith(" ") ? words.slice(1) : words;
    pieces.push({ node, start: text.length, length: seen.length, lead: blank });
    if (!seen) continue;
    text += seen;
    blank = seen.endsWith(" ");
  }
  return { text, pieces };
}

/** Where in its node the letter is that stands at `index` of the line. */
export function offsetOf({ node, start, lead }: Piece, index: number): number {
  let [at, blank] = [start, lead];
  for (let offset = 0; offset < node.length; offset++) {
    const isBlank = BLANK.test(node.data[offset]!);
    if (isBlank && blank) continue;
    if (at === index) return offset;
    at++;
    blank = isBlank;
  }
  return node.length;
}

/** Where in the line the letter stands that is at `offset` of its node, or the next one that a reader sees. */
function indexOf({ node, start, lead }: Piece, offset: number): number {
  let [at, blank] = [start, lead];
  for (let before = 0; before < offset && before < node.length; before++) {
    const isBlank = BLANK.test(node.data[before]!);
    if (isBlank && blank) continue;
    at++;
    blank = isBlank;
  }
  return at;
}

/** A part of the line. */
export type Part = [from: number, to: number];

/** The first place with these words that a reader can see. */
function find({ text, pieces }: Line, quote: string): Part | undefined {
  const words = quote.replace(/\s+/g, " ").trim();
  if (!words) return undefined;
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    const first = pieces.findLast(({ start, length }) => start <= at && length > 0);
    if (first?.node.parentElement?.checkVisibility()) return [at, at + words.length];
  }
  return undefined;
}

/** The part of the line that a range of the page covers, without the blanks at its ends, and `longest` at most. */
function partOf({ text, pieces }: Line, range: Range, longest: number): Part | undefined {
  let [from, to] = [text.length, 0];
  for (const piece of pieces) {
    const { node } = piece;
    if (!range.intersectsNode(node)) continue;
    from = Math.min(from, indexOf(piece, node === range.startContainer ? range.startOffset : 0));
    to = Math.max(to, indexOf(piece, node === range.endContainer ? range.endOffset : node.length));
  }
  while (text[from] === " ") from++;
  to = Math.min(to, from + longest);
  while (text[to - 1] === " ") to--;
  return from < to ? [from, to] : undefined;
}

/**
 * A part of the line, made longer until its words stand nowhere before it. Only the words of a passage are kept, and
 * it is found where they stand first: what is said about the second "red" of a page would be at the first one. It grows
 * behind its end or before its beginning, by whole words, to what is shortest. Where that would be more than `longest`,
 * it stays as it is.
 */
function alone(line: Line, [from, to]: Part, longest: number): Part {
  const { text } = line;
  const isFirst = (a: number, b: number) => find(line, text.slice(a, b))?.[0] === a;
  const cuts = (at: number) => LETTER.test(text[at - 1] ?? "") && LETTER.test(text[at] ?? "");
  if (isFirst(from, to)) return [from, to];
  for (let more = 1; to - from + more <= longest; more++) {
    const [end, start] = [to + more, from - more];
    if (end <= text.length && text[end - 1] !== " " && !cuts(end) && isFirst(from, end)) return [from, end];
    if (start >= 0 && text[start] !== " " && !cuts(start) && isFirst(start, to)) return [start, to];
  }
  return [from, to];
}

/**
 * The passage that a range of the page selects, to comment on: where it is in the line, and its words. It is `cut`
 * where the range goes on behind the `longest` passage.
 */
export function passageAt(range: Range, longest: number): { part: Part; text: string; cut: boolean } | undefined {
  const line = read();
  const selected = partOf(line, range, longest);
  if (!selected) return undefined;
  const part = alone(line, selected, longest);
  const all = partOf(line, range, line.text.length);
  return { part, text: line.text.slice(...part), cut: !!all && all[1] > Math.max(selected[1], part[1]) };
}

/** The passage with these words, where they stand first: where it is in the line, and its words as the page has them. */
export function passageOf(words: string): { part: Part; text: string } | undefined {
  const line = read();
  const part = find(line, words);
  return part && { part, text: line.text.slice(...part) };
}

/** What is marked: the threads on the same words, and what their marker says. */
interface Passage {
  part: Part;
  ids: string[];
  count: number;
  label: string;
}

/** The text nodes that were cut in pieces, each with the pieces that were cut off it: they are one node again later. */
const cut = new Map<Text, Set<Text>>();
/** The marks as they were made, each with its words. */
const made = new Map<HTMLElement, string>();

/** Takes all marks away. The text is in the nodes that it was in before. */
function clear(): void {
  for (const mark of all(MARKS)) mark.replaceWith(...mark.childNodes);
  for (const [whole, parts] of cut)
    for (let next = whole.nextSibling; next instanceof Text && parts.has(next); next = whole.nextSibling) {
      whole.appendData(next.data);
      next.remove();
    }
  cut.clear();
  made.clear();
}

/** Puts the letters of a text node from `begin` to `end` into a mark, which it returns. */
function wrap(node: Text, begin: number, end: number): HTMLElement {
  const parts = cut.get(node) ?? new Set();
  cut.set(node, parts);
  const middle = begin > 0 ? node.splitText(begin) : node;
  if (end - begin < middle.length) parts.add(middle.splitText(end - begin));
  if (middle !== node) parts.add(middle);
  const mark = document.createElement("mark");
  mark.className = "artifact-comment";
  middle.before(mark);
  mark.append(middle);
  made.set(mark, middle.data);
  return mark;
}

/**
 * Whether the marks are no more what they would be in the page as it is now. The script of a page may have drawn its
 * text anew, and taken a mark away with it or put other words into one; or the words of a passage that had none stand
 * in the page by now. What else changes in a page, such as a clock in it, leaves them as they are.
 */
export function areStale(quotes: readonly Quote[]): boolean {
  for (const [mark, words] of made) if (!mark.isConnected || mark.textContent !== words) return true;
  const marked = new Set([...made.keys()].flatMap(threadsOf));
  const missing = quotes.filter(({ id }) => !marked.has(id));
  if (!missing.length) return false;
  const line = read();
  return missing.some(({ text }) => find(line, text));
}

/**
 * Marks the passages that the threads are about, and the part of the line that somebody is about to comment on. Threads
 * on the same words share their marks. Where passages lie in each other, the innermost is named first.
 */
export function mark(quotes: readonly Quote[], draft: Part | undefined): void {
  clear();
  const line = read();
  const passages: Passage[] = [];
  for (const { id, text, count, label } of quotes) {
    const part = find(line, text);
    if (!part) continue;
    const same = passages.find((one) => one.part[0] === part[0] && one.part[1] === part[1]);
    if (same) same.ids.push(id);
    else passages.push({ part, ids: [id], count, label });
  }
  if (draft) passages.push({ part: draft, ids: [DRAFT], count: 0, label: "" });
  passages.sort((a, b) => a.part[1] - a.part[0] - (b.part[1] - b.part[0]));

  const edges = [...new Set(passages.flatMap(({ part }) => part))].sort((a, b) => a - b);
  const wraps: { node: Text; begin: number; end: number; over: Passage[]; ends: Passage | undefined }[] = [];
  for (const [i, from] of edges.entries()) {
    const to = edges[i + 1] ?? from;
    const over = passages.filter(({ part }) => part[0] <= from && part[1] >= to);
    if (to === from || !over.length) continue;
    const before = wraps.length;
    for (const piece of line.pieces) {
      const [first, last] = [Math.max(from, piece.start), Math.min(to, piece.start + piece.length)];
      if (first >= last) continue;
      const [begin, end] = [offsetOf(piece, first), offsetOf(piece, last - 1) + 1];
      const isBetween = !piece.node.data.trim() && piece.node.parentElement?.matches(NO_TEXT_IN);
      if (!isBetween) wraps.push({ node: piece.node, begin, end, over, ends: undefined });
    }
    // The marker stands behind the last letter of a passage, and is what the keyboard reaches of it.
    const last = wraps.length > before ? wraps.at(-1) : undefined;
    if (!last) continue;
    last.ends = over.find(({ part, ids }) => part[1] === to && !ids.includes(DRAFT));
    // A full stop or a comma behind that letter is in the mark with it, where it ends something and no passage begins.
    const [next, then] = [last.node.data[last.end] ?? "", last.node.data[last.end + 1] ?? ""];
    const isFree = !passages.some(({ part }) => part[0] <= to && part[1] > to);
    if (last.ends && ENDS.test(next) && next !== then && !LETTER.test(then) && isFree) last.end++;
  }
  // From the end: so the letters before a mark are still where the line has them.
  for (const { node, begin, end, over, ends } of wraps.reverse()) {
    const made = wrap(node, begin, end);
    made.dataset["comment"] = over.flatMap(({ ids }) => ids).join(" ");
    made.classList.toggle(
      "new",
      over.some(({ ids }) => ids.includes(DRAFT)),
    );
    if (!ends) continue;
    made.dataset["says"] = ends.count > 1 ? String(ends.count) : "";
    made.tabIndex = 0;
    made.setAttribute("role", "button");
    made.setAttribute("aria-label", made.textContent + ends.label);
  }
}

/** The threads that a mark is about. */
export const threadsOf = (mark: HTMLElement): string[] => (mark.dataset["comment"] ?? "").split(" ");

/** The marks on the passage of a thread, or on the one that somebody is about to comment on. */
export const marksOf = (id: string): HTMLElement[] => all(MARKS).filter((one) => threadsOf(one).includes(id));

/** What one presses with the keyboard for the card of a thread. */
export const buttonOf = (id: string): HTMLElement | undefined => marksOf(id).find((one) => one.tabIndex === 0);

/** Marks the passages of these threads stronger than the others. */
export function light(ids: readonly (string | undefined)[]): void {
  for (const one of all(MARKS))
    one.classList.toggle(
      "on",
      threadsOf(one).some((id) => ids.includes(id)),
    );
}

/** The lines that something stands in, as the browser has them: where the last one is, and how far up the first begins. */
export function linesOf(rects: readonly DOMRect[]): { first: Box; last: Box } | undefined {
  const seen = rects.filter(({ width, height }) => width > 0 && height > 0);
  const [start, end] = [seen[0], seen.at(-1)];
  if (!start || !end) return undefined;
  const lineOf = (one: DOMRect): Box => {
    const middle = one.top + one.height / 2;
    const beside = seen.filter(({ top, bottom }) => top < middle && bottom > middle);
    const [x, y] = [Math.min(...beside.map(({ left }) => left)), Math.min(...beside.map(({ top }) => top))];
    const [right, bottom] = [Math.max(...beside.map((r) => r.right)), Math.max(...beside.map((r) => r.bottom))];
    return { x: Math.round(x), y: Math.round(y), width: Math.round(right - x), height: Math.round(bottom - y) };
  };
  return { first: lineOf(start), last: lineOf(end) };
}

/** Whether a range selects words of the passage of a thread, and no others. */
export function isWithin(range: Range, id: string): boolean {
  const marks = marksOf(id);
  const words = (text: string) => text.replace(/\s+/g, " ").trim();
  const passage = words(marks.map((one) => one.textContent).join(""));
  return marks.some((one) => range.intersectsNode(one)) && passage.includes(words(String(range)));
}

/** Where the passage of a thread is in the window. */
export const placeOf = (id: string): { first: Box; last: Box } | undefined =>
  linesOf(marksOf(id).flatMap((one) => [...one.getClientRects()]));
