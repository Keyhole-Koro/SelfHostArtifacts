/** After each change, a text is again one that Markdown can say, so that nobody sees anything else than what is kept. */
import type { Node } from "prosemirror-model";
import { Plugin, type Transaction } from "prosemirror-state";
import { addressesAmong } from "./links.ts";
import { schema } from "./schema.ts";

const { nodes, marks } = schema;

export const asMarkdownHasIt = new Plugin({
  appendTransaction(changes, before, { doc, tr }) {
    if (!changes.some(({ docChanged }) => docChanged) || doc.eq(before.doc)) return null;
    doc.descendants((node, at) => {
      if (node.type === nodes.table) headed(node, at, tr);
      // Only what begins with words can be a task.
      if (node.type === nodes.item && node.attrs["done"] !== null && node.firstChild?.type !== nodes.paragraph)
        tr.setNodeAttribute(at, "done", null);
      if (node.isTextblock && !node.type.spec.code) linked(node, at + 1, tr);
      return !node.isTextblock;
    });
    return tr.docChanged ? tr : null;
  },
});

/** The first row of a table names the columns, and the words of a column stand all alike. */
function headed(table: Node, start: number, tr: Transaction): void {
  const names = table.child(0);
  table.forEach((row, inTable, i) => {
    row.forEach((cell, inRow, column) => {
      const type = i ? nodes.table_cell : nodes.table_header;
      const align = names.maybeChild(column)?.attrs["align"] ?? null;
      if (cell.type !== type || cell.attrs["align"] !== align)
        tr.setNodeMarkup(start + 1 + inTable + 1 + inRow, type, { ...cell.attrs, align });
    });
  });
}

/** An address among the words is a link by itself, as far as it goes. */
function linked(line: Node, start: number, tr: Transaction): void {
  // Other links, code and letters that are written with a backslash are no part of an address.
  const isPlain = ({ isText, marks: on }: Node) =>
    isText &&
    on.every(
      ({ type, attrs }) => type !== marks.code && type !== marks.as && attrs["auto"] !== null && attrs["auto"] !== "<",
    );
  const words = line.children.map((node) => (isPlain(node) ? node.text! : " ".repeat(node.nodeSize))).join("");
  const wanted = addressesAmong(words);
  const now: typeof wanted = [];
  line.forEach((node, from) => {
    const link = isPlain(node) && marks.link.isInSet(node.marks);
    if (!link) return;
    const { href } = link.attrs as { href: string };
    const before = now.at(-1);
    if (before?.to === from && before.href === href) before.to += node.nodeSize;
    else now.push({ from, to: from + node.nodeSize, href });
  });
  if (JSON.stringify(now) === JSON.stringify(wanted)) return;
  for (const { from, to } of now) tr.removeMark(start + from, start + to, marks.link);
  for (const { from, to, href } of wanted) tr.addMark(start + from, start + to, marks.link.create({ href, auto: "" }));
}
