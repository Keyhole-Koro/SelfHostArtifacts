/**
 * What one looks for in a file, and what comes in its place: two lines above the code. The browser itself finds only what is
 * in sight there. The server has drawn them (pages/screens/edit-code.ts).
 */
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  SearchQuery,
  search,
  setSearchQuery,
} from "@codemirror/search";
import { EditorSelection, type EditorState, type Extension } from "@codemirror/state";
import { type Command, EditorView, keymap, type Panel, runScopeHandlers, type ViewUpdate } from "@codemirror/view";
import { find, isConverting } from "../../../ui/dom.browser.ts";

/** So long after the last change it is counted what there is. */
const PAUSE = 120;
/** Nobody goes through more than this. */
const MANY = 999;

export const openFind: Command = openSearchPanel;

export const finding = (lines: HTMLTemplateElement): Extension => [
  search({ top: true, literal: true, createPanel: (view) => new Finding(view, lines) }),
  keymap.of([
    { key: "Mod-f", run: openSearchPanel, scope: "editor search-panel" },
    { key: "F3", run: findNext, shift: findPrevious, scope: "editor search-panel", preventDefault: true },
    { key: "Mod-g", run: findNext, shift: findPrevious, scope: "editor search-panel", preventDefault: true },
    { key: "Escape", run: closeSearchPanel, scope: "editor search-panel" },
  ]),
];

const DOES: Record<string, Command> = {
  next: findNext,
  previous: findPrevious,
  replace: replaceNext,
  all: replaceAll,
  close: closeSearchPanel,
};

class Finding implements Panel {
  readonly dom: HTMLElement;
  readonly top = true;
  readonly #view: EditorView;
  readonly #words: HTMLInputElement;
  readonly #instead: HTMLInputElement;
  readonly #count: HTMLOutputElement;
  #counting: ReturnType<typeof setTimeout> | undefined;

  constructor(view: EditorView, lines: HTMLTemplateElement) {
    this.#view = view;
    this.dom = lines.content.firstElementChild!.cloneNode(true) as HTMLElement;
    const [words, instead] = ["[main-field]", "[data-instead]"].map((one) => find<HTMLInputElement>(one, this.dom));
    [this.#words, this.#instead] = [words!, instead!];
    this.#count = find("output", this.dom);
    this.#take(getSearchQuery(view.state));
    this.dom.addEventListener("input", () => this.#look());
    this.dom.addEventListener("click", (event) => {
      const button = (event.target as Element).closest("button");
      if (button) DOES[button.dataset["find"]!]!(view);
    });
    this.dom.addEventListener("keydown", (event) => this.#pressed(event));
  }

  mount(): void {
    this.#words.select();
    this.#tell();
  }
  destroy(): void {
    clearTimeout(this.#counting);
  }

  update({ transactions, docChanged, selectionSet }: ViewUpdate): void {
    let isOther = docChanged || selectionSet;
    for (const effect of transactions.flatMap(({ effects }) => effects)) {
      if (!effect.is(setSearchQuery)) continue;
      this.#take(effect.value);
      isOther = true;
    }
    if (!isOther) return;
    clearTimeout(this.#counting);
    this.#counting = setTimeout(() => this.#tell(), PAUSE);
  }

  /** Shows what is looked for, if somebody else has said it: the editor takes what is selected in the text. */
  #take({ search, replace }: SearchQuery): void {
    if (this.#words.value !== search) this.#words.value = search;
    if (this.#instead.value !== replace) this.#instead.value = replace;
  }

  /** Looks for what is written there now. The first one comes into sight at once. */
  #look(): void {
    // As it is written: "\n" is a backslash and an n.
    const query = new SearchQuery({ search: this.#words.value, replace: this.#instead.value, literal: true });
    const isOther = query.search !== getSearchQuery(this.#view.state).search;
    this.#view.dispatch({ effects: setSearchQuery.of(query) });
    if (!isOther || !query.valid) return;
    const { state } = this.#view;
    // From where the one begins that is selected, so that a longer word finds the same place.
    const place = firstOf(query, state, state.selection.main.from) ?? firstOf(query, state, 0);
    if (!place) return;
    const selection = EditorSelection.single(place.from, place.to);
    // The library's own way to it (findNext) selects what stands in the field: the next letter would replace that.
    this.#view.dispatch({ selection, effects: EditorView.scrollIntoView(selection.main, { y: "center" }) });
  }

  #pressed(event: KeyboardEvent): void {
    if (isConverting(event)) return;
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      const does = event.target === this.#instead ? replaceNext : event.shiftKey ? findPrevious : findNext;
      does(this.#view);
    } else if (!runScopeHandlers(this.#view, event, "search-panel")) return;
    event.preventDefault();
    event.stopPropagation();
  }

  #tell(): void {
    const { state } = this.#view;
    const query = getSearchQuery(state);
    const { at, all } = query.valid ? placesOf(query, state) : { at: 0, all: 0 };
    this.#count.value = this.#words.value ? `${at || (all && "–")}/${all > MANY ? `${MANY}+` : all}` : "";
    for (const button of this.dom.querySelectorAll("button"))
      button.disabled = !all && button.dataset["find"] !== "close";
  }
}

function firstOf(query: SearchQuery, state: EditorState, from: number): { from: number; to: number } | undefined {
  const { value, done } = query.getCursor(state, from).next();
  return done ? undefined : value;
}

/** How many there are, and which one of them is selected. */
function placesOf(query: SearchQuery, state: EditorState): { at: number; all: number } {
  const { from, to } = state.selection.main;
  const places = query.getCursor(state);
  let [at, all] = [0, 0];
  for (let next = places.next(); !next.done && all <= MANY; next = places.next()) {
    all++;
    if (next.value.from === from && next.value.to === to) at = all;
  }
  return { at, all };
}
