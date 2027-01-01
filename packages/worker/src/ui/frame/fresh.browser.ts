import { reach } from "../reach.browser.ts";
import { isHolding, letRead, underPointer } from "./hand.browser.ts";
import { putMarks } from "./marks.browser.ts";
import { isGoingOn, isShown, lacksSomething, turn } from "./turn.browser.ts";

/**
 * A screen that stays open follows what agents and other people do. Twice a minute, and whenever somebody comes back to
 * it, it asks whether anything is new, and changes where it differs.
 */

const EVERY = 30_000;
/** What the answer does not tell shows after this time at the latest. */
const WHOLE_AFTER = 600_000;
/** Nothing moves under a finger, or in the middle of a word. */
const STILL = 2_000;

const app = () => document.querySelector<HTMLElement>(".app[data-pulse]");

let drawn = Date.now();
document.addEventListener("turned", () => {
  drawn = Date.now();
});

let touched = 0;
for (const sign of ["pointerdown", "pointermove", "keydown", "input", "wheel", "scroll"])
  addEventListener(
    sign,
    () => {
      touched = Date.now();
    },
    { capture: true, passive: true },
  );

/**
 * They are in the middle of something: another screen is on its way, a menu is open, a text is being written. The line
 * at the lower edge holds nothing back: it stays when the screen is drawn anew (toast.browser.ts).
 */
const isBusy = (): boolean =>
  isGoingOn() ||
  isHolding() ||
  Date.now() - touched < STILL ||
  getSelection()?.isCollapsed === false ||
  !!document.querySelector("details[data-menu][open], [data-preview]:not([hidden]), .lifted, .pulled") ||
  isWriting(document.activeElement as HTMLInputElement);
const isWriting = (field: HTMLInputElement) =>
  field.matches("[type=checkbox], [type=radio]")
    ? field.checked !== field.defaultChecked
    : field.matches("textarea, input") && field.value !== field.defaultValue;

/**
 * Nothing moves under a pointer that rests: what it rests on stays where it is, as long as its pane can scroll that
 * far. Where something else has come under it all the same, that takes no press for a moment.
 */
async function redraw(): Promise<void> {
  const rested = underPointer();
  await turn(location.href, "refresh", rested?.what);
  const under = underPointer();
  if (under && under.is !== rested?.is) letRead(under.what);
}

let asking = false;
async function look(): Promise<void> {
  const at = app()?.dataset["pulseAt"];
  if (!at || asking || document.hidden || isBusy()) return;
  asking = true;
  try {
    // A line that is dead says nothing: `reach` ends the waiting, or this look would be the last one.
    const answer = await reach(at, { headers: { accept: "application/json" } });
    // They are not signed in any more, or the project is gone: what somebody reads stays there.
    if (!answer?.ok || answer.url.href !== new URL(at, location.href).href) return;
    const { pulse, marks } = JSON.parse(answer.text) as { pulse: string; marks?: string };
    const now = app()?.dataset;
    if (now?.["pulseAt"] !== at) return; // They have gone on to another one meanwhile.
    // New is also a screen that the way back did not reach, or not as a whole, as there was no network.
    const isNew = !isShown() || lacksSomething() || pulse !== now["pulse"] || Date.now() - drawn > WHOLE_AFTER;
    if (isBusy()) return;
    if (isNew) await redraw();
    // Only what changes with every turn of a conversation is other: that is put anew by itself.
    else if (marks !== undefined && marks !== now["marks"]) await putMarks(marks);
  } catch {
    // No network: the next time.
  } finally {
    asking = false;
  }
}

export function keepFresh(): void {
  setInterval(look, EVERY);
  addEventListener("online", look);
  addEventListener("visibilitychange", () => {
    touched = 0; // Whoever comes back to it has no finger on it yet.
    void look();
  });
  addEventListener("pageshow", ({ persisted }) => {
    if (!persisted) return;
    // It is as they left it, perhaps to read one of its pages, and the answer tells nothing of that.
    drawn = 0;
    void look();
  });
}
