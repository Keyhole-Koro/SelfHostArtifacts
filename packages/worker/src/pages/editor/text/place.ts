/** Where one is in a text, for whoever goes from one way to write in it to the other: in the document, and in Markdown. */
import type { Node } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import { Transform } from "prosemirror-transform";
import type { AsWritten } from "./as-written.ts";
import { read } from "./read.ts";
import { schema } from "./schema.ts";
import { write } from "./write.ts";

/** It stands in no text. Where it comes out on the other side is the place. */
const SIGN = "\ue000";

export function placeInMarkdown(doc: Node, at: number, asWritten: AsWritten): number {
  const $at = doc.resolve(at);
  const sign = schema.text(SIGN, $at.marks());
  const node = $at.parent.inlineContent ? sign : schema.nodes.paragraph.create(null, sign);
  const [text, signed] = [doc, new Transform(doc).insert(at, node).doc].map((one) => write(one, asWritten));
  let place = 0;
  while (place < text!.length && text![place] === signed![place]) place++;
  return place;
}

export function placeInText(md: string, place: number): number {
  const before = md.slice(0, place);
  let found: number | undefined;
  read(before + SIGN + md.slice(place)).descendants((node, at) => {
    const i = node.text?.indexOf(SIGN) ?? -1;
    if (i >= 0) found = at + i;
  });
  // In an address, say, it is no part of the words: then it is where the text before it ends.
  return found ?? TextSelection.atEnd(read(before)).head;
}

/**
 * Where the first words go in a text that was just begun, as from a template: into the first line that has none, or
 * behind the first one that ends with a colon. Where nothing waits for words, behind the first line below the title.
 */
export function placeToBegin(doc: Node): number {
  let waiting: number | undefined;
  let below: number | undefined;
  doc.descendants((node, at) => {
    if (waiting !== undefined || !node.isTextblock) return waiting === undefined;
    const isTitle = at === 0 && node.type === schema.nodes.heading;
    if (isTitle || node.type.spec.code) return false;
    const end = at + node.nodeSize - 1;
    below ??= end;
    if (!node.content.size || /[:：]$/.test(node.textContent.trimEnd())) waiting = end;
    return false;
  });
  return waiting ?? below ?? TextSelection.atStart(doc).head;
}
