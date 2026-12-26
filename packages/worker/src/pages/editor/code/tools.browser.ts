/** The tools above the files of a page: which file one sees, the way back, finding, and whether the page is beside it. */
import { redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import type { EditorState } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { all, find } from "../../../ui/dom.browser.ts";
import type { Lang } from "../../../ui/lang.ts";
import { ToolLine } from "../tool-line.browser.ts";
import { EDIT_WORDS } from "../words.ts";
import { openFind } from "./find.browser.ts";
import type { View } from "./halves.browser.ts";

const t = EDIT_WORDS[document.documentElement.lang as Lang];

const DEEDS: Record<string, { does: Command; canBe?: (state: EditorState) => boolean }> = {
  undo: { does: undo, canBe: (state) => undoDepth(state) > 0 },
  redo: { does: redo, canBe: (state) => redoDepth(state) > 0 },
  find: { does: openFind },
};

interface Around {
  view: EditorView;
  /** Goes to another file, */
  open(path: string): void;
  isChanged(path: string): boolean;
  /** shows the code, the page or both, */
  turn(view: View): void;
  /** and the code, if it is not in sight. */
  showCode(): void;
}

export class Tools {
  readonly #element: HTMLElement;
  readonly #around: Around;
  readonly #line: ToolLine;
  #drawing = 0;

  constructor(element: HTMLElement, around: Around, over: AbortSignal) {
    this.#element = element;
    this.#around = around;
    const { view } = around;
    const press = (pressed: HTMLElement) => this.#press(pressed);
    const box = { focus: () => view.focus(), hasFocus: () => view.hasFocus, press, opened: () => {} };
    this.#line = new ToolLine(element, box, over);
    this.update();
  }

  focus(): void {
    this.#line.focus();
  }
  shut(): boolean {
    return this.#line.shut();
  }

  #press(pressed: HTMLElement): void {
    const { does, file, view } = pressed.dataset;
    if (view) this.#around.turn(view as View);
    if (file) this.#around.open(file);
    if (does === "find") this.#around.showCode();
    if (does) DEEDS[does]!.does(this.#around.view);
    // What is looked for is written in a field of its own, which has the focus then.
    if (does !== "find") this.#line.close();
  }

  /** Shows what is so now before the browser draws the next time. */
  update(): void {
    this.#drawing ||= requestAnimationFrame(() => {
      this.#drawing = 0;
      const { state } = this.#around.view;
      for (const button of all<HTMLButtonElement>("[data-does]", this.#element)) {
        const { canBe } = DEEDS[button.dataset["does"]!]!;
        button.ariaDisabled = !canBe || canBe(state) ? null : "true";
      }
      for (const row of this.#files) {
        const isChanged = this.#around.isChanged(row.dataset["file"]!);
        row.toggleAttribute("data-changed", isChanged);
        row.ariaDescription = isChanged ? t.changed : null;
      }
    });
  }

  get #files(): HTMLElement[] {
    return all("[data-file]", this.#element);
  }
  /** All files of the page, if there is more than one. */
  get paths(): string[] {
    return this.#files.map((row) => row.dataset["file"]!);
  }
  /** One sees this file now. */
  name(path: string): void {
    if (!this.#files.length) return;
    find("summary > span", this.#line.card("files")).textContent = path;
    for (const row of this.#files) row.ariaCurrent = row.dataset["file"] === path ? "true" : null;
  }
}
