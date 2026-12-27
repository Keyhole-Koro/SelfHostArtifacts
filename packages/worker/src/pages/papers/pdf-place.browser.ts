/**
 * Where the reader is in the PDFs that are open in papers. The screen of a PDF says it whenever it rests
 * (render/pdf/place.browser.ts), and it is kept as the place in the page itself is (../script/place.browser.ts): with
 * the step in the history of the browser. So a PDF shows the same lines, as large as they were, when its paper is drawn
 * anew: after a reload, and on the way back from another screen. A link that is pressed opens what the link says.
 */
import { type PdfPlace, pdfPage, pdfZoom } from "../../render/links.ts";
import type { Arrived } from "../../render/messages.ts";
import type { Desk } from "./desk.browser.ts";
import { fieldsOf, type PdfItem } from "./items.ts";
import type { SavedPaper } from "./saved.ts";
import { isPaper, type Paper, type Sheet } from "./state.ts";

/** What a step in the history has of it, beside what others keep there. */
interface Kept {
  /** The places, by the PDF and the link that has opened it. */
  pdfs?: Record<string, PdfPlace>;
}

const keyOf = (owner: string, pdf: string, page = 0): string => `${owner}/${pdf}#${page}`;
const keyOfItem = ({ pdf, source, page }: PdfItem): string => keyOf(source.id, pdf, page);
/** A PDF that waits for its page to open (actions.browser.ts) is still open for the reader. */
const keysOfWaiting = ({ waiting }: Sheet): string[] =>
  waiting.flatMap((saved: SavedPaper) => ("pdf" in saved ? [keyOf(saved.owner, saved.pdf, saved.page)] : []));

/** What the step that the browser is at has kept. Anything can have written there: only what is a place counts. */
function keptAt(key: string): PdfPlace | undefined {
  const { pdfs } = fieldsOf(history.state) as Kept;
  const { page, zoom } = fieldsOf(fieldsOf(pdfs)[key]);
  const place = { page: pdfPage(page), zoom: pdfZoom(zoom) };
  return place.page ? place : undefined;
}

/** What the PDFs have said since their papers opened. */
const told = new WeakMap<Paper, PdfPlace>();
const desks = new WeakSet<Desk>();

/**
 * Keeps the place in the PDF of a paper from now on, until the reader closes it. Gives the place at which it opens:
 * where the reader was in it at this step, or the page that its link names.
 */
export function keepPdfPlace(desk: Desk, paper: Paper, item: PdfItem): PdfPlace {
  const { stage } = desk;
  if (!desks.has(desk)) {
    desks.add(desk);
    // What opens beside the page is another step for the browser, and so is another place in the page, or another
    // file of it: such a step knows nothing of the places yet. One that the reader comes back to knows where they
    // were then.
    const noteSoon = () => setTimeout(() => note(desk));
    stage.when("told", noteSoon);
    for (const step of ["artifact:hash", "artifact:navigate", "artifact:file"] as const) stage.hears(step, noteSoon);
    addEventListener("popstate", noteSoon, { signal: stage.over });
  }
  desk.viewOf(paper).over.signal.addEventListener("abort", () => {
    told.delete(paper);
    // The reader has closed it: the link opens it at its own page the next time. Not so when the screen goes.
    note(desk);
  });
  const before = keptAt(keyOfItem(item));
  if (before) told.set(paper, before);
  return before ?? { page: item.page };
}

/** A PDF says where the reader is in it. */
export function hearPdfSpot(desk: Desk, { page, zoom }: Arrived, from: Sheet): void {
  const place = { page: pdfPage(page), zoom: pdfZoom(zoom) };
  if (!isPaper(from) || !("pdf" in from.item) || !place.page || !place.zoom) return;
  told.set(from, place);
  note(desk);
}

/** Writes the places of the PDFs that are open to the step that the browser is at. */
function note({ papers, stage }: Desk): void {
  // Another screen may be on its way, with its own address, or there already.
  if (stage.over.aborted || location.pathname !== stage.path) return;
  const pdfs: Record<string, PdfPlace> = {};
  for (const paper of papers.all) {
    if (!("pdf" in paper.item)) continue;
    const key = keyOfItem(paper.item);
    const place = told.get(paper) ?? keptAt(key);
    if (place) pdfs[key] = place;
  }
  for (const key of papers.sheets.flatMap(keysOfWaiting)) {
    const place = keptAt(key);
    if (place) pdfs[key] = place;
  }
  const { pdfs: before, ...others } = fieldsOf(history.state) as Kept;
  if (JSON.stringify(pdfs) === JSON.stringify(before ?? {})) return;
  const kept: Kept = Object.keys(pdfs).length ? { ...others, pdfs } : others;
  try {
    history.replaceState(kept, "");
  } catch {
    // Safari lets a screen do this a hundred times in half a minute. The next time is soon enough.
  }
}
