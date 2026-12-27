/**
 * The files of a page in HTML while somebody writes in them. Each has a text with steps back of its own, and goes back to
 * a version of the page: others may have saved it since, and what is written is put together with that.
 */
import { invertedEffects, isolateHistory } from "@codemirror/commands";
import {
  type ChangeSpec,
  EditorState,
  type Extension,
  StateEffect,
  StateField,
  Text,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { commonLines } from "../../../core/merge.ts";
import { hasWideEnds, withWideEnds } from "../line-ends.ts";

/** What a file has in it that is not saved yet. */
export interface Written {
  text: string;
  /** The version that it goes back to. */
  base: number;
  /** Its lines end with two signs each. */
  isWide: boolean;
}

interface OpenFile {
  state: EditorState;
  isWide: boolean;
  /** As the page has it. Of what somebody has written before that is not known until the site has told it. */
  came?: { doc: Text; base: number };
}

const goesBackTo = StateEffect.define<number>();
/** The version belongs to the text: whoever undoes that both were put together goes back to the older one, too. */
const BASE = StateField.define<number>({
  create: () => 0,
  update: (base, { effects }) => effects.reduce((now, effect) => (effect.is(goesBackTo) ? effect.value : now), base),
});
const undoesBase = invertedEffects.of(({ startState, effects }) =>
  effects.some((effect) => effect.is(goesBackTo)) ? [goesBackTo.of(startState.field(BASE))] : [],
);

export class OpenFiles {
  /** The version of the page of which the site is asked for a file: the one that was opened, or one saved from here. */
  version: number;
  readonly #all = new Map<string, OpenFile>();
  readonly #extensions: (path: string, text: string) => Extension;

  constructor(version: number, extensions: (path: string, text: string) => Extension) {
    this.version = version;
    this.#extensions = extensions;
  }

  #begin(path: string, text: string, base: number): EditorState {
    const extensions = [BASE.init(() => base), undoesBase, this.#extensions(path, text)];
    return EditorState.create({ doc: text, extensions });
  }

  /** The site has told how the page has this file. */
  came(path: string, text: string, isWide = hasWideEnds(text)): void {
    const state = this.#begin(path, text, this.version);
    const came = { doc: state.doc, base: this.version };
    this.#all.set(path, { state, isWide, ...this.#all.get(path), came });
  }
  isKnown(path: string): boolean {
    return !!this.#all.get(path)?.came;
  }

  state(path: string): EditorState | undefined {
    return this.#all.get(path)?.state;
  }
  /** It has become this. */
  note(path: string, state: EditorState): void {
    this.#all.set(path, { ...this.#all.get(path)!, state });
  }

  /** Goes on with what was written before. */
  takeUp(path: string, { text, base, isWide }: Written): void {
    this.#all.set(path, { ...this.#all.get(path), state: this.#begin(path, text, base), isWide });
  }

  /** Goes back to what the page has. What this gives undoes that. A file of which that is not known is none of its own. */
  drop(): () => void {
    const before = this.#changed;
    for (const [path, { came, isWide }] of before) {
      if (came) this.#all.set(path, { state: this.#begin(path, came.doc.toString(), came.base), isWide, came });
      else this.#all.delete(path);
    }
    return () => {
      for (const [path, file] of before) this.#all.set(path, file);
    };
  }

  /** The page has this file with this text now, in this version. */
  saved(path: string, text: string, base: number): void {
    this.#all.set(path, { ...this.#all.get(path)!, came: { doc: Text.of(text.split(/\r\n?|\n/)), base } });
  }

  /**
   * Nobody else has saved between `from` and `version`. So all that was as in the one is as in the other, and goes back to
   * that from now on: these paths.
   */
  movedOn(from: number, version: number): string[] {
    if (this.version === from) this.version = version;
    const same = [...this.#all].filter(([path, { came }]) => came?.base === from && !this.isChanged(path));
    for (const [path, file] of same) this.#all.set(path, { ...file, came: { ...file.came!, base: version } });
    return same.map(([path]) => path);
  }

  isChanged(path: string): boolean {
    const file = this.#all.get(path);
    if (!file) return false;
    const { state, came } = file;
    return !came || state.field(BASE) !== came.base || !state.doc.eq(came.doc);
  }
  get #changed(): [string, OpenFile][] {
    return [...this.#all].filter(([path]) => this.isChanged(path));
  }
  /** All that is not saved, by path. */
  get written(): Record<string, Written> {
    const all = this.#changed.map(([path, { state, isWide }]): [string, Written] => [
      path,
      { text: state.doc.toString(), base: state.field(BASE), isWide },
    ]);
    return Object.fromEntries(all);
  }
  /** The oldest version that something of it goes back to. */
  get base(): number {
    const bases = this.#changed.map(([, { state }]) => state.field(BASE));
    return bases.length ? Math.min(...bases) : this.version;
  }
}

/** What the site takes for that (pages/editing.ts): the texts, and their versions where these are not `base`. */
export function toSave(written: Record<string, Written>, base: number) {
  const all = Object.entries(written);
  const others = all.filter(([, file]) => file.base !== base);
  return {
    files: Object.fromEntries(all.map(([path, { text, isWide }]) => [path, isWide ? withWideEnds(text) : text])),
    ...(others.length && { file_bases: Object.fromEntries(others.map(([path, file]) => [path, file.base])) }),
  };
}

/** A file goes back to another version, with the text that it has. That is no step: nobody takes it back. */
export const withBase = (base: number): TransactionSpec => ({
  effects: goesBackTo.of(base),
  annotations: Transaction.addToHistory.of(false),
});

/** Puts another text into a file that goes back to `base`, in one step. */
export const withText = ({ doc }: EditorState, text: string, base: number): TransactionSpec => ({
  changes: changesTo(doc, text.split(/\r\n?|\n/)),
  effects: goesBackTo.of(base),
  annotations: isolateHistory.of("full"),
});

/** What makes these lines of a text. Those that it has already stay, and so does whoever is in one of them. */
function changesTo(doc: Text, after: string[]): ChangeSpec[] {
  const before = doc.toJSON();
  const start = (line: number) => (line < before.length ? doc.line(line + 1).from : doc.length + 1);
  const changes: ChangeSpec[] = [];
  let [i, j] = [0, 0];
  for (const [a, b] of [...commonLines(before, after), [before.length, after.length] as const]) {
    if (a > i || b > j) {
      const [from, to] = [start(i), start(a)];
      const insert = after.slice(j, b).map((line) => `${line}\n`);
      if (a < before.length) changes.push({ from, to, insert: insert.join("") });
      // The last line has no end. So what ends the line before it is a part of the change instead.
      else if (i > 0) changes.push({ from: from - 1, to: to - 1, insert: `\n${insert.join("")}`.slice(0, -1) });
      else changes.push({ from, to: to - 1, insert: insert.join("").slice(0, -1) });
    }
    [i, j] = [a + 1, b + 1];
  }
  return changes;
}
