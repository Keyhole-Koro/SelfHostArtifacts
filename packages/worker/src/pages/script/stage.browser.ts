/**
 * A page on its screen. The server draws an empty `.stage` and says at it what the page is (pages/screens/page-view.ts).
 * What is in it the scripts here put there, and no answer of the server touches it again: the page stays as it is while
 * the panel beside it comes and goes.
 */
import { tokenIn } from "../../render/frame/line.browser.ts";
import { type Arrived, arrived, type FromFrame, type ToFrame } from "../../render/messages.ts";
import { giveKeys, make, walks } from "../../ui/dom.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { isSignedOut, reach, sayWhy } from "../../ui/reach.browser.ts";
import type { Source } from "../papers/items.ts";
import { keepOpen } from "./lease.browser.ts";
import { Strip } from "./strip.browser.ts";
import { PAGE_SCRIPT_WORDS } from "./words.ts";

const t = PAGE_SCRIPT_WORDS[document.documentElement.lang as Lang];

/** What is open of the page: one version of it, in a frame of its own. */
export interface Open {
  readonly frame: HTMLIFrameElement;
  /** What opens the files of this version, in their address. Only the document there knows it. */
  readonly token: string;
  readonly base: string;
  /** The address of the file that this version opens with. */
  readonly entry: string;
  /** What the reader has filled in makes a new version of what is open. */
  version: number;
  /** Ends when another version is opened in its place, or another screen. */
  readonly over: AbortSignal;
}

/**
 * What happens on it: a version was `opened`, and is `ready` to hear what the screen says; or the server has `told` more
 * of the page, as after every step on its screen and whenever something is new.
 */
type Happening = "opened" | "ready" | "told";

export class Stage {
  /** Where the page is, with the papers that are open in it (../papers/desk.browser.ts). */
  readonly area = make("div", { className: "desk" });
  /** What there is to say: a newer version, what is filled in, how papers work. */
  readonly strip = new Strip(["newer", "filling", "papers"], () => this.#giveKeys());
  /** The address of its screen, whatever is open beside the page. */
  readonly path = location.pathname;
  readonly #end = new AbortController();
  /** Ends when another screen comes in the place of this one. */
  readonly over = this.#end.signal;
  readonly box: HTMLElement;
  /** The place in the page that its address names. */
  hash = "";
  /** How far the reader has scrolled in it, as the page has told last (place.browser.ts). */
  spot: number | undefined;
  /**
   * Gives the keys to what the reader was at last, if that is not the page but something open beside it (a paper), and
   * says whether it has.
   */
  keysBeside: (() => boolean) | undefined;
  /** The file of the page that the reader is in, where that is another one than the page opens with. */
  file: string | undefined;
  open!: Open;
  #closing: AbortController | undefined;

  constructor(box: HTMLElement) {
    this.box = box;
    this.over.addEventListener("abort", () => this.#closing?.abort());
    box.replaceChildren(this.area, this.strip.element);
  }

  /** What the server has said last. */
  get about() {
    const { at = "", page = "", title = "", src = "", version, by = "", quotes = "[]", engine = "" } = this.box.dataset;
    const is = (what: string) => this.box.dataset[what] !== undefined;
    return {
      /** The address below which the page is opened for longer. */
      at,
      page,
      title,
      /** An address of its files, for ten minutes. */
      src,
      /** The version that belongs on this screen, and who has saved it. */
      version: Number(version),
      by,
      /** The passages with open comments, as JSON. */
      quotes,
      /** The script of the other layout of the papers. */
      engine,
      /** The reader may fill in the fields of the page, */
      canFill: is("fill"),
      /** may comment on it, */
      canSay: is("say"),
      /** and has just brought back an older version, which is a newer one now. */
      isAsked: is("asked"),
    };
  }

  /** The page as it is open, for whatever shows files of it. */
  get source(): Source {
    const { base, version } = this.open;
    return { id: this.about.page, version, base };
  }

  when(what: Happening, act: () => void): void {
    this.box.addEventListener(what, act, { signal: this.over });
  }
  happened(what: Happening): void {
    this.box.dispatchEvent(new Event(what));
  }

  /** Hears the messages of this type that come out of the page's frame. */
  hears(type: FromFrame["type"], heard: (message: Arrived) => void, signal = this.over): void {
    const listen = ({ data, source }: MessageEvent) => {
      const message = arrived(data);
      if (message?.type === type && source === this.open.frame.contentWindow) heard(message);
    };
    addEventListener("message", listen, { signal });
  }
  tell(message: ToFrame): void {
    this.open.frame.contentWindow?.postMessage(message, "*");
  }

  /** Opens a version of the page in the place of the one that is open. */
  show(src: string, version: number): void {
    this.#closing?.abort();
    this.open?.frame.remove();
    this.#closing = new AbortController();
    const { signal: over } = this.#closing;
    const { at, title } = this.about;
    // A browser opens a frame that comes back at the address which it had there the last time. It knows it by its name.
    const token = tokenIn(src);
    const base = `/c/${token}/`;
    // The file that the reader is in, and the place in it: a link in the page leads on, and the frame keeps its `src`.
    const address = () => (this.file === undefined ? src : base + this.file) + this.hash;
    const frame = make("iframe", { title, name: crypto.randomUUID(), src: address() });
    frame.setAttribute("sandbox", this.box.dataset["sandbox"] ?? "");
    this.open = { frame, token, base, entry: src, version, over };
    keepOpen(frame, at, token, over, address);
    this.hears("artifact:ready", (message) => message["token"] === token && this.happened("ready"), over);
    // Until the page says that it is there, or the browser does, its place says that it comes.
    const waits = make("p", { className: "waits" }, t.loading);
    const there = new AbortController();
    for (const told of ["artifact:here", "artifact:ready"] as const) this.hears(told, () => there.abort(), over);
    frame.addEventListener("load", () => there.abort(), { signal: over });
    for (const end of [over, there.signal]) end.addEventListener("abort", () => waits.remove());
    this.area.prepend(frame, waits);
    this.happened("opened");
  }

  /**
   * The keys go on in the page, in the field that was being filled in or wherever else they were. Unless the reader was
   * at something beside it, which then takes them.
   */
  #giveKeys(): void {
    if (this.keysBeside?.()) return;
    this.open?.frame.focus({ preventScroll: true });
    this.tell({ type: "artifact:keys" });
  }

  /** Opens the latest version. The reader stays where they are in the page. */
  async showLatest(): Promise<void> {
    const answer = await reach(`${this.about.at}/token?lease=1`, { headers: { accept: "application/json" } });
    if (this.over.aborted) return;
    if (!answer?.ok || isSignedOut(answer)) return sayWhy(answer);
    const { src, version } = JSON.parse(answer.text) as { src: string; version: number };
    this.show(src, version);
  }

  end(): void {
    this.#end.abort();
  }
}

/**
 * Whether the reader has just pressed something, or a key: a click or a key in a frame counts for the screen around it
 * too, the browser says. What a page may say only for a press counts only then, for the page is anybody's.
 */
export const readerActs = (): boolean => navigator.userActivation?.isActive ?? true;

/** The frames in which the reader has pressed something, or a key, since they last pressed anything on the screen. */
let pressedIn = new WeakSet<HTMLIFrameElement>();
for (const press of ["pointerdown", "keydown"])
  addEventListener(
    press,
    (event) => {
      // What the screen does for a page that says a key is no press of the reader.
      if (event.isTrusted) pressedIn = new WeakSet();
    },
    { capture: true },
  );
/** The reader has pressed something in this frame, as the browser says (`readerActs`). */
export const readerIsIn = (frame: HTMLIFrameElement): void => void pressedIn.add(frame);
/**
 * Whether a key that the page in this frame says counts as one that the reader has pressed there. No browser tells the
 * screen which keys are pressed in a page, and Escape is no press for it either (`readerActs`). So this is as much as a
 * screen can know: the keys are in the frame, and the reader has been at work in it since they last pressed anything
 * around it. What they have opened with a press on the screen stays, whatever the page says, until they turn to the page.
 */
export const isReaders = (frame: HTMLIFrameElement): boolean =>
  document.activeElement === frame && pressedIn.has(frame);

/** Whether it is a link to the screen that is open, such as the row in a list that has just led here. */
const leadsHere = (one: Element | null): boolean =>
  one instanceof HTMLAnchorElement && !one.closest(".panel") && one.href.split("#")[0] === location.href.split("#")[0];

/**
 * The keys scroll the page as soon as it is there, unless they are at work somewhere else. They are not at work on the
 * link that was pressed for this page. Beside the page they stay: whoever chooses among its versions goes on choosing.
 * So does whoever goes through the list with the arrow keys (`walks`).
 */
export function takeKeys(stage: Stage): void {
  let asked: Open | undefined;
  stage.when("ready", () => {
    // Once for each time that the page is opened: it says by itself that it is ready, as often as it likes.
    if (asked === stage.open) return;
    asked = stage.open;
    const focused = document.activeElement;
    if (focused === document.body || focused?.matches("main") || (leadsHere(focused) && !walks()))
      giveKeys(stage.open.frame);
  });
}
