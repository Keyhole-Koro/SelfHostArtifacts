/** Somebody who writes in the editor, without a browser: what they press and paste goes through all that the editor hears. */
import type { Node, Slice } from "prosemirror-model";
import { type Command, EditorState, type Plugin, TextSelection, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { AsWritten } from "../../src/pages/editor/text/as-written.ts";
import { copied, pasted } from "../../src/pages/editor/text/clipboard.ts";
import { DEEDS, type DeedName } from "../../src/pages/editor/text/commands.ts";
import { read } from "../../src/pages/editor/text/read.ts";
import { TYPING } from "../../src/pages/editor/text/typing.ts";
import { write } from "../../src/pages/editor/text/write.ts";

type Key = Parameters<NonNullable<Plugin["props"]["handleKeyDown"]>>[1];

/** The keys of which types() presses one for such a sign. */
const KEYS: Record<string, { key: string; keyCode: number; shiftKey?: boolean }> = {
  "⏎": { key: "Enter", keyCode: 13 },
  "↵": { key: "Enter", keyCode: 13, shiftKey: true },
  "⇥": { key: "Tab", keyCode: 9 },
  "⇤": { key: "Tab", keyCode: 9, shiftKey: true },
  "⌫": { key: "Backspace", keyCode: 8 },
  "→": { key: "ArrowRight", keyCode: 39 },
};

export class Writing {
  readonly asWritten: AsWritten = new AsWritten();
  state: EditorState;

  constructor(md = "") {
    this.state = EditorState.create({ doc: read(md, this.asWritten), plugins: [...TYPING] });
  }

  get doc(): Node {
    return this.state.doc;
  }
  get md(): string {
    return write(this.doc, this.asWritten);
  }

  /** Goes behind these words. */
  goes(words: string): this {
    const [, to] = this.#placeOf(words);
    return this.selects([to, to]);
  }
  /** Goes before the first word of the block. */
  goesToStart(): this {
    const start = this.state.selection.$from.start();
    return this.selects([start, start]);
  }
  /** Selects these words, or a part of the text from one place to another. */
  selects(words: string | [from: number, to: number]): this {
    const [from, to] = typeof words === "string" ? this.#placeOf(words) : words;
    this.#take(this.state.tr.setSelection(TextSelection.between(this.doc.resolve(from), this.doc.resolve(to))));
    return this;
  }
  #placeOf(words: string): [number, number] {
    let found = -1;
    this.doc.descendants((node, at) => {
      const before = node.isTextblock ? node.textBetween(0, node.content.size, "", "\ufffc").indexOf(words) : -1;
      if (found < 0 && before >= 0) found = at + 1 + before;
    });
    if (found < 0) throw new Error(`There is no "${words}" in ${this.doc}`);
    return [found, found + words.length];
  }

  /** Types letter by letter: "⏎" is Enter, "↵" Enter with Shift, "⇥" Tab, "⇤" Tab with Shift, "⌫" Backspace, "→" the arrow. */
  types(keys: string): this {
    for (const key of keys) {
      const pressed = KEYS[key];
      if (pressed) this.presses(pressed);
      else this.#types(key);
    }
    return this;
  }
  #types(letter: string): void {
    const { from, to } = this.state.selection;
    const isTaken = this.state.plugins.some((plugin) =>
      plugin.props.handleTextInput?.call(plugin, this.#view, from, to, letter, () => this.state.tr),
    );
    if (!isTaken) this.puts(letter);
  }
  presses(event: { key: string; keyCode: number; shiftKey?: boolean; ctrlKey?: boolean }): this {
    const key = { ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...event } as unknown as Key;
    const isTaken = this.state.plugins.some((plugin) => plugin.props.handleKeyDown?.call(plugin, this.#view, key));
    // What the browser does by itself with this key, when nobody has taken it
    const { selection, tr } = this.state;
    if (!isTaken && key.key === "Backspace") this.#take(tr.delete(selection.from - 1, selection.to));
    return this;
  }

  /** Puts in these words as they are: nothing in them is a sign. */
  puts(words: string): this {
    this.#take(this.state.tr.insertText(words));
    return this;
  }
  does(...deeds: (DeedName | Command)[]): this {
    for (const deed of deeds) {
      const command = typeof deed === "string" ? DEEDS[deed].does : deed;
      if (!command(this.state, this.#take)) throw new Error(`${String(deed)} cannot be done here.`);
    }
    return this;
  }
  /** Copies what is selected, as plain text. */
  get copies(): string {
    return copied(this.state.selection.content(), this.asWritten);
  }
  pastes(what: string | Slice): this {
    const slice = typeof what === "string" ? pasted(what, this.state.selection.$from) : what;
    this.#take(this.state.tr.replaceSelection(slice));
    return this;
  }
  /** Nothing happens where it cannot be done. */
  tries(command: Command): this {
    command(this.state, this.#take);
    return this;
  }

  readonly #take = (change: Transaction): void => {
    this.state = this.state.apply(change);
  };
  /** As much of the editor's view as the plugins ask for. */
  get #view(): EditorView {
    const { state } = this;
    const endOfTextblock = () => state.selection.$from.parentOffset === 0;
    return { state, composing: false, dispatch: this.#take, endOfTextblock } as unknown as EditorView;
  }
}
