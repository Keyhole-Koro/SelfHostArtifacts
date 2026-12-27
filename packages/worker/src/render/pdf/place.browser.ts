/**
 * Where the reader is in a PDF, and how large it is drawn. The address of this screen says it (PdfPlace in ../links.ts)
 * and goes along as the reader does: so a tab that is loaded anew shows the same lines again. A paper is drawn anew
 * by the screen around it, which is told the place for that and keeps it as it keeps the place in a page.
 */
import { tell } from "../frame/line.browser.ts";
import { type PdfPlace, pdfHash, pdfPlaceIn } from "../links.ts";
import type { EventBus, LinkService, Pages } from "./pdfjs.ts";

/** So long the pages rest before their place is noted, as in a page (../nav/place.browser.ts). */
const REST = 250;

/**
 * Whether the reader has gone anywhere since the PDF opened. Until then they are at the place that was asked for: what
 * PDF.js makes of that is up to a pixel off, and noted after every reload it would wander.
 */
let hasMoved = false;
/** What the screen around this one was told last. */
let told = "";

/** Notes the place in `file` whenever the reader has come to another one. */
export function keepPlace(file: string, eventBus: EventBus): void {
  const moved = () => {
    hasMoved = true;
  };
  for (const sign of ["wheel", "touchstart", "pointerdown", "keydown", "gesturestart"])
    window.addEventListener(sign, moved, { capture: true, passive: true });
  let resting: ReturnType<typeof setTimeout> | undefined;
  eventBus.on("updateviewarea", ({ location: at }) => {
    clearTimeout(resting);
    if (at && hasMoved) resting = setTimeout(() => note(file, pdfPlaceIn(at.pdfOpenParams)), REST);
  });
}

function note(file: string, { page, zoom }: PdfPlace): void {
  if (!page || !zoom) return;
  const hash = pdfHash(file, { page, zoom });
  try {
    if (hash !== location.hash) history.replaceState(history.state, "", hash);
  } catch {
    // Safari lets a document do this a hundred times in half a minute. The next time is soon enough.
  }
  if (hash !== told) tell({ type: "artifact:pdf-spot", page, zoom });
  told = hash;
}

/** Shows the place at which the PDF opens. If it has no such page, it begins at its top. */
export function arriveAt({ page, zoom }: PdfPlace, pages: Pages, links: LinkService): void {
  if (!page || page > pages.pagesCount) return;
  if (zoom) links.setHash(`page=${page}&zoom=${zoom}`);
  else pages.currentPageNumber = page;
}

/** Goes to the place that the address names now: somebody has changed it. */
export function goTo(place: PdfPlace, pages: Pages, links: LinkService): void {
  hasMoved = true;
  arriveAt(place, pages, links);
}
