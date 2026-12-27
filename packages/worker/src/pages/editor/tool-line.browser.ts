/**
 * The tools above what somebody writes, in one line (pages/screens/edit-text.ts, edit-code.ts). One comes to it as to one
 * thing, and goes along it with the arrows. Some tools open a card under their button.
 */
import { isPlain } from "../../render/frame/link.browser.ts";
import { all, elementOf, find, isConverting } from "../../ui/dom.browser.ts";

const hasMouse = matchMedia("(pointer: fine)");
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

export interface Toolbox {
  /** Goes on where one writes, */
  focus(): void;
  /** and whether one is there. */
  hasFocus(): boolean;
  /** Does what this button is for, or a row in a card. */
  press(pressed: HTMLElement): void;
  /** Brings a card up to what is so now, as it opens. */
  opened(card: string): void;
}

export class ToolLine {
  readonly #line: HTMLElement;
  readonly #box: Toolbox;

  constructor(line: HTMLElement, box: Toolbox, over: AbortSignal) {
    this.#line = line;
    this.#box = box;
    if (isMac) for (const one of all("[title]", line)) one.title = one.title.replace("Ctrl+", "⌘");

    const signal = { signal: over };
    // The words keep the focus, and what is selected in them.
    line.addEventListener("mousedown", (event) => isField(event.target) || event.preventDefault(), signal);
    line.addEventListener("click", (event) => this.#clicked(event), signal);
    line.addEventListener("keydown", (event) => this.#pressed(event), signal);
    line.addEventListener("focusin", (event) => this.#rove(event.target as Element), signal);
    this.#rove(this.#places[0]!);
  }

  card(name: string): HTMLDetailsElement {
    return find<HTMLDetailsElement>(`[data-card="${name}"]`, this.#line);
  }
  get #opened(): HTMLDetailsElement | null {
    return this.#line.querySelector<HTMLDetailsElement>("details[open]");
  }

  // --- What one presses ---

  #clicked(event: MouseEvent): void {
    const pressed = elementOf(event.target)?.closest<HTMLElement>("summary, button, a");
    if (!pressed) return;
    // The frame would close the card, and give the focus to its button.
    event.stopPropagation();
    // What opens in a tab of its own is for the browser.
    if (pressed.localName === "a" && (pressed.hasAttribute("target") || !isPlain(event))) return;
    event.preventDefault();
    if (pressed.ariaDisabled === "true") return;
    const { card } = pressed.parentElement!.dataset;
    if (!card) this.#box.press(pressed);
    else if (this.card(card).open) this.close();
    else this.open(card);
  }

  /** Opens a card, under its button as far as there is room. */
  open(name: string): void {
    const card = this.card(name);
    if (this.#opened) this.#opened.open = false;
    // What opens by a key has its button in sight, too.
    find("summary", card).scrollIntoView({ block: "nearest", inline: "nearest" });
    card.open = true;
    const [form, button] = [this.#line.parentElement!, card].map((one) => one!.getBoundingClientRect());
    const room = form!.width - find(".pop", card).offsetWidth - 8;
    card.style.setProperty("--at", `${Math.max(8, Math.min(button!.left - form!.left, room))}px`);
    this.#box.opened(name);
  }

  /** Escape in what one writes closes the card that is still open above it. Whether there was one. */
  shut(): boolean {
    if (!this.#opened) return false;
    this.close();
    return true;
  }

  /** Closes what is open, and goes on writing. On a touch screen that brings up the keyboard, if it is not there yet. */
  close(): void {
    const isHere = this.#line.contains(document.activeElement);
    if (this.#opened) this.#opened.open = false;
    if (isHere || this.#box.hasFocus() || hasMouse.matches) this.#box.focus();
  }

  // --- Keys ---

  /** What one comes to in the line. */
  get #places(): HTMLElement[] {
    return all(":scope > .tool, :scope > .menu > summary, :scope > .seg > button", this.#line);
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
    if (isConverting(event) || event.defaultPrevented) return;
    const within = elementOf(event.target)?.closest<HTMLElement>(".pop");
    if (event.key === "Escape" || (event.key === "Enter" && isField(event.target))) this.close();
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
    const rows = all("button, a", card).filter((row) => row.checkVisibility());
    if (!by || !rows.length) return false;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows.at(at < 0 && by < 0 ? -1 : (at + by) % rows.length)?.focus();
    return true;
  }
}

const isField = (target: EventTarget | null): boolean => !!elementOf(target)?.closest("input, label");
