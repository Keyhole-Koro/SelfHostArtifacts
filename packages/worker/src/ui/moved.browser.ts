/**
 * This tab was open when the site moved to another address. Nothing that it sends is done any more, and what the browser
 * keeps for this address stays behind: words that are not saved yet are only here. So nobody is led away from them.
 */
import { make } from "./dom.browser.ts";
import type { Lang } from "./lang.ts";
import { MOVED_WORDS } from "./moved-words.ts";

const t = MOVED_WORDS[document.documentElement.lang as Lang];

/** `origin` is where the site is now, as its answer says. */
export const hostOf = (origin: string): string => new URL(origin).host;

/** An address of this site where that is now. */
export function movedTo(origin: string, address = location.href): string {
  const { pathname, search, hash } = new URL(address, location.href);
  return origin + pathname + search + hash;
}

/** The way there. `beside`: in a tab of its own, as what was written is still here. */
export function wayThere(there: string, beside: boolean, className = "long"): HTMLAnchorElement {
  return make("a", { href: there, className, ...(beside && { target: "_blank", rel: "noopener" }) }, t.open);
}

const LEAVING = "moved";
/** Asks whatever has words that are not in a form, such as an editor, whether some are not saved. */
export const isSomethingUnsaved = (): boolean => !document.dispatchEvent(new Event(LEAVING, { cancelable: true }));
/** Answers that, until `over`. */
export function saysUnsaved(is: () => boolean, over?: AbortSignal): void {
  const tell = (event: Event) => {
    if (is()) event.preventDefault();
  };
  document.addEventListener(LEAVING, tell, over && { signal: over });
}
