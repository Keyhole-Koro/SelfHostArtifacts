/**
 * From a text in the editor to Markdown. A part that nobody has touched is written as it was, letter by letter: so what
 * one person changes is all that is new for others, and for a merge. Any other part is written as its like were in this
 * text, and with as few signs as it takes to be read as what stands in the editor.
 */
import type { Node } from "prosemirror-model";
import type { AsWritten, Part } from "./as-written.ts";
import { type Care, type Line, leadsTo, lineOf, longestRun } from "./line.ts";
import { isAddresses, isNothing, isTask, lookOf } from "./look.ts";
import { addressesIn, read } from "./read.ts";
import { schema } from "./schema.ts";

const { nodes, marks } = schema;

export function write(doc: Node, asWritten: AsWritten): string {
  const text = new Writer(asWritten, doc).blocks(doc);
  const { start, end } = doc.attrs;
  return start + text + (end ?? (text && "\n"));
}

/** What is tried to have words read as words, from the least on. */
const CARE: readonly Care[] = [
  {},
  { tags: true },
  { starts: true },
  { signs: true },
  { starts: true, signs: true },
  { starts: true, signs: true, tags: true },
  { starts: true, signs: true, addresses: true },
  { starts: true, signs: true, addresses: true, tags: true },
];

/** A block as it is written. */
interface Block {
  node: Node;
  text: string;
}

/** The sign of an item, with the spaces around it. */
const MARKER = /^( *)([*+-]|\d+([.)]))([ \t]*)/;
/** Of two lists in a row, the second has another sign. */
const OTHER: Record<string, string> = { "-": "*", "*": "-", "+": "-", ".": ")", ")": "." };

class Writer {
  readonly #asWritten: AsWritten;
  /** Where links lead whose address stands elsewhere: a part of the text that is read alone needs them, too. */
  readonly #elsewhere: string;
  readonly #named: ReadonlyMap<string, string>;
  /** Whether some links have lost that address. */
  readonly #hasLost: boolean;

  constructor(asWritten: AsWritten, doc: Node) {
    this.#asWritten = asWritten;
    let addresses = "";
    doc.descendants((node) => {
      if (isAddresses(node)) addresses += `\n\n${node.textContent}`;
      return !node.isTextblock;
    });
    this.#elsewhere = addresses;
    this.#named = addressesIn(this.#elsewhere);
    this.#hasLost = this.#lacksOne(doc);
  }

  /** How a block was written, if that still says the same. */
  #known(node: Node): Part | undefined {
    return this.#hasLost && this.#lacksOne(node) ? undefined : this.#asWritten.of(node);
  }

  #lacksOne(node: Node): boolean {
    if (!node.isText) return node.children.some((child) => this.#lacksOne(child));
    const link = marks.link.isInSet(node.marks)?.attrs;
    return (
      !!link &&
      link["after"] !== null &&
      !link["after"].startsWith("(") &&
      !leadsTo(link["after"], node.text!, this.#named)
    );
  }

  /** The blocks in one, as if there were none around them. */
  blocks(around: Node): string {
    let text = "";
    let before: Block | undefined;
    for (const node of around.children) {
      if (isNothing(node) && !this.#known(node)) continue;
      // Behind the sign of an item, a line would be one with that: "- ---".
      const isAlone = around.type === nodes.item && !before && node.type === nodes.rule;
      const block = { node, text: isAlone ? "___" : this.#block(node, before) };
      text += (before ? this.#between(before, block, around) : "") + block.text;
      before = block;
    }
    return text;
  }

  /** What stands between two blocks: what did before, as long as they are read as two. */
  #between(before: Block, { node, text }: Block, around: Node): string {
    const isTight = around.type === nodes.item && [nodes.bullets, nodes.numbers].includes(node.type);
    const gap: string = node.attrs["gap"] ?? (isTight ? "\n" : "\n\n");
    if (/\n[ \t]*\n/.test(gap)) return gap;
    return this.#isRead(before.text + gap + text, [before.node, node]) ? gap : "\n\n";
  }

  /** Whether a text is read as these blocks. */
  #isRead(text: string, as: readonly Node[]): boolean {
    return lookOf(read(text + this.#elsewhere).children) === lookOf(as);
  }

  #block(node: Node, before?: Block): string {
    const { type, attrs } = node;
    const known = this.#known(node)?.text;
    if (type === nodes.bullets || type === nodes.numbers) {
      const like = node.children.find((item) => item.attrs["marker"]);
      const sign = signOf(known ?? like?.attrs["marker"], type === nodes.numbers);
      const isTaken = before?.node.type === type && signOf(before.text, type === nodes.numbers) === sign;
      return known !== undefined && !isTaken ? known : this.#list(node, isTaken ? OTHER[sign]! : sign);
    }
    if (known !== undefined) return known;
    if (type === nodes.paragraph) return this.#line(node);
    if (type === nodes.heading) return this.#heading(node);
    if (type === nodes.quote) return this.blocks(node).replace(/^.*$/gm, (line) => (line ? `> ${line}` : ">"));
    if (type === nodes.table) return this.#table(node);
    if (type === nodes.pre) return codeBlock(node, before?.node);
    return node.isLeaf ? attrs["text"] : node.textContent.trimEnd();
  }

  #heading(heading: Node): string {
    const { level, under } = heading.attrs;
    const isUnder = !!under && !!heading.textContent.trim() && level === (under.includes("=") ? 1 : 2);
    return this.#line(
      heading,
      // Signs at its end would be no part of it.
      (words) =>
        isUnder ? `${words}\n${under}` : `${"#".repeat(level)} ${words.replace(/(^| )(#+)$/, "$1\\$2")}`.trimEnd(),
      { isOneLine: !isUnder },
    );
  }

  // ---- Lists ----

  #list(list: Node, sign: string): string {
    const { start, same, loose } = list.attrs;
    const items = list.children.filter((item) => !isNothing(item));
    const like = items.find((item) => item.attrs["marker"])?.attrs["marker"];
    return items
      .map((item, i) => {
        const [, lead = "", , , spaces = ""] = MARKER.exec(item.attrs["marker"] ?? like ?? "") ?? [];
        const number = list.type === nodes.numbers ? start + (same ? 0 : i) : "";
        const marker = `${lead}${number}${sign}${spaces || " "}`;
        // HTML goes on until an empty line.
        const isOpen = lastIn(items[i - 1])?.type === nodes.source;
        const gap = i ? (isOpen ? "\n\n" : (item.attrs["gap"] ?? (loose ? "\n\n" : "\n"))) : "";
        const text = this.#item(item, marker.length);
        return `${gap}${marker}${isRule(marker + text) ? "\\" : ""}${text}`;
      })
      .join("");
  }

  /** An item without its sign, all lines of which but the first stand `inset` to the right. */
  #item(item: Node, inset: number): string {
    const further = (text: string, was: number) =>
      text.replace(new RegExp(`\\n {${was}}(?=[^\\n])`, "g"), `\n${" ".repeat(inset)}`);
    const known = this.#known(item);
    if (known) return further(known.text, known.node.attrs["marker"].length);
    const text = further(this.blocks(item), 0);
    // A box is one only before a letter, and what looks like one is one: also alone, where it waits for its words.
    if (isTask(item)) return `[${item.attrs["done"] ? "x" : " "}] ${text.replace(/^\u3000/, "&#x3000;")}`;
    return text.replace(/^\[(?=[ x]\](?: |$))/i, "\\[");
  }

  // ---- Tables ----

  #table(table: Node): string {
    const [head, ...rows] = table.children.map((row) => this.#row(row));
    const aligned = table.child(0).children.map((cell) => cell.attrs["align"]);
    const was: string | null = table.attrs["rule"];
    const is = aligned.map((align) => RULES[align as keyof typeof RULES] ?? "---");
    const cells = (was ?? "").replace(/^\s*\||\|\s*$/g, "").split("|");
    const isStill = cells.length === is.length && cells.every((cell, i) => cell.trim().replace(/-+/, "---") === is[i]);
    return [head, isStill ? was : `| ${is.join(" | ")} |`, ...rows].join("\n");
  }

  #row(row: Node): string {
    const known = this.#known(row);
    if (known) return known.text;
    const cells = row.children.map((cell) => {
      const words = nodes.paragraph.create(null, cell.content);
      return this.#tried(
        (care) => lineOf(cell, { ...care, named: this.#named, isOneLine: true, inTable: true }),
        (text) => {
          const inTable = read(`| ${text} |\n| --- |`).child(0);
          return (
            inTable.type === nodes.table &&
            lookOf([nodes.paragraph.create(null, inTable.child(0).child(0).content)]) === lookOf([words])
          );
        },
      );
    });
    return `| ${cells.join(" | ")} |`;
  }

  // ---- Words ----

  #line(node: Node, inBlock = (words: string) => words, how: Partial<Line> = {}): string {
    return this.#tried(
      (care) => inBlock(lineOf(node, { ...how, ...care, named: this.#named })),
      (text) => this.#isRead(text, [node]),
    );
  }

  /** The first way to write it that is read as it is meant. */
  #tried(write: (care: Care) => string, isRead: (text: string) => boolean): string {
    for (const care of CARE) {
      const text = write(care);
      if (isRead(text)) return text;
    }
    return write(CARE.at(-1)!);
  }
}

const RULES = { left: ":---", center: ":---:", right: "---:" };

/** With the sign of its item, a line of nothing but such signs would be a rule: "* **". */
const isRule = (text: string) => /^ {0,3}([-*])[ \t]*(\1[ \t]*){2,}(\n|$)/.test(text);

/** The last block in these. */
const lastIn = (node?: Node): Node | undefined => (node?.lastChild?.isBlock ? lastIn(node.lastChild) : node);

/** The sign that the items of a list have in common. */
function signOf(list: string | null, isNumbered: boolean): string {
  const [, , sign = "", afterNumber = ""] = MARKER.exec(list ?? "") ?? [];
  return isNumbered ? afterNumber || "." : afterNumber ? "-" : sign || "-";
}

function codeBlock({ textContent: text, attrs: { info, fence } }: Node, before?: Node): string {
  // Behind a list, what stands four letters in would be a part of its last item.
  const isInset =
    !fence &&
    !info &&
    /^[^\n]*\S/.test(text) &&
    !text.endsWith("\n") &&
    before?.type.name !== "bullets" &&
    before?.type.name !== "numbers";
  if (isInset) return text.replace(/^(?=.)/gm, "    ");
  const sign = fence.startsWith("~") ? "~" : "`";
  const marks = sign.repeat(Math.max(fence.length, 3, longestRun(text, sign) + 1));
  return `${marks}${info}\n${text}${text ? "\n" : ""}${marks}`;
}
