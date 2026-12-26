/** Where one is in a text, for whoever goes from one way to write in it to the other: in the document, and in Markdown. */
import type { Node } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import { Transform } from "prosemirror-transform";
import { type Pressed, partShown, pressedIn, SPACES, writtenIn } from "../../../render/preview/pressed.ts";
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

/**
 * The words around a place in the text, as the page shows them (render/preview/pressed.ts): by them the page finds where
 * somebody wrote. In a line without words, those that come next.
 */
export function wordsAt(doc: Node, at: number): (Pressed & { behind?: true }) | undefined {
  const before: string[] = [];
  let found: (Pressed & { behind?: true }) | undefined;
  doc.descendants((node, start) => {
    if (found || !node.isText) return !found;
    const [text, letter] = [node.text!, at - start];
    const pressed = letter <= text.length && text.trim() ? pressedIn(text, Math.max(0, letter), before) : undefined;
    // A letter has a place before it. Whoever writes at the end of the words stands behind the last one.
    if (pressed) found = { ...pressed, ...(letter >= text.trimEnd().length && { behind: true as const }) };
    else before.push(text);
    return false;
  });
  return found;
}

/**
 * The other way round: where the text has the words that the page shows at a place. Where it has only a part of them, as
 * something is written here that is not saved yet, the longest part.
 */
export function placeOf(doc: Node, pressed: Pressed & { behind?: true }): number | undefined {
  const texts: { text: string; shown: string; start: number }[] = [];
  doc.descendants((node, start) => {
    if (node.isText) texts.push({ text: node.text!, shown: node.text!.replace(SPACES, " "), start });
  });
  const isWhole = texts.some(({ shown }) => shown.includes(pressed.words));
  const all = () => texts.map(({ shown }) => shown).join("\0");
  const { words, at, before, behind } = isWhole ? pressed : (partShown(pressed, all()) ?? pressed);
  let last: number | undefined;
  let left = before;
  for (const { text, shown, start } of texts) {
    for (let i = shown.indexOf(words); i >= 0; i = shown.indexOf(words, i + 1)) {
      last = start + writtenIn(text, i + at) + (behind ? 1 : 0);
      if (!left--) return last;
    }
  }
  return last;
}
