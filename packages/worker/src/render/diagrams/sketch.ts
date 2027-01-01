/**
 * Sketches: boxes and arrows that find their own places, and drafts of screens. They are written in a few signs, which
 * anybody can type, and can read where nothing draws them. Here a text is taken apart; sketch.browser.ts draws it.
 *
 * Each line is a part, and what is indented under a line is in it. What a line is, its beginning says:
 *
 *   row               what is in it stands side by side, or below each other where there is no room for that
 *   column            below each other
 *   grid 3            in so many columns, or in fewer
 *   box Title         a box. So is any other line that has something in it. "box:blue" has a colour, one of the HUES
 *   screen Title      a window
 *   # Title           a heading, and "## Title" a smaller one
 *   = 1,240           a large number
 *   > words           small words
 *   - words           a list, and "1. words" one with numbers
 *   | a | b |         a table. Its first row is the head when "|---|---|" follows: "---:" has a column end at the right
 *   ---               a line across
 *   -> words          an arrow, from what stands before it to what comes next. There are "<-" and "<->", too
 *
 * And within a line: [Button] [[Main button]] [text____] [x] [ ] (x) ( ) [58%] ![Picture] [Link](…) {Tag} {green:Tag}
 * **strong** `code`, and " ... " pushes apart what stands around it. After a backslash a sign is only what it looks like.
 *
 * ![What it shows](list.png) is a picture that there is, and not only a place for one. It is large when its line has
 * nothing else. What is indented under such a line stands below the picture, or beside it, and can say something of it:
 *
 *   @620,80 words     of a place: so far from its left and from its top, in its own pixels or in percent (@50%,10%)
 *   @40,200,300,90    of a part, which gets a frame: so wide and so high
 */

import type { Size } from "../../ui/diagrams.ts";

/** The names of the colours, in the order of `series` (colours.ts). */
export const HUES = ["blue", "yellow", "pink", "green", "purple", "red", "teal", "orange"] as const;
export type Hue = (typeof HUES)[number];

/** What stands in a line. What can be ticked has "x" as its text, or a space, and a bar how much of it is full, of 100. */
export interface Word {
  kind:
    | "text"
    | "strong"
    | "code"
    | "link"
    | "tag"
    | "button"
    | "main"
    | "field"
    | "tick"
    | "choice"
    | "bar"
    | "picture"
    | "space";
  text: string;
  hue?: Hue | undefined;
  /** Where a picture is, as it is written. */
  file?: string | undefined;
}

const PICTURE = String.raw`!\[(?<picture>[^[\]]*)\](?:\((?<file>[^()\s]+)\))?`;

/** None of them looks for its end behind the beginning of another one: so a long text without ends takes no longer. */
const SIGNS = new RegExp(
  [
    String.raw`\\(?<plain>[^\w\s])`,
    "`(?<code>[^`]+)`",
    String.raw`\*\*(?<strong>(?:(?!\*\*).)+)\*\*`,
    PICTURE,
    String.raw`\[\[(?<main>[^[\]]+)\]\]`,
    String.raw`\[(?<link>[^[\]]+)\]\([^()\s]*\)`,
    String.raw`\[(?<tick>[ x])\]`,
    String.raw`\[(?<bar>\d{1,3})%\]`,
    String.raw`\[(?<field>[^[\]]*[^[\]_]|)_{2,}\]`,
    String.raw`\[(?<button>[^[\]]+)\]`,
    String.raw`(?<!\S)\((?<choice>[ x])\)(?!\S)`,
    String.raw`\{(?:(?<hue>${HUES.join("|")}):)?(?<tag>[^{}]+)\}`,
    String.raw`(?<!\S)(?<space>\.{3})(?=\s+\S)`,
  ].join("|"),
  "gi",
);

const hueOf = (name = ""): Hue | undefined => HUES.find((hue) => hue === name.toLowerCase());

export function wordsIn(line: string): Word[] {
  const words: Word[] = [];
  const say = (text: string) => {
    const last = words.at(-1);
    if (last?.kind === "text") last.text += text;
    else if (text) words.push({ kind: "text", text });
  };
  let at = 0;
  for (const { 0: all, index, groups } of line.matchAll(SIGNS)) {
    say(line.slice(at, index));
    at = index + all.length;
    const { plain, hue, file, ...signs } = groups!;
    if (plain) {
      say(plain);
    } else {
      const [kind, text] = Object.entries(signs).find(([, text]) => text !== undefined) as [Word["kind"], string];
      words.push({ kind, text, hue: hueOf(hue), file });
    }
  }
  say(line.slice(at));
  return words;
}

const NUMBER = String.raw`\d+(?:\.\d+)?%?`;
const TWO = String.raw`${NUMBER}\s*,\s*${NUMBER}`;

/** How the line of each kind of part is written. The first that fits counts, and the last one always does. */
const LINES = {
  row: /^row$/i,
  column: /^column$/i,
  grid: /^grid(?:\s+(?<columns>[1-9]))?$/i,
  screen: /^screen(?:\s+(?<words>.+))?$/i,
  box: /^box(?::(?<hue>\w+))?(?:\s+(?<words>.+))?$/i,
  line: /^-{3,}$/,
  arrow: /^(?<sign><-+>?|-+>|[←→↔↑↓↕])\s*(?<words>.*)$/,
  heading: /^#\s+(?<words>.+)$/,
  subheading: /^#{2,6}\s+(?<words>.+)$/,
  number: /^=\s+(?<words>.+)$/,
  small: /^>\s+(?<words>.+)$/,
  item: /^(?:[-*]\s+|・\s*)(?<words>.+)$/,
  step: /^(?<sign>\d{1,3})[.)]\s+(?<words>.+)$/,
  table: /^\|(?<cells>.+)\|$/,
  picture: new RegExp(`^${PICTURE}$`),
  mark: new RegExp(String.raw`^@\s*(?<place>${TWO}(?:\s*,\s*${TWO})?)(?:\s+(?<words>.+))?$`),
  text: /^(?<words>.+)$/,
};

export interface Part {
  kind: keyof typeof LINES;
  /** What its line says: the title of a box or of a screen, or what stands at an arrow. */
  words: Word[];
  parts: Part[];
  /** The colour of a box. */
  hue?: Hue | undefined;
  /** How many columns a grid has. */
  columns?: number;
  /** The number of a step or of a mark, or an arrow as it is written. */
  sign?: string;
  /** What a mark says something of, as it is written. */
  place?: string;
  table?: Table;
}

export interface Table {
  rows: Word[][][];
  /** So many of the rows are its head. */
  heads: number;
  /** On which side the words of each column stand. */
  sides: ("left" | "center" | "right")[];
}

/** What turns into a box with its words as the title as soon as there is something in it. */
const TITLES = ["text", "heading", "subheading", "number", "small"];
/** What nothing can be in: it is beside that then. */
const CLOSED = ["line", "table"];
/** What is indented more often than this is in the same part as what is around it. */
const DEEPEST = 8;

/** The whole of a sketch: a column of all that begins at its edge. */
export function sketchOf(source: string): Part {
  const whole: Part = { kind: "column", words: [], parts: [] };
  // What the next line can be in, the innermost at the end.
  const open = [{ part: whole, indent: -1 }];
  for (const line of source.split("\n")) {
    const text = line.trim();
    if (!text) continue;
    const indent = line.replace(/[\t\u3000]/g, "  ").search(/\S/);
    while (open.at(-1)!.indent >= indent) open.pop();
    const { part: around } = open.at(-1)!;
    const before = around.parts.at(-1);
    // A mark belongs to its picture, also when it only follows it.
    const picture = [before, around].find((one) => one?.kind === "picture");
    const part = partOf(text, before, picture);
    const holder = part.kind === "mark" ? picture! : around;
    if (TITLES.includes(holder.kind)) holder.kind = "box";
    if (part !== before) holder.parts.push(part);
    if (!CLOSED.includes(part.kind) && open.length <= DEEPEST) open.push({ part, indent });
  }
  return whole;
}

/** The part that a line is. The next row of a table is no other than the table, and without a picture there is no mark. */
function partOf(text: string, before?: Part, picture?: Part): Part {
  for (const [kind, line] of Object.entries(LINES) as [Part["kind"], RegExp][]) {
    const found = line.exec(text);
    if (!found || (kind === "mark" && !picture)) continue;
    const { words = kind === "picture" ? text : "", hue, columns, sign, place, cells } = found.groups ?? {};
    const part: Part = { kind, words: wordsIn(words), parts: [], hue: hueOf(hue) };
    if (columns) part.columns = Number(columns);
    if (sign) part.sign = sign;
    if (place) Object.assign(part, { place, sign: `${picture!.parts.filter((one) => one.place).length + 1}` });
    if (!cells) return part;
    const { table = { rows: [], heads: 0, sides: [] } } = before ?? {};
    addRow(table, cells);
    return before?.table ? before : { ...part, table };
  }
  throw new Error("There is no such line.");
}

function addRow(table: Table, row: string): void {
  const cells = row.split(/(?<!\\)\|/).map((cell) => cell.trim());
  if (cells.every((cell) => /^:?-+:?$/.test(cell))) {
    table.heads = table.rows.length;
    table.sides = cells.map((cell) => (cell.endsWith(":") ? (cell.startsWith(":") ? "center" : "right") : "left"));
  } else {
    table.rows.push(cells.map(wordsIn));
  }
}

/**
 * Where a mark is on a picture that is so large, each of 1: how far from its left and from its top, and how wide and how
 * high a part is. Nothing is outside of the picture.
 */
export function placeIn(place: string, { width, height }: Size): number[] {
  const [x = 0, y = 0, ...size] = place.split(",").map((number, i) => {
    const whole = number.includes("%") ? 100 : i % 2 ? height : width;
    return Math.min(1, Number.parseFloat(number) / whole);
  });
  return [x, y, ...size.map((side, i) => Math.min(side, 1 - (i ? y : x)))];
}

/** All that one reads in a sketch, part by part, for whoever hears it. */
export function saidIn({ words, table, parts }: Part): string[] {
  const said = (line: Word[]) =>
    line
      .map(({ kind, text }) => ({ tick: "", choice: "", space: " ", bar: `${text}%` })[kind as string] ?? text)
      .join("")
      .replace(/\s+/g, " ")
      .trim();
  const cells = table?.rows.flat() ?? [];
  return [...[words, ...cells].map(said), ...parts.flatMap(saidIn)].filter(Boolean);
}
