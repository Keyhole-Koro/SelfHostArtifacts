/**
 * What the editor makes of what is typed. Whoever knows Markdown writes on as they are used to: "# " at the beginning of a
 * line is a heading at once, and **these words** are bold. Backspace takes that back, and then the signs are just signs.
 */
import { baseKeymap, chainCommands, lift, newlineInCode } from "prosemirror-commands";
import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { history } from "prosemirror-history";
import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  undoInputRule,
  wrappingInputRule,
} from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import type { MarkType, Node } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem } from "prosemirror-schema-list";
import { type Command, type EditorState, Plugin, Selection, TextSelection, type Transaction } from "prosemirror-state";
import { addRowAfter, goToNextCell, isInTable, selectedRect, TableMap, tableEditing } from "prosemirror-tables";
import { valueIn } from "../../../render/doc/fields.ts";
import { macroAt } from "../../../render/macros.ts";
import { around, asList, DEEDS, making, newTable, putBlock, toBlocks } from "./commands.ts";
import { urlToOpen } from "./links.ts";
import { asMarkdownHasIt } from "./rules.ts";
import { schema } from "./schema.ts";

const { nodes, marks } = schema;

// --- Signs that turn into what they mean ---

/** Words between two signs. Not in the middle of a word, as in snake_case_names, and not with spaces at their ends. */
function between(sign: string, type: MarkType, attrs: { by: string } | null = { by: sign }): InputRule {
  const one = `\\${sign[0]}`;
  const signs = one.repeat(sign.length);
  return new InputRule(
    new RegExp(String.raw`(?<![\w${one}\\])${signs}(?!\s)([^${one}]*[^${one}\s])${signs}$`),
    ({ tr }, [, words = ""], start, end) => {
      // The last letter of the sign behind the words is not in the text yet.
      tr.delete(start + sign.length + words.length, end).delete(start, start + sign.length);
      return tr.addMark(start, start + words.length, type.create(attrs)).removeStoredMark(type);
    },
    { inCodeMark: false },
  );
}

const link = new InputRule(
  /(!?)\[([^[\]]+)\]\(([^\s()]+)\)$/,
  ({ tr }, [, isPicture, words = "", href = ""], start, end) => {
    if (isPicture) return tr.replaceWith(start, end, nodes.picture.create({ src: href, alt: words }));
    if (!urlToOpen(href)) return null;
    return tr.replaceWith(start, end, schema.text(words, [marks.link.create({ href })])).removeStoredMark(marks.link);
  },
  { inCodeMark: false },
);

const field = new InputRule(
  /\{\{[ \t]*field(?:[ \t]*:([^{}\n]*))?[ \t]*\}\}$/,
  ({ tr }, [text, written], start, end) =>
    tr.replaceWith(start, end, nodes.field.create({ text, value: valueIn(written) })),
  { inCodeMark: false },
);

/**
 * In a list, this item is a task. Elsewhere a list of tasks begins. With Japanese input on, the same keys write wide
 * brackets, or those of a quotation around a space.
 */
const box = new InputRule(/^(?:[[［]([ 　xXｘＸ])[\]］]|「[ 　]」)\s$/, ({ tr }, [, tick = " "], start, end) => {
  tr.delete(start, end);
  const { $from } = tr.selection;
  if ($from.node(-1).type !== nodes.item && !asList(tr, "tasks")) return null;
  const item = tr.selection.$from;
  return item.index(-1) ? null : tr.setNodeAttribute(item.before(-1), "done", !/\s/.test(tick));
});

/** A number as it is written narrow: "１" is 1. */
const narrow = (n = ""): number => Number(n.normalize("NFKC"));

/** Japanese write a list with a dot and no space, and what they compose may come with it as a whole: "・赤い船". */
const dot = new InputRule(/^・([^・]*)$/, ({ tr }, [, words], start, end, typed) => {
  if (words && typed) return null;
  return asList(tr.delete(start, Math.min(start + 1, end)), "bullets") ?? null;
});

const SIGNS: Plugin = inputRules({
  rules: [
    // With Japanese input on, a keyboard writes a sign and the space after it wider than others, "ー" for "-" and
    // "。" for ".": they begin what the narrow ones begin. The rules are asked when what was composed is confirmed,
    // never while it may still become something else.
    textblockTypeInputRule(/^([#＃]{1,6})\s$/, nodes.heading, ([, signs = ""]) => ({ level: signs.length })),
    wrappingInputRule(/^[>＞]\s$/, nodes.quote),
    new InputRule(/^[-+*ー－＋＊]\s$/, ({ tr }, _, start, end) => asList(tr.delete(start, end), "bullets") ?? null),
    dot,
    wrappingInputRule(
      /^([\d０-９]{1,9})[.)．。）]\s$/,
      nodes.numbers,
      ([, n]) => ({ start: narrow(n) }),
      ([, n], before) => before.childCount + before.attrs["start"] === narrow(n),
    ),
    box,
    between("**", marks.strong),
    between("__", marks.strong),
    between("*", marks.em),
    between("_", marks.em),
    between("~~", marks.strike),
    between("`", marks.code, null),
    link,
    field,
  ],
});

/** A line that is a sign as a whole becomes what it stands for when one goes on: ```js, ---, | Boat | Colour |, {{toc}}. */
const turnLine = making((tr) => {
  const { $cursor } = tr.selection as TextSelection;
  const line = $cursor?.parent;
  if (line?.type !== nodes.paragraph || $cursor!.pos < $cursor!.end()) return undefined;
  const [words, more] = line.children;
  if (!words?.isText || words.marks.length || more) return undefined;
  const text = line.textContent.trim();
  const [, fence, info] = /^(`{3,}|~{3,})\s*([^`]*)$/.exec(text) ?? [];
  let block: Node | undefined;
  if (/^(?:(?:- *){3,}|(?:\* *){3,}|(?:_ *){3,})$/.test(text)) block = nodes.rule.create({ text });
  else if (/^\|.+\|$/.test(text))
    block = newTable(
      text
        .slice(1, -1)
        .split("|")
        .map((name) => name.trim()),
      1,
    );
  else if (macroAt(text)) block = nodes.macro.create({ text });
  else if (!fence) return undefined;
  const start = $cursor!.start();
  tr.delete(start, $cursor!.pos);
  if (!block) return tr.setBlockType(start, start, nodes.pre, { info, fence });
  return block.type === nodes.table ? toCell(putBlock(tr, block), 1, 0) : putBlock(tr, block);
});

// --- Keys ---

/** Whether the cursor is before the first letter of a block, and nothing is selected. */
const isAtStart = ({ selection }: EditorState): boolean =>
  selection instanceof TextSelection && selection.empty && selection.$from.parentOffset === 0;

/** At its beginning, Backspace makes a paragraph of what is more than that, before it joins it to the one above. */
const toPlain: Command = (state, take) => {
  if (!isAtStart(state)) return false;
  const { $from } = state.selection;
  const { type, content } = $from.parent;
  if (type === nodes.heading || ([nodes.pre, nodes.source].includes(type) && !content.size))
    return toBlocks(nodes.paragraph)(state, take);
  if ($from.depth < 2 || $from.index(-1)) return false;
  const around = $from.node(-1).type;
  if (around === nodes.item) return liftListItem(nodes.item)(state, take);
  return around === nodes.quote && lift(state, take);
};

/** The next item of a list. After a task comes another one that is still to be done. */
const nextItem: Command = (state, take) => {
  const item = around(state.selection.$from, [nodes.item]);
  return splitListItem(nodes.item, { done: typeof item?.node.attrs["done"] === "boolean" ? false : null })(state, take);
};

/** Goes behind the words in a cell of the table in which one is writing. */
function toCell(tr: Transaction, row: number, column: number): Transaction {
  const { node, at } = around(tr.selection.$from, [nodes.table])!;
  const cell = at + 1 + TableMap.get(node).positionAt(row, column, node);
  return tr.setSelection(TextSelection.create(tr.doc, cell + tr.doc.nodeAt(cell)!.nodeSize - 1));
}

/** The cell below, or the next one, in a new row after the last. */
const nextCell =
  (isBelow: boolean): Command =>
  (state, take) => {
    if (!isInTable(state)) return false;
    const { bottom, left, map } = selectedRect(state);
    if (!isBelow && goToNextCell(1)(state, take)) return true;
    const go = (tr: Transaction) => take?.(toCell(tr, bottom, isBelow ? left : 0).scrollIntoView());
    if (bottom >= map.height) return addRowAfter(state, go);
    go(state.tr);
    return true;
  };

/** What a cell is drawn in. This file is read without a browser, too, where nothing is known of such. */
interface Box {
  getBoundingClientRect(): { left: number };
}

/**
 * Up and down lead to the row of a table above or below, as far to the right as one was, and out of the table at its
 * ends. A browser goes on in the cell that comes next in the text instead: the one beside it.
 */
const toRow =
  (by: 1 | -1): Command =>
  (state, take, view) => {
    const { selection, doc } = state;
    const { $head } = selection;
    if (!view || !selection.empty || !$head.parent.isTextblock || !view.endOfTextblock(by > 0 ? "down" : "up"))
      return false;
    const go = (to: Selection | null | undefined) => {
      if (to) take?.(state.tr.setSelection(to).scrollIntoView());
      return !!to;
    };
    const here = around($head, [nodes.table]);
    const beyond = Selection.findFrom(doc.resolve(by > 0 ? $head.after() : $head.before()), by, true);
    const table = here ?? (beyond ? around(beyond.$head, [nodes.table]) : undefined);
    if (!table) return false;
    const row = here ? selectedRect(state).top + by : by > 0 ? 0 : table.node.childCount - 1;
    // Where nothing comes after the table, or before it, a line to write in is offered there (gapCursor).
    if (row < 0 || row >= table.node.childCount)
      return go(Selection.findFrom(doc.resolve(by > 0 ? table.at + table.node.nodeSize : table.at), by));
    const x = view.coordsAtPos($head.pos).left;
    let cell = table.at + 1 + TableMap.get(table.node).positionAt(row, 0, table.node);
    for (let end = cell; end < cell + table.node.child(row).nodeSize - 2; end += doc.nodeAt(end)!.nodeSize)
      if ((view.nodeDOM(end) as unknown as Box).getBoundingClientRect().left <= x) cell = end;
    const [first, last] = [cell + 1, cell + doc.nodeAt(cell)!.nodeSize - 1];
    const line = view.coordsAtPos(by > 0 ? first : last);
    const found = view.posAtCoords({ left: x, top: (line.top + line.bottom) / 2 });
    return go(TextSelection.create(doc, found && found.pos >= first && found.pos <= last ? found.pos : last));
  };

const newLine = making((tr) => tr.replaceSelectionWith(nodes.break.create()));

/** Behind code at the end of a line, one goes on writing words. */
const outOfCode: Command = ({ selection, storedMarks, tr }, take) => {
  const { $from, empty } = selection;
  if (!empty || $from.pos < $from.end() || !marks.code.isInSet(storedMarks ?? $from.marks())) return false;
  take?.(tr.removeStoredMark(marks.code));
  return true;
};

/** Ticks the box of the task in which one is writing, or takes the tick away. */
const tick = making((tr) => {
  const item = around(tr.selection.$from, [nodes.item]);
  const done = item?.node.attrs["done"];
  return typeof done === "boolean" ? tr.setNodeAttribute(item!.at, "done", !done) : undefined;
});

const indent = making((tr) => (tr.selection.$from.parent.type.spec.code ? tr.insertText("  ") : undefined));

/**
 * The key is the editor's own, also while there is nothing to take back or to do again. Else the browser would do it its
 * own way, and for Shift with a small letter, as it comes with Caps Lock on, the key without Shift would be tried.
 */
const always =
  (does: Command): Command =>
  (state, take, view) => {
    does(state, take, view);
    return true;
  };

const KEYS: Record<string, Command> = {
  Backspace: chainCommands(undoInputRule, toPlain, baseKeymap["Backspace"]!),
  Enter: chainCommands(turnLine, nextCell(true), nextItem, baseKeymap["Enter"]!),
  "Shift-Enter": chainCommands(newlineInCode, newLine),
  "Mod-Enter": chainCommands(tick, baseKeymap["Mod-Enter"]!),
  // Where there is nothing to move, the key does nothing (tabStays).
  Tab: chainCommands(nextCell(false), sinkListItem(nodes.item), indent),
  "Shift-Tab": chainCommands(goToNextCell(-1), liftListItem(nodes.item)),
  ArrowRight: outOfCode,
  ArrowDown: toRow(1),
  ArrowUp: toRow(-1),
  "Mod-z": always(DEEDS.undo.does),
  "Mod-y": always(DEEDS.redo.does),
  "Shift-Mod-z": always(DEEDS.redo.does),
  "Mod-b": DEEDS.strong.does,
  "Mod-i": DEEDS.em.does,
  "Mod-e": DEEDS.code.does,
  "Mod-Shift-x": DEEDS.strike.does,
  "Mod-Alt-0": DEEDS.text.does,
  "Mod-Alt-1": DEEDS.h1.does,
  "Mod-Alt-2": DEEDS.h2.does,
  "Mod-Alt-3": DEEDS.h3.does,
  "Mod-Shift-7": DEEDS.numbers.does,
  "Mod-Shift-8": DEEDS.bullets.does,
  "Mod-Shift-9": DEEDS.tasks.does,
};

/**
 * Tab stays in the text where it has nothing to move: whoever presses it from habit goes on writing, and no letter goes
 * to whatever stands after the text. Escape, then Tab, leads out of it, forwards or backwards. `said` hears when the
 * key has stayed, and when that is over. It comes after all others that take the key.
 */
export function tabStays(said: (hasStayed: boolean) => void): Plugin {
  /** Escape was the key before. */
  let isLeaving = false;
  let hasStayed = false;
  const say = (now: boolean) => {
    if (now !== hasStayed) said(now);
    hasStayed = now;
  };
  return new Plugin({
    props: {
      handleKeyDown(_, { key, ctrlKey, metaKey, altKey }) {
        if (key === "Shift") return false;
        const leaves = isLeaving;
        isLeaving = key === "Escape";
        const stays = key === "Tab" && !leaves && !ctrlKey && !metaKey && !altKey;
        say(stays);
        return stays;
      },
      handleDOMEvents: { blur: () => say(false) },
    },
  });
}

/** All that a text in the editor hears and keeps right by itself. */
export const TYPING: readonly Plugin[] = [
  SIGNS,
  keymap(KEYS),
  keymap(baseKeymap),
  tableEditing(),
  gapCursor(),
  dropCursor({ class: "drop-here", color: false, width: 2 }),
  history(),
  asMarkdownHasIt,
];
