/** The code and the page beside it, or one of them: as somebody likes it, and as far as there is room. */
import { all } from "../../../ui/dom.browser.ts";
import { keep, kept } from "../../../ui/kept.browser.ts";

export type View = "code" | "both" | "page";

/** Under this name the browser keeps which one they like. */
const NAME = "editor:view";
/** With less room than this there is only one at a time (code.css). */
const ROOM = 700;

export class Halves {
  readonly #buttons: HTMLElement[];
  readonly #turned: (view: View) => void;
  #liked = (kept(NAME) ?? "both") as View;
  #hasRoom = true;
  #view: View | undefined;

  /** `turned` shows what is asked for. */
  constructor(box: HTMLElement, line: HTMLElement, turned: (view: View) => void, over: AbortSignal) {
    this.#buttons = all("[data-view]", line);
    this.#turned = turned;
    const measure = () => {
      // A box that is not in sight says nothing of the room that there is.
      if (box.clientWidth) this.#hasRoom = box.clientWidth >= ROOM;
      this.#draw();
    };
    const sizes = new ResizeObserver(() => requestAnimationFrame(measure));
    sizes.observe(box);
    over.addEventListener("abort", () => sizes.disconnect());
    measure();
  }

  get view(): View {
    return this.#liked === "both" && !this.#hasRoom ? "code" : this.#liked;
  }
  turn(view: View): void {
    this.#liked = view;
    // On a small screen one goes from one to the other, and that says nothing of what one likes where there is room.
    if (this.#hasRoom) keep(NAME, view);
    this.#draw();
  }

  #draw(): void {
    const { view } = this;
    if (view === this.#view) return;
    this.#view = view;
    for (const button of this.#buttons) button.ariaPressed = String(button.dataset["view"] === view);
    this.#turned(view);
  }
}
