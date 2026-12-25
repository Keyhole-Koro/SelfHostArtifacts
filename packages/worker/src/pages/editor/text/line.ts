/** The words of a paragraph, a heading or a cell in Markdown. */
import type { Attrs, Mark, Node } from "prosemirror-model";
import { schema } from "./schema.ts";

const { nodes, marks } = schema;

/** What can be done to have words read as words. */
export interface Care {
  /** What means something at the beginning of a line has a backslash before it, */
  starts?: boolean;
  /** and so does what means something anywhere. */
  signs?: boolean;
  /** An address is no link by itself: that takes along what follows it. */
  addresses?: boolean;
  /** Bold and the like are tags of HTML: beside some letters the signs for it do not work, as in **「あ」**は. */
  tags?: boolean;
}

export interface Line extends Care {
  /** Where the links lead that have only a name in the text, by that name. */
  named: ReadonlyMap<string, string>;
  /** In a heading or a table, a line break is a tag. */
  isOneLine?: boolean;
  inTable?: boolean;
}

/** A word, or the spaces between two; or a thing that stands among them. */
interface Piece {
  /** How it is written, when that is known already. */
  text?: string | undefined;
  words: string;
  isSpace?: boolean;
  isBreak?: boolean;
  marks: readonly Mark[];
}

export function lineOf(line: Node, how: Line): string {
  const pieces = withoutEnds(piecesOf(line, how));
  for (const type of [marks.strong, marks.em, marks.strike]) moveSpacesOut(pieces, type.name);
  let text = "";
  let open: Mark[] = [];
  for (const [i, piece] of pieces.entries()) {
    const goOn = open.findIndex((mark) => !mark.isInSet(piece.marks));
    if (goOn >= 0) {
      text += ends(open.slice(goOn), text, how);
      open = open.slice(0, goOn);
    }
    const lastsFor = (mark: Mark) => {
      const end = pieces.findIndex((later, at) => at > i && !mark.isInSet(later.marks));
      return end < 0 ? pieces.length : end;
    };
    // What lasts longer is around what ends before it.
    const more = piece.marks
      .filter((mark) => !mark.isInSet(open))
      .sort((a, b) => lastsFor(b) - lastsFor(a) || a.attrs["depth"] - b.attrs["depth"]);
    for (const mark of more) {
      const sign = beginning(mark, how);
      // Behind a "!", a link would be a picture.
      if (sign === "[") text = text.replace(/(?<!\\)!$/, "\\!");
      text += sign;
    }
    open.push(...more);
    text += piece.text ?? escaped(piece.words, !i || !!pieces[i - 1]?.isBreak, how);
  }
  text += ends(open, text, how);
  return how.inTable ? text.replaceAll("|", "\\|") : text;
}

function piecesOf({ children }: Node, { isOneLine, inTable }: Line): Piece[] {
  const pieces: Piece[] = [];
  /** The code that the last nodes are a part of. */
  let code: { words: string; piece: Piece } | undefined;
  for (const { type, attrs, marks: all, text: words = "" } of children) {
    const isCode = type === nodes.text && !!marks.code.isInSet(all);
    // An address in angle brackets is that only as a whole, and one without them is a link by itself.
    const link = marks.link.isInSet(all)?.attrs;
    const isLink =
      link && (link["auto"] === null || (link["auto"] && [words, `mailto:${words}`].includes(link["href"])));
    const around = all.filter(
      (mark) =>
        mark.type !== marks.as &&
        mark.type !== marks.code &&
        (mark.type !== marks.link || (isLink && !(isCode && link["auto"]))),
    );
    if (isLink && link["auto"] && !isCode) {
      pieces.push({ text: words, words, marks: around });
      code = undefined;
      continue;
    }
    const as = marks.as.isInSet(all)?.attrs;
    const isWrap = as?.["text"] === "\n" && !words.trim();
    const add = (piece: Omit<Piece, "marks">) => pieces.push({ ...piece, marks: around });
    if (isCode) {
      const more = isWrap && !isOneLine ? "\n" : words;
      if (code && isSameSet(code.piece.marks, around)) code.words += more;
      else {
        code = { words: more, piece: { words: "code", marks: around } };
        pieces.push(code.piece);
      }
      code.piece.text = codeOf(code.words);
      continue;
    }
    code = undefined;
    if (isWrap) add({ text: isOneLine ? " " : "\n", words, isSpace: true, isBreak: !isOneLine });
    else if (type === nodes.break) {
      const text = isOneLine && attrs["text"].includes("\n") ? "<br>" : attrs["text"];
      add({ text, words, isSpace: true, isBreak: true });
    } else if (type !== nodes.text) add({ text: attrs["text"] ?? addressed(attrs), words: "a thing" });
    // In a table, | is written in another way than elsewhere.
    else if (as && !words.replaceAll(as["for"], "") && !(inTable && words.includes("|")))
      add({ text: words.replaceAll(as["for"], () => as["text"]), words, isSpace: !words.trim() });
    else
      for (const part of words.split(/([ \t]+|\n)/).filter(Boolean))
        if (part === "\n") add({ text: isOneLine ? "<br>" : "\\\n", words: part, isSpace: true, isBreak: true });
        else if (/[^ \t]/.test(part)) add({ words: part });
        else add({ text: part, words: part, isSpace: true });
  }
  return pieces;
}

const isSameSet = (a: readonly Mark[], b: readonly Mark[]) =>
  a.length === b.length && a.every((mark, i) => mark.eq(b[i]!));

/** Without spaces and breaks at the ends, and without spaces at the ends of each line. */
function withoutEnds(pieces: Piece[]): Piece[] {
  const isEmpty = (piece?: Piece) => piece?.isSpace && !/[^ \t\n\\]|<br/.test(piece.text ?? "");
  while (isEmpty(pieces[0])) pieces.shift();
  while (isEmpty(pieces.at(-1))) pieces.pop();
  return pieces.filter((piece, i) => {
    if (piece.isBreak || !isEmpty(piece)) return true;
    const next = pieces.slice(i).find((later) => later.isBreak || !isEmpty(later));
    return !next?.isBreak && !pieces.slice(0, i).findLast((earlier) => earlier.isBreak || !isEmpty(earlier))?.isBreak;
  });
}

/** Markdown does not take words as bold that begin or end with a space: that stands before or after them, then. */
function moveSpacesOut(pieces: Piece[], name: string): void {
  const isOn = (piece?: Piece) => piece?.marks.find(({ type }) => type.name === name);
  const takeOff = (piece: Piece) => {
    piece.marks = piece.marks.filter(({ type }) => type.name !== name);
  };
  for (const list of [pieces, pieces.toReversed()])
    for (const [i, piece] of list.entries()) {
      const mark = isOn(piece);
      if (piece.isSpace && mark && !isOn(list[i - 1])?.eq(mark)) takeOff(piece);
    }
}

const TAG = { strong: "strong", em: "em", strike: "del" };

function beginning({ type, attrs }: Mark, { tags }: Care): string {
  if (type === marks.link) return attrs["auto"] ?? "[";
  return tags && !attrs["by"].startsWith("<") ? `<${TAG[type.name as keyof typeof TAG]}>` : attrs["by"];
}

function ends(open: readonly Mark[], before: string, how: Line): string {
  let text = "";
  for (const mark of open.toReversed())
    text += mark.type === marks.link ? endOfLink(mark, before + text, how) : beginning(mark, how).replace("<", "</");
  return text;
}

function endOfLink({ attrs: { href, title, after, auto } }: Mark, before: string, { named }: Line): string {
  if (auto !== null) return auto && ">";
  const words = before.slice(before.lastIndexOf("[") + 1);
  return `]${after?.startsWith("(") || leadsTo(after, words, named) ? after : addressOf(href, title)}`;
}

/** Where a link leads of which the text has only a name: behind its words, or its words are that name. */
export function leadsTo(after: string | null, words: string, named: Line["named"]): string | undefined {
  if (after === null) return undefined;
  const name = /^\[(.+)\]$/s.exec(after)?.[1] ?? words;
  return named.get(name.toLowerCase().replace(/\s+/g, " "));
}

function addressOf(href: string, title: string | null): string {
  const isPlain = /^[^\s<>()]+$/.test(href);
  return `(${isPlain ? href : `<${href.replace(/[<>]/g, encodeURIComponent)}>`}${title ? ` "${title.replaceAll('"', '\\"')}"` : ""})`;
}

/** A picture that is new in the text. */
const addressed = ({ src, alt, title }: Attrs) => `![${alt.replace(/[[\]\\]/g, "\\$&")}]${addressOf(src, title)}`;

function codeOf(words: string): string {
  const ticks = "`".repeat(longestRun(words) + 1);
  const space = /^`|`$|^\s.*\S.*\s$/s.test(words) ? " " : "";
  return `${ticks}${space}${words}${space}${ticks}`;
}
/** How many backticks stand in a row. */
export const longestRun = (words: string, sign = "`"): number =>
  Math.max(0, ...(words.match(sign === "`" ? /`+/g : /~+/g) ?? []).map(({ length }) => length));

/** What Markdown takes for something else at the beginning of a line: a heading, a quote, an item, a line, code, a table. */
const AT_START = /^(#{1,6}$|>|[-+*]$|\d{1,9}[.)]$|=+$|-{2,}|[*_]{3,}$|`{3}|~{3}|\||<|\{\{|\[|:?-+:?$)/;

/** An address in the text is a link by itself, with all that follows until a space. */
const ADDRESS = /((?:https?:\/\/|www\.)[^<]+)/i;

function escaped(words: string, isAtStart: boolean, { starts, signs, addresses }: Care): string {
  let text = words;
  if (signs && addresses) text = asWords(words).replace(/:(?=\/\/)|(?<=\bwww)\.|@/gi, "\\$&");
  else if (signs)
    text = words
      .split(ADDRESS)
      .map((part, i) => (i % 2 ? part : asWords(part)))
      .join("");
  if (starts && isAtStart && AT_START.test(words) && !text.startsWith("\\")) text = text.replace(/^(\d*)/, "$1\\");
  return text;
}

/** Without what Markdown takes for something else in the middle of a line. */
const asWords = (words: string) =>
  words
    .replace(/[\\`*~[\]<]|\{\{|&(?=#?\w+;)|!(?=\[)/g, (sign) => sign.replace(/./g, "\\$&"))
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_");
