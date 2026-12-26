import { make } from "../../ui/dom.browser.ts";

/** What there is to say of a page while somebody reads it, and what they can do about that. */
export interface Line {
  words: string;
  act?: { says: string; does(): unknown };
  /** What waits for the reader, or is on its way, goes before all else. */
  isUrgent?: boolean;
}

/** The line under a page. It takes no room as long as there is nothing to say. */
export class Strip<About extends string> {
  readonly element: HTMLElement;
  /** What it can be about. The first of them that has a line is heard. */
  readonly #about: readonly About[];
  readonly #lines = new Map<About, Line>();
  #does: () => unknown = () => {};

  constructor(about: readonly About[], element: HTMLElement = make("div", { className: "strip", role: "status" })) {
    this.#about = about;
    this.element = element;
  }

  /** Says something, or nothing more. */
  say(about: About, line?: Line): void {
    if (line) this.#lines.set(about, line);
    else this.#lines.delete(about);
    const lines = this.#about.flatMap((one) => this.#lines.get(one) ?? []);
    const shown = lines.find(({ isUrgent }) => isUrgent) ?? lines[0];
    const { words = "", act } = shown ?? {};
    this.#does = act?.does ?? (() => {});
    // It looks pressed until that is done, and does it once however often it is pressed meanwhile.
    const press = async ({ currentTarget }: Event) => {
      const pressed = currentTarget as HTMLElement;
      if (pressed.ariaBusy) return;
      pressed.ariaBusy = "true";
      await Promise.resolve(this.#does()).finally(() => (pressed.ariaBusy = null));
    };
    // The same line stays: it is not said once more, and its button keeps the focus.
    if (this.element.textContent === words + (act?.says ?? "")) return;
    const button = () => make("button", { type: "button", className: "btn", onclick: press }, act!.says);
    this.element.replaceChildren(...(words ? [make("p", {}, words)] : []), ...(act ? [button()] : []));
  }
}
