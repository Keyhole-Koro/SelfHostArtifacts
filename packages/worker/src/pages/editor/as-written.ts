import type { Node } from "prosemirror-model";

/** A part of a text, and how it was written: without the line breaks after it, and without the sign before an item. */
export interface Part {
  node: Node;
  text: string;
}

/** How the parts of a text were written, for as long as somebody writes in it. A part is known by what is in it. */
export class AsWritten {
  readonly #parts = new Map<string, Part[]>();

  keep(node: Node, text: string): Node {
    const alike = this.#parts.get(nameOf(node));
    if (alike) alike.push({ node, text });
    else this.#parts.set(nameOf(node), [{ node, text }]);
    return node;
  }

  /** Nothing when the part has changed. What was changed and taken back is the same part again. */
  of(node: Node): Part | undefined {
    const alike = this.#parts.get(nameOf(node));
    return alike?.findLast((part) => part.node === node) ?? alike?.findLast((part) => isSame(part.node, node));
  }
}

const nameOf = (node: Node) => `${node.type.name} ${node.textContent}`;

function isSame(a: Node, b: Node): boolean {
  // How the words of a column stand is not written in its rows.
  if (a.type.spec["tableRole"] === "row")
    return a.childCount === b.childCount && a.children.every((cell, i) => cell.content.eq(b.child(i).content));
  return inIt(a) === inIt(b) && a.content.eq(b.content);
}
/** What stands before a part is not a part of it. */
const inIt = ({ attrs }: Node) => JSON.stringify({ ...attrs, gap: "", marker: "" });
