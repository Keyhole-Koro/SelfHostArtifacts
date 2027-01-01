/**
 * What leaves the editor and comes into it as plain text: Markdown, so that it can go to an agent, into a file or an
 * issue, and come back from there. Between two texts with a look of their own, the browser carries that along (schema.ts).
 */
import { Fragment, type Node, type ResolvedPos, Slice } from "prosemirror-model";
import type { AsWritten } from "./as-written.ts";
import { around, LISTS } from "./commands.ts";
import { read } from "./read.ts";
import { schema } from "./schema.ts";
import { write } from "./write.ts";

const { nodes, marks } = schema;

/** The words themselves, where all that is taken stands in one block: a name, or a line of code. */
export function copied({ content }: Slice, asWritten: AsWritten): string {
  let within: Node | null = content.firstChild;
  let all: Fragment = content;
  while (within && all.childCount === 1 && !within.isTextblock) [all, within] = [within.content, within.firstChild];
  if (all.childCount === 1 && within?.isTextblock) return wordsOf(within);
  // Of some cells of a table, only their rows come along.
  const blocks = content.firstChild?.type === nodes.table_row ? nodes.table.create(null, content) : content;
  return write(nodes.doc.create(null, blocks), asWritten).trimEnd();
}

const wordsOf = (block: Node): string =>
  block.textBetween(0, block.content.size, "\n", (node) => node.type.spec.leafText?.(node) ?? "");

/** Words without a sign of Markdown stay in their lines. In Markdown, a line that ends goes on in the next one. */
export function pasted(text: string, $at: ResolvedPos): Slice {
  const { children } = read(text.replace(/\r\n?/g, "\n"));
  return asItGoesIn(Slice.maxOpen(Fragment.from(children.every(isPlain) ? children.map(inLines) : children)), $at);
}

/** Its first and last paragraph go into the line, and items into a list. Nothing else becomes a part of what is there. */
export function asItGoesIn({ content, openStart, openEnd }: Slice, $at: ResolvedPos): Slice {
  const isInList = !!around($at, LISTS);
  const goesIn = ({ type }: Node) => type === nodes.paragraph || (isInList && LISTS.includes(type));
  const [first, last] = [content.firstChild, content.lastChild];
  if (!first?.isBlock || !last) return new Slice(content, openStart, openEnd);
  return new Slice(content, goesIn(first) ? openStart : 0, goesIn(last) ? openEnd : 0);
}

const isBreak = (node: Node) => marks.as.isInSet(node.marks)?.attrs["text"] === "\n";
const isPlain = ({ type, children }: Node) =>
  type === nodes.paragraph && children.every((node) => node.isText && (!node.marks.length || isBreak(node)));
const inLines = (block: Node) =>
  block.copy(
    nodes.paragraph.create(
      null,
      block.children.map((node) => (isBreak(node) ? nodes.break.create() : node)),
    ).content,
  );

/** The words as they are, though they look like Markdown. */
export const pastedAsItIs = (text: string): Slice => {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .replace(/\n+$/, "")
    .split(/\n{2,}/);
  const blocks = lines.map((words) =>
    nodes.paragraph.create(
      null,
      words
        .split("\n")
        .flatMap((line, i) => [...(i ? [nodes.break.create()] : []), ...(line ? [schema.text(line)] : [])]),
    ),
  );
  return new Slice(nodes.doc.create(null, blocks).content, 1, 1);
};
