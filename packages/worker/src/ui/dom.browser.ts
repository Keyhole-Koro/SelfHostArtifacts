/** Shorthands for our scripts. */

/** The first element for `selector`, which the server always writes. */
export function find<E extends Element = HTMLElement>(selector: string, root: ParentNode = document): E {
  const found = root.querySelector<E>(selector);
  if (!found) throw new Error(`This page has no ${selector}.`);
  return found;
}

/** All elements for `selector`, in a list that stays as it is when the page changes. */
export const all = <E extends Element = HTMLElement>(selector: string, root: ParentNode = document): E[] => [
  ...root.querySelectorAll<E>(selector),
];

/** Makes an element: make("button", { type: "button", className: "quiet", onclick: close }, "Close"). */
export function make<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  properties: Partial<HTMLElementTagNameMap[Tag]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[Tag] {
  const made = Object.assign(document.createElement(tag), properties);
  made.append(...children);
  return made;
}

/** What somebody writes in, or picks. */
export type Field = HTMLInputElement | HTMLTextAreaElement;

/** The element that an event is about: what was clicked may be the text in it. */
export const elementOf = (target: EventTarget | null): Element | null =>
  target instanceof Element ? target : target instanceof Node ? target.parentElement : null;

/**
 * Calls `act` for an event from an element that fits `selector`, or from inside it, whenever that came into the page:
 * until `over` says that it is enough.
 */
export function on<Type extends keyof DocumentEventMap, E extends Element>(
  type: Type,
  selector: string,
  act: (element: E, event: DocumentEventMap[Type]) => unknown,
  over?: AbortSignal,
): void {
  const heard = (event: DocumentEventMap[Type]) => {
    const element = elementOf(event.target)?.closest<E>(selector);
    if (element) act(element, event);
  };
  document.addEventListener(type, heard, over && { signal: over });
}

/**
 * Whether a key belongs to what is being composed, as with Japanese: it chooses among the words that are offered, or
 * ends that, and means nothing else. Safari sends the Enter that ends it when the composition is over already, and
 * then only the number of the key (229) tells.
 */
export const isConverting = (event: KeyboardEvent): boolean => event.isComposing || event.keyCode === 229;

/** Calls `act` when the page has its style. Safari runs our scripts before that, while nothing is where it will be. */
export function onceStyled(act: () => void): void {
  if (document.styleSheets.length) act();
  else addEventListener("load", act);
}

/** The browser reports the end of a pull as a click, too. That one goes nowhere. */
export function ignoreClick(): void {
  const ignore = (event: Event) => {
    if (!event.isTrusted) return; // It is one of our own.
    event.preventDefault();
    event.stopPropagation();
  };
  addEventListener("click", ignore, true);
  setTimeout(() => removeEventListener("click", ignore, true));
}

/** What the server asks of every change that a script sends, as the header x-csrf or in a form's data. */
export const csrf = (page: Document = document): string =>
  page.querySelector<HTMLMetaElement>('meta[name="csrf"]')?.content ?? "";

/** Keeps something in this browser that the server wants to know when it writes a page (cookies.ts). */
export function remember(cookie: string, value: string): void {
  // biome-ignore lint/suspicious/noDocumentCookie: Safari has no cookieStore before 18.4, and nothing in it needs escaping.
  document.cookie = `${cookie}=${value}; path=/; max-age=34560000; samesite=lax`;
}

/**
 * Whoever goes through a list with the arrow keys (frame/keys.browser.ts) reads the list: the keys stay with them there
 * when a row opens something. The root says so, for the scripts of a screen are several and share nothing else.
 */
const WALKS = "data-walks";
export const walks = (): boolean => document.documentElement.hasAttribute(WALKS);
export const setWalks = (is: boolean): void => void document.documentElement.toggleAttribute(WALKS, is);

/**
 * Gives the keys to what a frame shows: to its window, and not to the frame as an element of this document. A document
 * that has focused one of its frames goes on naming that one as what has the keys (`activeElement`), also after the
 * reader has clicked into another frame. Safari lets the keys be given to the window of a frame only when the reader has
 * pressed something in it before: there the frame is focused until then.
 */
export function giveKeys(frame: HTMLIFrameElement): void {
  const had = document.activeElement;
  if (had instanceof HTMLElement && had !== frame) had.blur();
  frame.contentWindow?.focus();
  if (document.activeElement !== frame) frame.focus({ preventScroll: true });
}
