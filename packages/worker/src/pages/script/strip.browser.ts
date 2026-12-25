import { make } from "../../ui/dom.browser.ts";

/** What there is to say of a page while somebody reads it, and what they can do about that. */
export interface Line {
  words: string;
  act?: { says: string; does(): unknown };
  /** What waits for the reader, or is on its way, goes before all else. */
  isUrgent?: boolean;
}

/** What it is about: a newer version, what is filled in, how papers work. The first of them that has a line is heard. */
const ABOUT = ["newer", "filling", "papers"] as const;

/** The line under a page. It takes no room as long as there is nothing to say. */
export class Strip {
  readonly element = make("div", { className: "strip", role: "status" });
  readonly #lines = new Map<(typeof ABOUT)[number], Line>();
  #does: () => unknown = () => {};

  /** Says something, or nothing more. */
  say(about: (typeof ABOUT)[number], line?: Line): void {
    if (line) this.#lines.set(about, line);
    else this.#lines.delete(about);
    const lines = ABOUT.flatMap((one) => this.#lines.get(one) ?? []);
    const shown = lines.find(({ isUrgent }) => isUrgent) ?? lines[0];
    const { words = "", act } = shown ?? {};
    this.#does = act?.does ?? (() => {});
    // The same line stays: it is not said once more, and its button keeps the focus.
    if (this.element.textContent === words + (act?.says ?? "")) return;
    const button = () => make("button", { type: "button", className: "btn", onclick: () => this.#does() }, act!.says);
    this.element.replaceChildren(...(words ? [make("p", {}, words)] : []), ...(act ? [button()] : []));
  }
}
