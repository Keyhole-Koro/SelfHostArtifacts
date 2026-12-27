import { all } from "../dom.browser.ts";
import { reach } from "../reach.browser.ts";
import { morph } from "./morph.browser.ts";

/**
 * What changes much more often than the rest of a screen stands in places of its own: a mark for the thing that
 * `data-mark` names, and all that is said of it there (`data-mark-all`). When the screen learns that only these are
 * other (fresh.browser.ts), it asks for them alone and puts them into their places. Nothing else is read or drawn anew.
 */

const app = () => document.querySelector<HTMLElement>(".app[data-marks-at]");

interface Marks {
  /** The word that goes with them. */
  now: string;
  /** What each place says, by the name of its thing. A thing that is not named says nothing. */
  marks: Record<string, string>;
  /** The same for the places that have all of it, for the things that were asked for and are there. */
  whole: Record<string, string>;
}

/** `word` is what the screen was told that the marks are now. */
export async function putMarks(word: string): Promise<void> {
  const screen = app();
  if (!screen) return;
  const whole = [...new Set(all("[data-mark-all]").map((place) => place.dataset["markAll"]!))];
  // A screen without such places has nothing to ask for.
  if (!whole.length && !document.querySelector("[data-mark]")) {
    screen.dataset["marks"] = word;
    return;
  }
  const at = screen.dataset["marksAt"]!;
  const asked = whole.length ? `${at}?${new URLSearchParams(whole.map((name) => ["all", name]))}` : at;
  // Whoever looks for news waits for this: on a line that is dead it has an end, as the look itself.
  const answer = await reach(asked, { headers: { accept: "application/json" } });
  // They are not signed in any more: what somebody reads stays there.
  if (!answer?.ok || answer.url.href !== new URL(asked, location.href).href) return;
  const { now, marks, whole: parts } = JSON.parse(answer.text) as Marks;
  if (app()?.dataset["marksAt"] !== at) return; // They have gone on to another screen meanwhile.
  for (const place of all("[data-mark]")) put(place, marks[place.dataset["mark"]!] ?? "");
  for (const place of all("[data-mark-all]")) {
    const inner = parts[place.dataset["markAll"]!];
    if (inner !== undefined) put(place, inner);
  }
  app()!.dataset["marks"] = now;
}

/** What stays the same in a place is not touched: a link in it keeps the focus. */
function put(place: HTMLElement, inner: string): void {
  const to = place.cloneNode(false) as HTMLElement;
  to.innerHTML = inner;
  morph(place, to);
}
