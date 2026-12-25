/**
 * The tools above a text (pages/screens/edit-text.ts): what each does, whether it can where one is writing, and the cards
 * that open under some. The first one says what one is in, and has what can be done with that.
 */
import { deleteSelection } from "prosemirror-commands";
import { type Command, type EditorState, NodeSelection } from "prosemirror-state";
import { isInTable } from "prosemirror-tables";
import { written } from "../../../render/doc/fields.ts";
import { all, find } from "../../../ui/dom.browser.ts";
import type { Lang } from "../../../ui/lang.ts";
import { ToolLine } from "../tool-line.browser.ts";
import { EDIT_WORDS } from "../words.ts";
import { type Cards, linkCard, thingsCard } from "./cards.browser.ts";
import { DEEDS, type Deed, type DeedName, making, pictureAt, putMacro, setPictureWords, styleOf } from "./commands.ts";
import { schema } from "./schema.ts";

const t = EDIT_WORDS[document.documentElement.lang as Lang];
const { nodes } = schema;

type Kind = keyof typeof t.kinds;

/** What one is in, or has selected. */
function kindAt(state: EditorState): Kind {
  const { selection } = state;
  if (selection instanceof NodeSelection) {
    const { type } = selection.node;
    return type === nodes.picture ? "picture" : type === nodes.field ? "field" : "thing";
  }
  return isInTable(state) ? "table" : styleOf(state);
}

const fieldAt = ({ selection }: EditorState): string | undefined =>
  selection instanceof NodeSelection && selection.node.type === nodes.field ? selection.node.attrs["value"] : undefined;

/** Fills in the field that is selected. */
const fillIn = (value: string): Command =>
  making((tr, state) => {
    if (fieldAt(state) === undefined) return undefined;
    const { from } = tr.selection;
    tr.setNodeMarkup(from, null, { text: written(value), value: value.trim() });
    return tr.setSelection(NodeSelection.create(tr.doc, from));
  });

interface Around extends Omit<Cards, "close"> {
  takePictures(files: File[]): void;
  /** Goes to the text as it is written, or back. */
  turn(): void;
}

export class Tools {
  readonly #element: HTMLElement;
  readonly #around: Around;
  readonly #line: ToolLine;
  /** Brings a card up to what is so now, each time it opens. */
  readonly #opens: Record<string, () => void>;
  readonly #step: (step?: string) => void;
  readonly #files: HTMLInputElement;
  #drawing = 0;

  constructor(element: HTMLElement, around: Around, over: AbortSignal) {
    this.#element = element;
    this.#around = around;
    const { view } = around;
    this.#line = new ToolLine(
      element,
      {
        focus: () => view.focus(),
        hasFocus: () => view.hasFocus(),
        press: (pressed) => this.#press(pressed),
        opened: (card) => this.#opens[card]!(),
      },
      over,
    );
    this.#files = find<HTMLInputElement>('input[type="file"]', element);
    const cards: Cards = { ...around, close: () => this.#line.close() };
    this.#step = thingsCard(this.#line.card("things"), cards);
    const openLink = linkCard(this.#line.card("link"), cards);
    this.#opens = { kinds: () => this.#openKinds(), link: openLink, things: () => this.#step() };

    const signal = { signal: over };
    this.#files.addEventListener("change", () => this.#picked(), signal);
    const [words, value] = [
      find<HTMLInputElement>("#picture-words", element),
      find<HTMLInputElement>("#field-value", element),
    ];
    words.addEventListener("input", () => this.#do(setPictureWords(words.value)), signal);
    value.addEventListener("input", () => this.#do(fillIn(value.value)), signal);
    this.update();
  }

  /** Opens one of the cards, by a key or a press in the text. */
  open(card: string): void {
    this.#line.open(card);
  }
  /** Closes the one that is open. Whether there was one. */
  shut(): boolean {
    return this.#line.shut();
  }
  focus(): void {
    this.#line.focus();
  }

  // --- What is so where one is writing ---

  /** Shows it before the browser draws the next time: one key can change the text more than once. */
  update(): void {
    this.#drawing ||= requestAnimationFrame(() => {
      this.#drawing = 0;
      this.#draw();
    });
  }

  #draw(): void {
    const { state } = this.#around.view;
    for (const button of all<HTMLButtonElement>("[data-does]", this.#element)) {
      const deed: Deed = DEEDS[button.dataset["does"] as DeedName];
      button.ariaDisabled = deed.does(state) ? null : "true";
      if (!deed.isOn) continue;
      const isOn = deed.isOn(state);
      if (button.matches(".row")) button.ariaCurrent = isOn ? "true" : null;
      else button.ariaPressed = String(isOn);
    }
    const kind = kindAt(state);
    const card = this.#line.card("kinds");
    find("summary > span", card).textContent = t.kinds[kind];
    const section = card.querySelector(`[data-for="${kind}"]`) ?? find('[data-for="text"]', card);
    for (const one of all("[data-for]", card)) one.hidden = one !== section;
  }

  #openKinds(): void {
    this.#draw();
    const { state } = this.#around.view;
    const [words, value] = [pictureAt(state)?.attrs["alt"], fieldAt(state)];
    for (const [field, now] of [
      ["#picture-words", words],
      ["#field-value", value],
    ] as const) {
      if (now === undefined) continue;
      const input = find<HTMLInputElement>(field, this.#element);
      input.value = now;
      input.focus();
      input.select();
    }
  }

  // --- What one presses ---

  #do(command: Command): void {
    const { view } = this.#around;
    command(view.state, view.dispatch, view);
  }

  #press(pressed: HTMLElement): void {
    const { does, macro, to, pick, markdown } = pressed.dataset;
    if (to) this.#step(to);
    else if (pick !== undefined) this.#files.click();
    else if (markdown !== undefined) this.#around.turn();
    else {
      this.#do(does ? DEEDS[does as DeedName].does : macro ? putMacro(macro) : deleteSelection);
      // In a table one often does more than one thing.
      if (!pressed.closest('[data-for="table"]') || !isInTable(this.#around.view.state)) this.#line.close();
    }
  }

  #picked(): void {
    this.#around.takePictures([...this.#files.files!]);
    this.#files.value = ""; // so that the same file can be picked once more
    this.#line.close();
  }
}
