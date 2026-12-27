import { hear, tell } from "../frame/line.browser.ts";
import { boxOf, firstInSight, NOT_WRITTEN, textWith, wordsOf } from "../frame/words.browser.ts";
import { type Place, placeIn } from "../preview/pressed.ts";
import { keepLines } from "./lines.browser.ts";

/** So long a page rests before it says how far it is scrolled. */
const REST = 250;
/** What comes later makes a page longer. So long it goes back to its place each time. */
const GROWS = 5_000;
/** So long a link to another file waits for the screen, which answers at once if it is there. */
const ANSWERS = 500;

let known = location.hash;
/** Only the screen of a page keeps its place. In a paper the browser does as it always does. */
let isKept = false;
/** The screen takes the steps from one file of the page to another, too. */
let keepsFiles = false;
/** The page is on its way back to where the reader was. */
let goingBack: AbortController | undefined;
/** Goes to the file whose link was pressed. */
let goToFile: (() => void) | undefined;

/**
 * The page's #fragment is in the address bar of the screen around it, too: so a link to the page, or a reload, opens it
 * at the same place, and one that is typed there leads to a place in it. How far it is scrolled is kept for the way back.
 */
export function keepPlace(): void {
  const tellPlace = () => {
    if (location.hash === known) return;
    known = location.hash;
    tell({ type: "artifact:hash", hash: known });
  };
  window.addEventListener("hashchange", tellPlace);
  setInterval(tellPlace, 1000); // no event says that a page has called history.replaceState()

  // Also to the place that the address names already: the reader may have read on from there.
  hear("artifact:hash", ({ hash }) => {
    if (typeof hash === "string") goTo(hash);
  });
  hear("artifact:spot", ({ y, place, files }) => {
    isKept = true;
    keepsFiles = files === true;
    const written = placeIn(place);
    // The words may not be there yet, or no more: then it is as far down as the reader was.
    if (written) goBack(() => heightOf(written) ?? (typeof y === "number" ? y : undefined));
    else if (typeof y === "number") goBack(() => y);
  });
  hear("artifact:where", () => isKept && tellSpot());
  hear("artifact:go", () => goToFile?.());
  let resting: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("scroll", () => {
    clearTimeout(resting);
    if (isKept && !goingBack) resting = setTimeout(tellSpot, REST);
  });
  // How far the reader was is a number for the width that the page had then: at another one the lines count.
  keepLines(() => goingBack?.abort());
}

const tellSpot = () => tell({ type: "artifact:spot", y: Math.round(window.scrollY), place: placeNow() });

/** The first words that the reader sees. At the top of the page there is nothing to say: it begins there. */
function placeNow(): Place | undefined {
  if (window.scrollY < 1 || !document.body) return undefined;
  const [text, box] = firstInSight(document.body, 0, window.innerHeight, NOT_WRITTEN) ?? [];
  const words = text && wordsOf(text, 0, document.body, NOT_WRITTEN);
  return words && { ...words, above: Math.round(box!.top) };
}

/** How far down the page is when these words stand as far below its upper edge as they did. */
function heightOf(place: Place): number | undefined {
  const [text, at] = textWith(place, document.body, NOT_WRITTEN) ?? [];
  const box = text && boxOf(text, at!);
  return box && Math.max(0, Math.round(window.scrollY + box.top - place.above));
}

/** A move within this document and never a reload, for which an empty fragment still needs its "#". */
function goTo(hash: string): void {
  const url = new URL(location.href);
  url.hash = hash;
  known = url.hash;
  location.replace(url.hash ? url.href : `${url.href}#`);
}

/**
 * Follows a link to another part of the page. The step that leads back from there belongs to the screen, which may show
 * something else by then. Says whether the link is one of these.
 */
export function step(link: URL): boolean {
  const [page, hash] = link.href.split("#");
  if (!isKept || hash === undefined || page !== location.href.split("#")[0]) return false;
  tellSpot();
  goTo(link.hash);
  tell({ type: "artifact:hash", hash: known, step: true });
  return true;
}

/**
 * Follows a link to another document of the page, below `base`. The frame has no step of its own for it: the screen
 * keeps the file with its own step, and brings the reader back to this one. Says whether the link is one of these.
 */
export function stepToFile(link: URL, base: string): boolean {
  const there = link.pathname + link.search;
  if (!keepsFiles || link.origin !== location.origin || there === location.pathname + location.search) return false;
  if (!link.pathname.startsWith(base) || !/(?:\/|\.html?)$/i.test(link.pathname)) return false;
  tellSpot();
  const go = () => {
    if (goToFile !== go) return;
    goToFile = undefined;
    location.replace(link.href);
  };
  goToFile = go;
  tell({ type: "artifact:file", at: there, hash: link.hash });
  setTimeout(go, ANSWERS);
  return true;
}

/**
 * Scrolls to where the reader was, and once more whenever the page has grown, unless the reader goes somewhere. `where`
 * says how far down that is now, if it is known.
 */
function goBack(where: () => number | undefined): void {
  goingBack?.abort();
  const back = new AbortController();
  goingBack = back;
  const scroll = () => {
    const top = where();
    if (top !== undefined) window.scrollTo({ top, behavior: "instant" });
  };
  const grown = new ResizeObserver(scroll);
  const end = () => back.abort();
  back.signal.addEventListener("abort", () => {
    grown.disconnect();
    if (goingBack === back) goingBack = undefined;
    // The screen keeps this place from now on: the reader may have come to it from somewhere else.
    tellSpot();
  });
  for (const sign of ["wheel", "touchstart", "pointerdown", "keydown"])
    window.addEventListener(sign, end, { capture: true, passive: true, signal: back.signal });
  setTimeout(end, GROWS);
  scroll();
  grown.observe(document.documentElement);
}
