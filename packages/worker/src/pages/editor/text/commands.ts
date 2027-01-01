/** What one does to a text in the editor, with a button or a key, and whether it is so where one is writing. */
import { lift, toggleMark, wrapIn } from "prosemirror-commands";
import { redo, undo } from "prosemirror-history";
import {
  type Attrs,
  Fragment,
  type Mark,
  type MarkType,
  type Node,
  type NodeType,
  type ResolvedPos,
  Slice,
} from "prosemirror-model";
import { liftListItem, wrapRangeInList } from "prosemirror-schema-list";
import {
  AllSelection,
  type Command,
  type EditorState,
  NodeSelection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
  isInTable,
  selectedRect,
} from "prosemirror-tables";
import { commonLines } from "../../../core/merge.ts";
import type { AsWritten } from "./as-written.ts";
import { read } from "./read.ts";
import { schema } from "./schema.ts";

const { nodes, marks } = schema;

/** A command that changes the text like this. It gives nothing back where that cannot be done. */
export const making =
  (change: (tr: Transaction, state: EditorState) => Transaction | undefined): Command =>
  (state, take) => {
    const tr = change(state.tr, state);
    if (tr) take?.(tr.scrollIntoView());
    return !!tr;
  };

/** The innermost of these around a place in the text. */
export function around($at: ResolvedPos, types: readonly NodeType[]): { node: Node; at: number } | undefined {
  for (let depth = $at.depth; depth > 0; depth--) {
    const node = $at.node(depth);
    if (types.includes(node.type)) return { node, at: $at.before(depth) };
  }
  return undefined;
}

/**
 * Takes over a text that was changed in another way, as Markdown or by somebody else. Only what differs is replaced, so
 * one stays where one was, and can go back to what stood there before.
 */
export function takeOver(tr: Transaction, md: string, asWritten: AsWritten): Transaction {
  const was = tr.doc;
  const is = read(md, asWritten);
  // What has been changed here since it was read is like nothing in the other text.
  const written = ({ children }: Node, side: string) =>
    children.map((block, i) => `${block.attrs["gap"]}${asWritten.of(block)?.text ?? `${side}${i}`}`);
  const placeOf = (i: number) => was.children.slice(0, i).reduce((size, { nodeSize }) => size + nodeSize, 0);
  let [endWas, endIs] = [was.childCount, is.childCount];
  // From the end on, so that the places before it still count.
  for (const [i, j] of [...commonLines(written(was, "\0"), written(is, "\x01"))].reverse().concat([[-1, -1]])) {
    if (i + 1 < endWas || j + 1 < endIs)
      tr.replaceWith(placeOf(i + 1), placeOf(endWas), is.children.slice(j + 1, endIs));
    [endWas, endIs] = [i, j];
  }
  for (const side of ["start", "end"]) if (was.attrs[side] !== is.attrs[side]) tr.setDocAttribute(side, is.attrs[side]);
  return tr;
}

// --- What a paragraph is ---

export type Style = "text" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "quote" | "pre" | "source";

export function styleOf({ selection: { $from } }: EditorState): Style {
  const { type, attrs } = $from.parent;
  if (type === nodes.heading) return `h${attrs["level"]}` as Style;
  if (type === nodes.pre) return "pre";
  if (type === nodes.source) return "source";
  return around($from, [nodes.quote]) ? "quote" : "text";
}

/** Makes blocks of another kind of what is selected. */
export const toBlocks = (type: NodeType, attrs: Attrs = {}): Command =>
  making((tr) => {
    for (const { $from, $to } of tr.selection.ranges)
      tr.setBlockType($from.pos, $to.pos, type, (block) => ({ ...attrs, gap: block.attrs["gap"] }));
    return tr.docChanged ? tr : undefined;
  });

const toText: Command = (state, take) => (styleOf(state) === "quote" ? lift : toBlocks(nodes.paragraph))(state, take);

/** What is selected becomes one block of code, with a line for each paragraph. */
const toCode = making((tr) => {
  const { $from, $to } = tr.selection;
  const range = $from.blockRange($to);
  if (!range || $from.parent.type.spec.code) return undefined;
  const words = tr.doc.textBetween(range.start, range.end, "\n", (node) => node.type.spec.leafText?.(node) ?? "");
  const code = nodes.pre.create(null, words ? schema.text(words) : null);
  if (!range.parent.canReplaceWith(range.startIndex, range.endIndex, nodes.pre)) return undefined;
  tr.replaceRangeWith(range.start, range.end, code);
  return tr.setSelection(TextSelection.create(tr.doc, range.start + 1 + words.length));
});

// --- Lists ---

export type ListKind = "bullets" | "numbers" | "tasks";
export const LISTS: readonly NodeType[] = [nodes.bullets, nodes.numbers];

/** The kind of the list in which one is writing. */
export function listAt({ selection: { $from } }: EditorState): ListKind | undefined {
  const list = around($from, LISTS);
  if (!list) return undefined;
  if (list.node.type === nodes.numbers) return "numbers";
  return typeof around($from, [nodes.item])?.node.attrs["done"] === "boolean" ? "tasks" : "bullets";
}

/** Makes a list of what is selected, or another one of the list that it is in. */
export function asList(tr: Transaction, kind: ListKind): Transaction | undefined {
  const type = kind === "numbers" ? nodes.numbers : nodes.bullets;
  const list = around(tr.selection.$from, LISTS);
  if (list) {
    if (list.node.type !== type) tr.setNodeMarkup(list.at, type, { gap: list.node.attrs["gap"] });
  } else {
    const range = tr.selection.$from.blockRange(tr.selection.$to);
    if (!range || !wrapRangeInList(tr, range, type)) return undefined;
  }
  // The items that are selected get a box, or all of them if one only writes in the list. Or they lose theirs.
  const { from, to, empty } = tr.selection;
  const { node, at } = around(tr.selection.$from, LISTS)!;
  node.forEach((item, inList) => {
    const start = at + 1 + inList;
    if (!empty && (start + item.nodeSize < from || start > to)) return;
    tr.setNodeAttribute(start, "done", kind === "tasks" ? (item.attrs["done"] ?? false) : null);
  });
  // It goes on with the lists of the same kind right before and after it.
  for (const side of [at + node.nodeSize, at]) {
    const { nodeBefore, nodeAfter } = tr.doc.resolve(side);
    if (nodeBefore && nodeAfter && kindOf(nodeBefore) === kind && kindOf(nodeAfter) === kind) tr.join(side);
  }
  return tr;
}

function kindOf({ type, lastChild }: Node): ListKind | undefined {
  if (type === nodes.numbers) return "numbers";
  if (type !== nodes.bullets) return undefined;
  return lastChild?.attrs["done"] === null ? "bullets" : "tasks";
}

/** The same kind once more takes the items out of the list. */
const toList =
  (kind: ListKind): Command =>
  (state, take) =>
    (listAt(state) === kind ? liftListItem(nodes.item) : making((tr) => asList(tr, kind)))(state, take);

// --- Links ---

/** The link in which one is writing, or that begins where the selection does, as far as it goes. */
export function linkAt({ selection: { $from } }: EditorState): { mark: Mark; from: number; to: number } | undefined {
  const { parent, parentOffset } = $from;
  const { node, index, offset } = parent.childAfter(parentOffset);
  const before = parentOffset === offset ? parent.childBefore(parentOffset) : undefined;
  for (const child of [{ node, index }, before]) {
    const mark = child?.node && marks.link.isInSet(child.node.marks);
    if (!mark) continue;
    const isIn = (i: number) => !!parent.maybeChild(i) && mark.isInSet(parent.child(i).marks);
    let [first, last] = [child.index, child.index];
    while (isIn(first - 1)) first--;
    while (isIn(last + 1)) last++;
    let from = $from.start();
    for (let i = 0; i < first; i++) from += parent.child(i).nodeSize;
    let to = from;
    for (let i = first; i <= last; i++) to += parent.child(i).nodeSize;
    return { mark, from, to };
  }
  return undefined;
}

/** Makes a link of what is selected, or of `called` where nothing is. The link in which one is writing leads there then. */
export const setLink = (href: string, called: string): Command =>
  making((tr, state) => {
    const { selection } = state;
    if (selection.$from.parent.type.spec.code) return undefined;
    const link = marks.link.create({ href });
    const now = linkAt(state);
    if (selection.empty && now) {
      const { from, to, mark } = now;
      // An address that stands in the text as it is becomes the words of the link.
      return tr.removeMark(from, to, mark).addMark(from, to, link);
    }
    if (!selection.empty)
      return tr.removeMark(selection.from, selection.to, marks.link).addMark(selection.from, selection.to, link);
    const words = schema.text(called, link.addToSet(selection.$from.marks()));
    return tr.replaceSelectionWith(words, false).removeStoredMark(marks.link);
  });

const unlink = making((tr, state) => {
  const link = linkAt(state);
  if (!link) return undefined;
  const { from, to, mark } = link;
  tr.removeMark(from, to, marks.link);
  // An address is a link by itself, unless its signs are written in another way.
  if (mark.attrs["auto"] !== null)
    for (const { 0: sign, index } of tr.doc.textBetween(from, to).matchAll(/:(?=\/\/)|(?<=www)\.|@/gi))
      tr.addMark(from + index, from + index + 1, marks.as.create({ text: `\\${sign}`, for: sign }));
  return tr;
});

// --- What is put in ---

/** Puts a block after the one in which one is writing, or in its place while that is empty, and goes on after it. */
export function putBlock(tr: Transaction, ...blocks: Node[]): Transaction {
  const { $to } = tr.selection;
  // Nothing but words fits into a table: it comes after that.
  const table = around($to, [nodes.table]);
  const isNew = !table && $to.parent.type === nodes.paragraph && !$to.parent.content.size;
  const after = table ? table.at + table.node.nodeSize : $to.depth ? $to.after() : $to.pos;
  const start = isNew ? $to.before() : after;
  tr.replaceWith(start, after, blocks);
  if (blocks[0]?.type === nodes.table) return tr.setSelection(TextSelection.near(tr.doc.resolve(start + 1)));
  const end = start + blocks.reduce((size, { nodeSize }) => size + nodeSize, 0);
  if (!tr.doc.resolve(end).nodeAfter?.isTextblock) tr.insert(end, nodes.paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, end + 1));
}

const macro = (text: string) => nodes.macro.create({ text });
export const putMacro = (text: string): Command => making((tr) => putBlock(tr, macro(text)));

/** A table with a line for the names of its columns. */
export function newTable(names: readonly string[] = ["", "", ""], rows = 2): Node {
  const cells = (type: NodeType, words: readonly string[]) =>
    nodes.table_row.create(
      null,
      words.map((one) => type.create(null, one ? schema.text(one) : null)),
    );
  const empty = names.map(() => "");
  return nodes.table.create(null, [
    cells(nodes.table_header, names),
    ...Array.from({ length: rows }, () => cells(nodes.table_cell, empty)),
  ]);
}

const putField = making((tr) =>
  tr.selection.$from.parent.type.spec.code ? undefined : tr.replaceSelectionWith(nodes.field.create()),
);

/**
 * Puts in pictures, each in a paragraph of its own, and goes on after them. In a table they stand where one is writing.
 */
export const putPictures = (pictures: readonly { src: string; alt: string }[]): Command =>
  making((tr) => {
    const all = pictures.map((picture) => nodes.picture.create(picture));
    if (around(tr.selection.$from, [nodes.table])) return tr.replaceSelection(new Slice(Fragment.from(all), 0, 0));
    return putBlock(tr, ...all.map((picture) => nodes.paragraph.create(null, picture)));
  });

export const pictureAt = ({ selection }: EditorState): Node | undefined =>
  selection instanceof NodeSelection && selection.node.type === nodes.picture ? selection.node : undefined;

/** Gives other words to the picture that is selected, which are said in its place. */
export const setPictureWords = (alt: string): Command =>
  making((tr, state) => {
    if (!pictureAt(state)) return undefined;
    const { from } = tr.selection;
    return tr.setNodeAttribute(from, "alt", alt).setSelection(NodeSelection.create(tr.doc, from));
  });

// --- Tables ---

export type Align = "left" | "center" | "right";

/** How the words stand in the column in which one is writing. */
export const alignAt = (state: EditorState): Align | undefined =>
  isInTable(state) ? (around(state.selection.$from, CELLS)?.node.attrs["align"] ?? "left") : undefined;
const CELLS = [nodes.table_cell, nodes.table_header];

const setAlign = (align: Align): Command =>
  making((tr, state) => {
    if (!isInTable(state)) return undefined;
    const { map, tableStart, left, right } = selectedRect(state);
    // The other cells of the column follow the first one (rules.ts).
    for (let column = left; column < right; column++)
      tr.setNodeAttribute(tableStart + map.map[column]!, "align", align === "left" ? null : align);
    return tr;
  });

// --- All of them ---

export interface Deed {
  does: Command;
  /** Whether it is so already where one is writing. */
  isOn?(state: EditorState): boolean;
}

const mark = (type: MarkType): Deed => ({
  does: toggleMark(type, null, { removeWhenPresent: false }),
  isOn({ selection: { $from, from, to, empty }, storedMarks, doc }) {
    if (empty) return !!type.isInSet(storedMarks ?? $from.marks());
    const words: Node[] = [];
    doc.nodesBetween(from, to, (node) => void (node.text?.trim() && words.push(node)));
    return words.length > 0 && words.every(({ marks }) => type.isInSet(marks));
  },
});
const list = (kind: ListKind): Deed => ({ does: toList(kind), isOn: (state) => listAt(state) === kind });
const style = (name: Style, does: Command): Deed => ({ does, isOn: (state) => styleOf(state) === name });
const heading = (level: 1 | 2 | 3): Deed => style(`h${level}`, toBlocks(nodes.heading, { level }));
const align = (to: Align): Deed => ({ does: setAlign(to), isOn: (state) => alignAt(state) === to });

/**
 * What is done with all selected is done with all words: the ends of the document itself are in no block, and in no
 * list either.
 */
function onWords(state: EditorState): EditorState {
  const { doc, selection, tr } = state;
  if (!(selection instanceof AllSelection)) return state;
  return state.apply(tr.setSelection(TextSelection.between(doc.resolve(0), doc.resolve(doc.content.size))));
}

const ALL = {
  undo: { does: undo },
  redo: { does: redo },
  strong: mark(marks.strong),
  em: mark(marks.em),
  strike: mark(marks.strike),
  code: mark(marks.code),
  text: style("text", toText),
  h1: heading(1),
  h2: heading(2),
  h3: heading(3),
  quote: style("quote", (state, take) => (styleOf(state) === "quote" ? lift : wrapIn(nodes.quote))(state, take)),
  pre: style("pre", toCode),
  bullets: list("bullets"),
  numbers: list("numbers"),
  tasks: list("tasks"),
  unlink: { does: unlink },
  table: { does: making((tr) => putBlock(tr, newTable())) },
  rule: { does: making((tr) => putBlock(tr, nodes.rule.create())) },
  field: { does: putField },
  toc: { does: putMacro("{{toc}}") },
  children: { does: putMacro("{{children}}") },
  recent: { does: putMacro("{{recent}}") },
  "row-before": { does: addRowBefore },
  "row-after": { does: addRowAfter },
  "row-gone": { does: deleteRow },
  "column-before": { does: addColumnBefore },
  "column-after": { does: addColumnAfter },
  "column-gone": { does: deleteColumn },
  "table-gone": { does: deleteTable },
  left: align("left"),
  center: align("center"),
  right: align("right"),
} satisfies Record<string, Deed>;

export type DeedName = keyof typeof ALL;

/** By the name that a button has for it (data-does). */
export const DEEDS = Object.fromEntries(
  Object.entries<Deed>(ALL).map(([name, { does, isOn }]) => [
    name,
    {
      does: (state, take, view) => does(onWords(state), take, view),
      ...(isOn && { isOn: (state) => isOn(onWords(state)) }),
    } satisfies Deed,
  ]),
) as Record<DeedName, Deed>;
