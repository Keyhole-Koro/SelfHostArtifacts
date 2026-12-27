/**
 * From Markdown to a text in the editor. The parser is the one that draws the page (render/doc/draw.browser.ts), so what
 * one writes in is what one read. It keeps of each part how that was written: whatever is not touched stays as it came.
 */
import { Marked, type Token, type Tokens } from "marked";
import type { Attrs, Mark, Node } from "prosemirror-model";
import { FIELD_AT, valueIn } from "../../../render/doc/fields.ts";
import { MACRO_BLOCK } from "../../../render/macros.ts";
import { AsWritten } from "./as-written.ts";
import { schema } from "./schema.ts";

const { nodes, marks } = schema;

type FieldToken = { type: "field"; raw: string; value: string };

const marked = new Marked({
  gfm: true,
  extensions: [
    MACRO_BLOCK,
    {
      name: "field",
      level: "inline",
      start: (md) => /\{\{|\\\{\\\{/.exec(md)?.index,
      tokenizer(md): FieldToken | undefined {
        const [raw, plain, escaped] = FIELD_AT.exec(md) ?? [];
        return raw === undefined ? undefined : { type: "field", raw, value: valueIn(plain ?? escaped) };
      },
    },
  ],
});

/** A text in Markdown as the editor has it. `asWritten` hears how each part of it is written. */
export function read(md: string, asWritten = new AsWritten()): Node {
  const [, start, text = "", end] = /^((?:[ \t]*\n)*)(.*?)([ \t\n]*)$/s.exec(md) ?? [];
  return nodes.doc.create(
    { start, end: text ? end : null },
    filled(blocksOf(marked.lexer(text) as Token[], asWritten)),
  );
}

/** Where the links lead that have only a name in the text, by that name: [name]: /address. */
export function addressesIn(text: string): Map<string, string> {
  const { links } = marked.lexer(text);
  return new Map(Object.entries(links).map(([name, { href }]) => [name, href ?? ""]));
}

const withoutEnd = (raw: string) => raw.replace(/\n+$/, "");

function blocksOf(tokens: readonly Token[], asWritten: AsWritten): Node[] {
  const blocks: Node[] = [];
  let gap = ""; // which can also be empty: marked takes a wide space at the end of a list for a paragraph
  for (const token of tokens) {
    const raw = withoutEnd(token.raw);
    const after = token.raw.slice(raw.length);
    if (token.type === "space" || !raw) {
      gap += token.raw;
      continue;
    }
    const last = blocks.at(-1);
    // The addresses of links stand together.
    if (token.type === "def" && last?.type === nodes.source && gap === "\n") {
      blocks.pop();
      const both = `${last.textContent}\n${raw}`;
      blocks.push(asWritten.keep(blockOf(token, both, { gap: last.attrs["gap"] }, asWritten), both));
    } else if (token.type !== "checkbox") blocks.push(asWritten.keep(blockOf(token, raw, { gap }, asWritten), raw));
    gap = after;
  }
  return blocks;
}

function blockOf(token: Token, raw: string, gap: Attrs, asWritten: AsWritten): Node {
  switch (token.type) {
    case "heading": {
      const { depth, tokens } = token as Tokens.Heading;
      const under = /^ {0,3}#/.test(raw) ? null : /[^\n]*$/.exec(raw)![0];
      return nodes.heading.create({ ...gap, level: depth, under }, lineOf(tokens));
    }
    case "paragraph":
    case "text":
      return nodes.paragraph.create(gap, lineOf((token as Tokens.Paragraph).tokens));
    case "blockquote":
      return nodes.quote.create(gap, filled(blocksOf((token as Tokens.Blockquote).tokens, asWritten)));
    case "list":
      return listOf(token as Tokens.List, gap, asWritten);
    case "code": {
      const { text, lang = "" } = token as Tokens.Code;
      const fence = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1] ?? "";
      // With empty lines at its end, marked gives one too many, which the page does not show.
      return nodes.pre.create({ ...gap, info: lang, fence }, textOf(text.replace(/\n$/, "")));
    }
    case "hr":
      return nodes.rule.create({ ...gap, text: raw });
    case "table":
      return tableOf(token as Tokens.Table, raw, gap, asWritten);
    case "macro":
      return nodes.macro.create({ ...gap, text: raw });
    default: // HTML, the address of a link, and whatever comes to be known
      return nodes.source.create(gap, textOf(raw));
  }
}

const textOf = (text: string) => (text ? schema.text(text) : null);
/** Nothing in Markdown is a paragraph without words, but one can begin to write there. */
const filled = (blocks: Node[]) => (blocks.length ? blocks : [nodes.paragraph.create()]);

function listOf({ ordered, start, loose, items }: Tokens.List, gap: Attrs, asWritten: AsWritten): Node {
  const numbers = items.map(({ raw }) => Number.parseInt(raw, 10));
  let before: string | null = null;
  const all = items.map((item) => {
    const raw = withoutEnd(item.raw);
    const marker = markerOf(raw);
    // Markdown knows a box only before words. One that still waits for them, as in a template, is a box to write behind.
    const [, waits] = item.task ? [] : (/^\[([ xX])\]$/.exec(item.text.trim()) ?? []);
    const tokens = waits ? [] : item.task ? withoutBox(item.tokens) : item.tokens;
    const done = waits ? waits !== " " : item.task ? !!item.checked : null;
    const node = nodes.item.create({ gap: before, marker, done }, filled(blocksOf(tokens, asWritten)));
    before = item.raw.slice(raw.length);
    return asWritten.keep(node, raw.slice(marker.length));
  });
  if (!ordered) return nodes.bullets.create({ ...gap, loose }, all);
  const same = numbers.length > 1 && numbers.every((number) => number === numbers[0]);
  return nodes.numbers.create({ ...gap, loose, same, start: Number(start) }, all);
}

/** The box is the item's, though it is written in its first paragraph. */
function withoutBox([first, ...others]: Token[]): Token[] {
  return first?.type === "paragraph"
    ? [{ ...first, raw: first.raw.replace(/^\[.\]\s+/, "") }, ...others]
    : [first!, ...others];
}

/** What stands before the text of an item: up to four spaces after its sign, or one when there are more or no text. */
function markerOf(raw: string): string {
  const [marker = "- ", sign = "-", , words] = /^( {0,3}(?:[*+-]|\d{1,9}[.)]))([ \t]*)(.?)/.exec(raw) ?? [];
  const spaces = marker.length - sign.length - (words?.length ?? 0);
  if (!words) return raw.split("\n")[0]!; // an item without words in its first line
  return sign + raw.slice(sign.length, sign.length + (spaces > 4 ? 1 : spaces));
}

function tableOf({ header, rows, align }: Tokens.Table, raw: string, gap: Attrs, asWritten: AsWritten): Node {
  const [first = "", rule = "", ...others] = raw.split("\n");
  const rowOf = (cells: Tokens.TableCell[], line: string) =>
    asWritten.keep(
      nodes.table_row.create(
        null,
        cells.map(({ tokens }, i) =>
          (cells === header ? nodes.table_header : nodes.table_cell).create({ align: align[i] }, lineOf(tokens)),
        ),
      ),
      line,
    );
  return nodes.table.create({ ...gap, rule }, [rowOf(header, first), ...rows.map((row, i) => rowOf(row, others[i]!))]);
}

// ---- In a line ----

/** Tags that do what a mark does. Between the two that belong together, the words have that mark. */
const TAGS: Record<string, "strong" | "em" | "strike"> = {
  strong: "strong",
  b: "strong",
  em: "em",
  i: "em",
  del: "strike",
  s: "strike",
};

function lineOf(tokens: readonly Token[], on: readonly Mark[] = []): Node[] {
  const line: Node[] = [];
  const depth = on.length;
  const add = (...more: Node[]) => line.push(...more);
  const say = (words: string, ...more: Mark[]) => {
    if (words) add(schema.text(words, [...on, ...more]));
  };
  const inside = (mark: Mark, inner: readonly Token[]) => add(...lineOf(inner, mark.addToSet(on)));
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const { raw } = token;
    switch (token.type) {
      case "text":
        if ("tokens" in token && token.tokens) add(...lineOf(token.tokens, on));
        else for (const [words, as] of lettersIn(raw)) say(words, ...(as === undefined ? [] : [wrote(as, words)]));
        break;
      case "escape":
        say(token["text"], wrote(raw, token["text"]));
        break;
      case "strong":
        inside(marks.strong.create({ by: raw.slice(0, 2), depth }), token.tokens!);
        break;
      case "em":
        inside(marks.em.create({ by: raw[0], depth }), token.tokens!);
        break;
      case "del":
        inside(marks.strike.create({ by: /^~+/.exec(raw)?.[0], depth }), token.tokens!);
        break;
      case "codespan": {
        const ticks = /^`+/.exec(raw)![0].length;
        const all = raw.slice(ticks, -ticks);
        const words = all.length > token["text"].length ? all.slice(1, -1) : all; // without a space at both ends
        const code = marks.code.create({ depth });
        for (const [i, part] of words.split("\n").entries()) {
          if (i) say(" ", code, wrote("\n", " "));
          say(part, code);
        }
        break;
      }
      case "link":
        inside(linkOf(token as Tokens.Link, depth), token.tokens!);
        break;
      case "image": {
        const { href, title, text } = token as Tokens.Image;
        add(nodes.picture.create({ src: href, alt: text, title: title ?? null, text: raw }, null, on));
        break;
      }
      case "br":
        add(nodes.break.create({ text: raw }, null, on));
        break;
      case "field":
        add(nodes.field.create({ text: raw, value: (token as unknown as FieldToken).value }, null, on));
        break;
      case "checkbox":
        break; // It is the item's.
      default: {
        const mark = TAGS[/^<([a-z]+)>$/i.exec(raw)?.[1]?.toLowerCase() ?? ""];
        const end = mark ? closes(tokens, i) : -1;
        if (mark && end > 0) {
          inside(marks[mark].create({ by: raw, depth }), tokens.slice(i + 1, end));
          i = end;
        } else if (/^<br[ \t]*\/?>$/i.test(raw)) add(nodes.break.create({ text: raw }, null, on));
        else add(nodes.tag.create({ text: raw }, null, on));
      }
    }
  }
  return line;
}

/** Where the tag closes that the token at `start` opens. */
function closes(tokens: readonly Token[], start: number): number {
  const name = tokens[start]!.raw.slice(1).toLowerCase();
  let open = 0;
  for (let i = start; i < tokens.length; i++) {
    const tag = tokens[i]!.type === "html" ? tokens[i]!.raw.toLowerCase() : "";
    if (tag === `<${name}`) open++;
    else if (tag === `</${name}` && --open === 0) return i;
  }
  return -1;
}

function linkOf({ raw, text, href, title }: Tokens.Link, depth: number): Mark {
  const words = `[${text}]`;
  const auto = raw.startsWith("<") ? "<" : raw.startsWith("[") ? null : "";
  // The words may have line breaks or signs that marked has read in another way.
  const after = auto === null && raw.startsWith(words) ? raw.slice(words.length) : null;
  return marks.link.create({ href, title: title ?? null, after, auto, depth });
}

const wrote = (text: string, as: string) => marks.as.create({ text, for: as });

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  middot: "·",
  bull: "•",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  times: "×",
  deg: "°",
  larr: "←",
  uarr: "↑",
  rarr: "→",
  darr: "↓",
};

/** The words of a text, and what is written in it for other letters. A name that is not here is shown as it is written. */
function* lettersIn(text: string): Generator<[words: string, as?: string]> {
  let at = 0;
  for (const { 0: as, 1: name, 2: hex, 3: number, index } of text.matchAll(
    /\n|&(?:([a-z]+)|#x([\da-f]{1,6})|#(\d{1,7}));/gi,
  )) {
    const code = hex ? Number.parseInt(hex, 16) : Number(number);
    const letter = as === "\n" ? " " : name ? NAMED[name] : code > 0 && code <= 0x10ffff && String.fromCodePoint(code);
    if (!letter) continue;
    yield [text.slice(at, index)];
    yield [letter, as];
    at = index + as.length;
  }
  yield [text.slice(at)];
}
