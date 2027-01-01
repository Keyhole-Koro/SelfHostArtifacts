/** Where to, and whether that is a step of its own in the history of the browser, or takes the place of this one. */
export interface Way {
  address: string;
  how: "push" | "replace";
}

/** Goes to an address as a link does: the script of the frame turns to it, which is another one than that of a screen. */
export const goTo = (address: string, how: Way["how"] = "push"): boolean =>
  document.dispatchEvent(new CustomEvent<Way>("go", { detail: { address, how } }));

/** The event that says so to the script of the frame. */
export const PUT = "put";
/**
 * Something else stands in this part of the screen, where the reader may have just pressed, and no other screen has come
 * for it: a second press there, as of a double click, was not aimed at that (frame/hand.browser.ts).
 */
export const hasPut = (part: Element): boolean => part.dispatchEvent(new Event(PUT, { bubbles: true }));

/** Scrolls to a part of the screen and marks it (:target), without a step in the history of the browser. */
export function showPart(hash: string): void {
  const { state } = history;
  location.replace(hash);
  history.replaceState(state, "");
}

/**
 * Adds a step to the history of the browser at the address that is there, with what a script keeps at it. Where the step
 * before was opened from is not true of this one, and stays there (frame/turn.browser.ts).
 */
export function stepHere(kept: object): void {
  history.pushState({ ...history.state, ...kept, from: undefined }, "");
}
