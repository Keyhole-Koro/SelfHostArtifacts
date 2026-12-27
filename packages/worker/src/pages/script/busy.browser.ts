/**
 * A page is anybody's, and its script runs on the thread of the screen around it: while it is busy, nothing on the
 * screen answers, and one that never ends takes the screen with it for good. The screen cannot stop it. What it can do
 * is not to run it the next time: it notes that it opens the page, and that the page has had its time once the screen
 * has gone on for a while after the page was there. Whoever opens a page whose note is still there from two times in a
 * row, because its window was closed while nothing answered, gets its screen without the page, and can move it to the
 * trash, go back to an older version, or run it after all.
 *
 * Two times, for one note alone proves little: a browser that is closed in the first moments of a page does not always
 * let the screen take its note back (WebKit drops what is written while a window goes).
 */
import { make } from "../../ui/dom.browser.ts";
import { keep, kept } from "../../ui/kept.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import type { Stage } from "./stage.browser.ts";
import { PAGE_SCRIPT_WORDS } from "./words.ts";

const t = PAGE_SCRIPT_WORDS[document.documentElement.lang as Lang];

/** So long after the page is there the screen has to go on, and the page has had its time. */
const TIME = 3_000;
/** After so many times in a row that a page did not have its time, it is not run. */
const TIMES = 2;
const nameOf = (page: string): string => `busy:${page}`;

/** The pages that this window has noted itself: they are open here, and held back nowhere. */
const mine = new Set<string>();

/** How many times in a row this version of the page was opened on this device and did not have its time. */
function timesOf(page: string, version: string): number {
  const [of, times] = (kept(nameOf(page)) ?? "").split(":");
  return of === version ? Number(times) || 0 : 0;
}
function note(page: string, version: string): void {
  mine.add(page);
  keep(nameOf(page), `${version}:${timesOf(page, version) + 1}`);
}
/** The page has had its time, or the reader has left it while the screen answered. */
function forget(page: string): void {
  if (mine.delete(page)) keep(nameOf(page));
}
// Whoever closes the window, or loads the screen anew, while it answers has not been kept from anything. The first of
// the two comes while the window is still whole.
for (const leaving of ["beforeunload", "pagehide"])
  addEventListener(leaving, () => {
    for (const page of [...mine]) forget(page);
  });

/** Notes each opening of the page of this screen, until the page has had its time or the reader has left it. */
export function watchBusy(stage: Stage): void {
  stage.when("opened", () => {
    const { page } = stage.about;
    const { version, frame, over } = stage.open;
    let timer: ReturnType<typeof setTimeout> | undefined;
    note(page, String(version));
    const loaded = () => {
      timer = setTimeout(() => forget(page), TIME);
    };
    frame.addEventListener("load", loaded, { once: true, signal: over });
    over.addEventListener("abort", () => {
      clearTimeout(timer);
      forget(page);
    });
  });
}

/**
 * Whether the page of this place is not to be run: it kept the screen busy when it was opened on this device the last
 * times, in this version. The place says so then, with a button that runs it after all (`run`).
 */
export function isHeldBack(box: HTMLElement, run: () => void): boolean {
  const { page = "", version = "" } = box.dataset;
  if (mine.has(page) || timesOf(page, version) < TIMES) return false;
  if (box.querySelector(":scope > .unrun")) return true;
  // If it keeps the screen busy once more, it is held back again the next time.
  const anyway = () => {
    keep(nameOf(page), `${version}:${TIMES - 1}`);
    box.replaceChildren();
    run();
  };
  const button = make("button", { type: "button", className: "btn", onclick: anyway }, t.runAnyway);
  box.replaceChildren(make("div", { className: "unrun" }, make("p", {}, t.heldBack), button));
  return true;
}
