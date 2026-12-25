import { all } from "../dom.browser.ts";
import { isGoingOn, isShown, turn } from "./turn.browser.ts";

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

/** They are in the middle of something: another screen is on its way, a menu is open, a text is being written. */
const isBusy = (): boolean =>
  isGoingOn() ||
  Date.now() - touched < STILL ||
  getSelection()?.isCollapsed === false ||
  !!document.querySelector("details[data-menu][open], [data-preview]:not([hidden]), .toast, .lifted, .pulled") ||
  isWriting(document.activeElement as HTMLInputElement);
const isWriting = (field: HTMLInputElement) =>
  field.matches("[type=checkbox], [type=radio]")
    ? field.checked !== field.defaultChecked
    : field.matches("textarea, input") && field.value !== field.defaultValue;

let asking = false;
async function look(): Promise<void> {
  const at = app()?.dataset["pulseAt"];
  if (!at || asking || document.hidden || isBusy()) return;
  asking = true;
  try {
    const answer = await fetch(at);
    // They are not signed in any more, or the project is gone: what somebody reads stays there.
    if (!answer.ok || answer.redirected) return;
    const { pulse } = (await answer.json()) as { pulse: string };
    // New is also a screen that the way back did not reach, as there was no network.
    const isNew = !isShown() || pulse !== app()?.dataset["pulse"] || Date.now() - drawn > WHOLE_AFTER;
    if (isNew && !isBusy()) await turn(location.href, "refresh", firstInSight());
  } catch {
    // No network: the next time.
  } finally {
    asking = false;
  }
}

/** What stands at the upper edge of a list that is scrolled stays there. At its very top, what is new comes into sight. */
function firstInSight(): Element | undefined {
  const pane = document.querySelector(".centre");
  if (!pane || pane.scrollTop < 8) return undefined;
  const { top } = pane.getBoundingClientRect();
  return all(":is(.row, [data-key])", pane).find((one) => one.getBoundingClientRect().top >= top);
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
