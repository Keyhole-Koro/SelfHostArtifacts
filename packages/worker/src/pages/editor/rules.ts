/** After each change, a text is again one that Markdown can say, so that nobody sees more than what is kept. */
import type { Node } from "prosemirror-model";
import { Plugin, type Transaction } from "prosemirror-state";
import { schema } from "./schema.ts";

const { nodes } = schema;

export const asMarkdownHasIt = new Plugin({
  appendTransaction(changes, before, { doc, tr }) {
    if (!changes.some(({ docChanged }) => docChanged) || doc.eq(before.doc)) return null;
    doc.descendants((node, at) => {
      if (node.type === nodes.table) headed(node, at, tr);
      // Only what begins with words can be a task.
      if (node.type === nodes.item && node.attrs["done"] !== null && node.firstChild?.type !== nodes.paragraph)
        tr.setNodeAttribute(at, "done", null);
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
