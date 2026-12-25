/** Goes to an address as a link does: the script of the frame turns to it, which is another one than that of a screen. */
export const goTo = (address: string): boolean => document.dispatchEvent(new CustomEvent("go", { detail: address }));

/** Scrolls to a part of the screen and marks it (:target), without a step in the history of the browser. */
export function showPart(hash: string): void {
  const { state } = history;
  location.replace(hash);
  history.replaceState(state, "");
}
