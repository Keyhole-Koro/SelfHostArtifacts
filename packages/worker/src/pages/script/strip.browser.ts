import { make } from "../../ui/dom.browser.ts";
import { hasPut } from "../../ui/go.browser.ts";

/** What there is to say of a page while somebody reads it, and what they can do about that. */
export interface Line {
  words: string;
  act?: Act;
  /** The other answer, where the line asks something. */
  or?: Act;
  /** What waits for the reader, or is on its way, goes before all else. */
  isUrgent?: boolean;
}

interface Act {
  says: string;
  does(): unknown;
}

const hasMouse = matchMedia("(pointer: fine)");

/** The line under a page. It takes no room as long as there is nothing to say. */
export class Strip<About extends string> {
  readonly element: HTMLElement;
  /** What it can be about. The first of them that has a line is heard. */
  readonly #about: readonly About[];
  readonly #lines = new Map<About, Line>();
  readonly #goOn: () => void;
  /** What its buttons do now: the line may be said again with the same words, and other things to do. */
  #acts: Act[] = [];

  /** `goOn` gives the keys back to where one was writing or reading, when the button that had them is gone. */
  constructor(
    about: readonly About[],
    goOn: () => void,
    element: HTMLElement = make("div", { className: "strip", role: "status" }),
  ) {
    this.#about = about;
    this.#goOn = goOn;
    this.element = element;
  }

  /** Says something, or nothing more. */
  say(about: About, line?: Line): void {
    if (line) this.#lines.set(about, line);
    else this.#lines.delete(about);
    const lines = this.#about.flatMap((one) => this.#lines.get(one) ?? []);
    const shown = lines.find(({ isUrgent }) => isUrgent) ?? lines[0];
    const { words = "", act, or } = shown ?? {};
    this.#acts = [act, or].flatMap((one) => one ?? []);
    // The same line stays: it is not said once more, and its button keeps the focus.
    if (this.element.textContent === words + this.#acts.map(({ says }) => says).join("")) return;
    const hadKeys = this.element.contains(document.activeElement);
    // A button looks pressed until what it does is done, and does it once however often it is pressed meanwhile.
    const press =
      (i: number) =>
      async ({ currentTarget }: Event) => {
        const pressed = currentTarget as HTMLElement;
        if (pressed.ariaBusy) return;
        pressed.ariaBusy = "true";
        await Promise.resolve(this.#acts[i]?.does()).finally(() => (pressed.ariaBusy = null));
      };
    const buttons = this.#acts.map(({ says }, i) =>
      make("button", { type: "button", className: "btn", onclick: press(i) }, says),
    );
    this.element.replaceChildren(
      ...(words ? [make("p", {}, make("span", { className: "w" }, words))] : []),
      ...buttons,
    );
    // Another button may stand where one was pressed a moment ago: "Undo" for "Drop it".
    if (buttons.length > 0) hasPut(this.element);
    if (!hadKeys) return;
    // On a touch screen that would bring up the keyboard: there they go to the button that has come in its place.
    if (hasMouse.matches) this.#goOn();
    else buttons[0]?.focus();
  }
}
