import { isOld, refresh } from "./parts.browser.ts";

let looking = false;

/** What others change arrives by itself. This is a cheap question, and asked only while the page is looked at. */
export async function look(): Promise<void> {
  const live = document.querySelector<HTMLElement>("#live");
  // While something is sent, a menu is open or a card is held, nothing moves under the person's hands.
  const wait = looking || document.hidden || document.querySelector(".busy, .menu-state, .lifted");
  if (!live?.dataset["v"] || wait) return;
  looking = true;
  try {
    const { v } = await (await fetch("/issues/pulse")).json();
    if (v !== live.dataset["v"] || isOld()) await refresh();
  } catch {
    // Without a network, or signed out: the next change will tell.
  } finally {
    looking = false;
  }
}
