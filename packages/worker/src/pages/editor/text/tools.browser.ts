/**
 * The tools above a text (pages/screens/edit-text.ts): what each does, whether it can where one is writing, and the cards
 * that open under some. The first one says what one is in, and has what can be done with that.
 */
import { deleteSelection } from "prosemirror-commands";
import { type Command, type EditorState, NodeSelection } from "prosemirror-state";
import { isInTable } from "prosemirror-tables";
import { written } from "../../../render/doc/fields.ts";
import { all, elementOf, find } from "../../../ui/dom.browser.ts";
import type { Lang } from "../../../ui/lang.ts";
import { EDIT_WORDS } from "../words.ts";
import { type Around, linkCard, thingsCard } from "./cards.browser.ts";
import { DEEDS, type Deed, type DeedName, making, pictureAt, putMacro, setPictureWords, styleOf } from "./commands.ts";
import { schema } from "./schema.ts";

const t = EDIT_WORDS[document.documentElement.lang as Lang];
const { nodes } = schema;

const hasMouse = matchMedia("(pointer: fine)");
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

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

interface Toolbox extends Omit<Around, "close"> {
  takePictures(files: File[]): void;
  /** Goes to the text as it is written, or back. */
  turn(): void;
}

export class Tools {
  readonly #line: HTMLElement;
  readonly #box: Toolbox;
  /** Brings a card up to what is so now, each time it opens. */
  readonly #opens: Record<string, () => void>;
  readonly #step: (step?: string) => void;
  readonly #files: HTMLInputElement;
  #drawing = 0;

  constructor(line: HTMLElement, box: Toolbox, over: AbortSignal) {
    this.#line = line;
    this.#box = box;
    this.#files = find<HTMLInputElement>('input[type="file"]', line);
    const around: Around = { ...box, close: () => this.#close() };
    this.#step = thingsCard(this.#card("things"), around);
    const openLink = linkCard(this.#card("link"), around);
    this.#opens = { kinds: () => this.#openKinds(), link: openLink, things: () => this.#step() };
    if (isMac) for (const one of all("[title]", line)) one.title = one.title.replace("Ctrl+", "⌘");

    const signal = { signal: over };
    // The words keep the focus, and what is selected in them.
    line.addEventListener("mousedown", (event) => this.#isField(event.target) || event.preventDefault(), signal);
    line.addEventListener("click", (event) => this.#clicked(event), signal);
    line.addEventListener("keydown", (event) => this.#pressed(event), signal);
    line.addEventListener("focusin", (event) => this.#rove(event.target as Element), signal);
    this.#files.addEventListener("change", () => this.#picked(), signal);
    const [words, value] = [
      find<HTMLInputElement>("#picture-words", line),
      find<HTMLInputElement>("#field-value", line),
    ];
    words.addEventListener("input", () => this.#do(setPictureWords(words.value)), signal);
    value.addEventListener("input", () => this.#do(fillIn(value.value)), signal);
    this.#rove(this.#places[0]!);
    this.update();
  }

  #card(name: string): HTMLDetailsElement {
    return find<HTMLDetailsElement>(`[data-card="${name}"]`, this.#line);
  }
  get #opened(): HTMLDetailsElement | null {
    return this.#line.querySelector<HTMLDetailsElement>("details[open]");
  }
  #isField(target: EventTarget | null): boolean {
    return !!elementOf(target)?.closest("input, label");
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
    const { state } = this.#box.view;
    for (const button of all<HTMLButtonElement>("[data-does]", this.#line)) {
      const deed: Deed = DEEDS[button.dataset["does"] as DeedName];
      button.ariaDisabled = deed.does(state) ? null : "true";
      if (!deed.isOn) continue;
      const isOn = deed.isOn(state);
      if (button.matches(".row")) button.ariaCurrent = isOn ? "true" : null;
      else button.ariaPressed = String(isOn);
    }
    const kind = kindAt(state);
    const card = this.#card("kinds");
    find("summary > span", card).textContent = t.kinds[kind];
    const section = card.querySelector(`[data-for="${kind}"]`) ?? find('[data-for="text"]', card);
    for (const one of all("[data-for]", card)) one.hidden = one !== section;
  }

  #openKinds(): void {
    this.#draw();
    const { state } = this.#box.view;
    const [words, value] = [pictureAt(state)?.attrs["alt"], fieldAt(state)];
    for (const [field, now] of [
      ["#picture-words", words],
      ["#field-value", value],
    ] as const) {
      if (now === undefined) continue;
      const input = find<HTMLInputElement>(field, this.#line);
      input.value = now;
      input.focus();
      input.select();
    }
  }

  // --- What one presses ---

  #do(command: Command): void {
    const { view } = this.#box;
    command(view.state, view.dispatch, view);
  }

  #clicked(event: MouseEvent): void {
    const pressed = elementOf(event.target)?.closest<HTMLElement>("summary, button, a");
    if (!pressed) return;
    // The frame would close the card, and give the focus to its button.
    event.stopPropagation();
    // A link opens in a tab of its own.
    if (pressed.localName === "a") return;
    event.preventDefault();
    if (pressed.ariaDisabled !== "true") this.#press(pressed);
  }

  #press(pressed: HTMLElement): void {
    const { does, macro, to, pick, markdown } = pressed.dataset;
    const { card } = pressed.parentElement!.dataset;
    if (card && this.#card(card).open) this.#close();
    else if (card) this.open(card);
    else if (to) this.#step(to);
    else if (pick !== undefined) this.#files.click();
    else if (markdown !== undefined) this.#box.turn();
    else {
      this.#do(does ? DEEDS[does as DeedName].does : macro ? putMacro(macro) : deleteSelection);
      // In a table one often does more than one thing.
      if (!pressed.closest('[data-for="table"]') || !isInTable(this.#box.view.state)) this.#close();
    }
  }

  #picked(): void {
    this.#box.takePictures([...this.#files.files!]);
    this.#files.value = ""; // so that the same file can be picked once more
    this.#close();
  }

  /** Opens a card, under its button as far as there is room. */
  open(name: string): void {
    const card = this.#card(name);
    if (this.#opened) this.#opened.open = false;
    // What opens by a key has its button in sight, too.
    find("summary", card).scrollIntoView({ block: "nearest", inline: "nearest" });
    card.open = true;
    const [form, button] = [this.#line.parentElement!, card].map((one) => one!.getBoundingClientRect());
    const room = form!.width - find(".pop", card).offsetWidth - 8;
    card.style.setProperty("--at", `${Math.max(8, Math.min(button!.left - form!.left, room))}px`);
    this.#opens[name]!();
  }

  /** Escape in the text closes the card that is still open above it. Whether there was one. */
  shut(): boolean {
    if (!this.#opened) return false;
    this.#close();
    return true;
  }

  /** Closes what is open, and goes on in the text. On a touch screen that brings up the keyboard, if it is not there yet. */
  #close(): void {
    const { view } = this.#box;
    const isHere = this.#line.contains(document.activeElement);
    if (this.#opened) this.#opened.open = false;
    if (isHere || view.hasFocus() || hasMouse.matches) view.focus();
  }

  // --- Keys: one goes to the line as to one thing, and in it with the arrows ---

  /** What one comes to in the line. */
  get #places(): HTMLElement[] {
    return all(":scope > .tool, :scope > .menu > summary", this.#line);
  }
  #rove(to: Element): void {
    const places = this.#places;
    if (!places.includes(to as HTMLElement)) return;
    for (const place of places) place.tabIndex = place === to ? 0 : -1;
  }
  focus(): void {
    this.#places.find((place) => place.tabIndex === 0)?.focus();
  }

  #pressed(event: KeyboardEvent): void {
    if (event.isComposing || event.defaultPrevented) return;
    const within = elementOf(event.target)?.closest<HTMLElement>(".pop");
    if (event.key === "Escape" || (event.key === "Enter" && this.#isField(event.target))) this.#close();
    else if (within ? this.#goThrough(within, event.key) : this.#goAlong(event.key)) {
      // It is where the focus is now.
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  #goAlong(key: string): boolean {
    const places = this.#places.filter((place) => place.checkVisibility({ visibilityProperty: true }));
    const at = places.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: places.length - 1 }[key];
    if (key === "ArrowDown" && this.#opened) return this.#goThrough(find(".pop", this.#opened), key);
    if (to === undefined) return false;
    places.at(to % places.length)?.focus();
    return true;
  }
  #goThrough(card: HTMLElement, key: string): boolean {
    const by = { ArrowDown: 1, ArrowUp: -1 }[key];
    const rows = all("button", card).filter((row) => row.checkVisibility());
    if (!by || !rows.length) return false;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows.at(at < 0 && by < 0 ? -1 : (at + by) % rows.length)?.focus();
    return true;
  }
}
