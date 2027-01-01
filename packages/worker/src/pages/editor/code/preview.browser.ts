/** The page beside its files, as it becomes with what is written in them. render/preview/ puts it together, in a sandbox. */
import { arrived } from "../../../render/messages.ts";
import type { Texts } from "../../../render/preview/page-with.ts";
import type { Pressed } from "../../../render/preview/pressed.ts";
import { make } from "../../../ui/dom.browser.ts";
import type { Lang } from "../../../ui/lang.ts";
import { keepOpen } from "../../script/lease.browser.ts";
import { EDIT_WORDS } from "../words.ts";

const t = EDIT_WORDS[document.documentElement.lang as Lang];

/** So long after the last key it is drawn anew. */
const PAUSE = 400;

interface Shown {
  /** The file that the page begins with, and the texts of all that are not as the site has them. */
  page: string;
  texts: Texts;
}

export class Preview {
  readonly element: HTMLElement;
  readonly #frame: HTMLIFrameElement;
  /** What it shows now. Undefined while the text of the page is not there yet. */
  readonly #look: () => Shown | undefined;
  #shown: Shown | undefined;
  #isReady = false;
  #isInSight = false;
  /** Something is another one now, and it does not show that yet. */
  #isOld = true;
  #waiting: ReturnType<typeof setTimeout> | undefined;

  constructor(
    { dataset }: HTMLElement,
    { look, pressed }: { look: () => Shown | undefined; pressed: (where: Pressed) => void },
    over: AbortSignal,
  ) {
    const { page, token, sandbox } = dataset as { page: string; token: string; sandbox: string };
    this.#look = look;
    // With a name of its own the browser does not open an older address in it.
    this.#frame = make("iframe", { title: t.preview, name: crypto.randomUUID() });
    this.#frame.setAttribute("sandbox", sandbox);
    this.#frame.src = `/c/${token}/!artifact/preview.html`;
    this.element = make("div", { className: "sight", hidden: true }, this.#frame);
    addEventListener("message", (event) => this.#heard(event, token, pressed), { signal: over });
    over.addEventListener("abort", () => clearTimeout(this.#waiting));
    keepOpen(this.#frame, `/a/${page}`, token, over);
  }

  #heard({ source, data }: MessageEvent, token: string, pressed: (where: Pressed) => void): void {
    if (source !== this.#frame.contentWindow) return;
    const message = arrived(data);
    if (message?.type === "artifact:ready" && message["token"] === token) {
      // It can have begun anew, and shows nothing then.
      this.#shown = undefined;
      this.#isReady = true;
      this.#draw();
    }
    if (message?.type !== "artifact:pressed") return;
    const { words, at, before } = message as Partial<Pressed>;
    if (typeof words === "string" && typeof at === "number" && typeof before === "number")
      pressed({ words, at, before });
  }

  show(isInSight: boolean): void {
    this.element.hidden = !isInSight;
    this.#isInSight = isInSight;
    if (this.#isOld) this.#draw();
  }

  /** Something in the files is another one now. */
  changed(isAtOnce = false): void {
    this.#isOld = true;
    clearTimeout(this.#waiting);
    this.#waiting = setTimeout(() => this.#draw(), isAtOnce ? 0 : PAUSE);
  }

  #draw(): void {
    const shown = this.#isReady && this.#isInSight && this.#look();
    if (!shown) return;
    clearTimeout(this.#waiting);
    this.#isOld = false;
    // Whoever has only looked at another file, or gone back and forth, finds the page as they have left it.
    if (this.#shown && isSame(this.#shown, shown)) return;
    this.#shown = shown;
    this.#frame.contentWindow!.postMessage({ type: "artifact:preview", ...shown }, "*");
  }
}

const isSame = (a: Shown, b: Shown): boolean =>
  a.page === b.page &&
  Object.keys(a.texts).length === Object.keys(b.texts).length &&
  Object.entries(a.texts).every(([path, text]) => b.texts[path] === text);
