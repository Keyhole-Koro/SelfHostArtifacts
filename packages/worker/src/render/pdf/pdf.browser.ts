/**
 * Shows a PDF file of a page (pdf.html, which ../pdf.ts makes). The address says which one, and at which page to open
 * it: pdf.html#file=plans/sails.pdf&page=3. PDF.js draws it; here are the bar above it and all that is said about it.
 * How large it is drawn is in zoom.browser.ts, and where the reader is in it in place.browser.ts.
 */
import { find } from "../../ui/dom.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { hear, tell } from "../frame/line.browser.ts";
import { tellOfTouches } from "../frame/touch.browser.ts";
import { inAddress, type PdfPlace, pdfFileOf, pdfPlaceIn } from "../links.ts";
import { type EventBus, PDFJS_FOLDER, PDFJS_MODULES, type PdfDocument, type PdfJs, type PdfJsViewer } from "./pdfjs.ts";
import { arriveAt, goTo, keepPlace } from "./place.browser.ts";
import { PDF_WORDS } from "./words.ts";
import { letZoom } from "./zoom.browser.ts";

const t = PDF_WORDS[document.documentElement.lang as Lang];
const container = find("#container");
const query = find<HTMLInputElement>("#query");
const passwordForm = find<HTMLFormElement>("#password");
const password = find<HTMLInputElement>("#secret");

void start();

/** The file that the address names behind its "#". */
function fileIn(hash: string): string | undefined {
  return pdfFileOf(new URLSearchParams(hash.slice(1)).get("file"));
}

async function start(): Promise<void> {
  const file = fileIn(location.hash);
  if (!file) return say(t.notOfPage);
  document.title = file.slice(file.lastIndexOf("/") + 1);
  /** The place at which it opens: the one that the address names, or one that the screen has named since. */
  let asked = pdfPlaceIn(location.hash);
  /** Shows a place in the PDF, as soon as there is something that shows it. */
  let show: ((place: PdfPlace) => void) | undefined;
  // Whoever changes what comes after the "#" asks for another place in the PDF, or for another PDF.
  window.addEventListener("hashchange", () => {
    if (show && fileIn(location.hash) === file) show(pdfPlaceIn(location.hash));
    else location.reload();
  });
  tellOfTouches();
  document.addEventListener("keydown", heedKey);
  // A link to another page of the file that this paper shows.
  hear("artifact:hash", ({ hash }) => {
    const place = typeof hash === "string" ? pdfPlaceIn(hash) : {};
    if (!place.page) return;
    if (show) show(place);
    else asked = place;
  });
  tell({ type: "artifact:here" });

  let modules: Modules;
  try {
    modules = await loadPdfJs();
  } catch (error) {
    console.error(error);
    return say(t.noViewer);
  }
  const shown = prepare(modules, file, asked);
  show = shown.goTo;
  try {
    const pdf = await load(modules.lib, `../${inAddress(file)}`);
    shown.open(pdf);
    say("");
    // A paper has a button for this in its own bar.
    if (window.parent === window) letSave(pdf);
  } catch (error) {
    console.error(error);
    say(whyNot(error, file));
  }
  passwordForm.hidden = true;
}

/** Puts a line in the place of the pages; an empty one takes it away. */
function say(words: string): void {
  const status = find("#status");
  status.textContent = words;
  status.hidden = !words;
}

/** The keys that scroll. On a button the space bar presses that. */
const SCROLLS = ["PageDown", "PageUp", "End", "Home", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", " "];

/**
 * Escape closes the paper even while this frame has the keys, and Ctrl+F (Cmd+F) finds words in the PDF. A key that
 * scrolls is for the pages wherever the reader has pressed last, as long as nothing is typed: only what has the keys
 * is scrolled by them, and when the PDF has just opened that is nothing at all.
 */
function heedKey(e: KeyboardEvent): void {
  const { activeElement: has } = document;
  const typing = has === query || has === password;
  if (e.key === "Escape" && !e.defaultPrevented && !typing) tell({ type: "artifact:key", key: "Escape" });
  const alone = !e.ctrlKey && !e.metaKey && !e.altKey;
  const scrolls = alone && !typing && SCROLLS.includes(e.key) && !(e.key === " " && has?.matches("button"));
  if (scrolls && !container.contains(has)) container.focus({ preventScroll: true });
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f") {
    e.preventDefault();
    query.focus();
    query.select();
  }
}

interface Modules {
  lib: PdfJs;
  viewer: PdfJsViewer;
}

async function loadPdfJs(): Promise<Modules> {
  const lib: PdfJs = await import(PDFJS_MODULES.lib.url);
  await import(PDFJS_MODULES.worker.url); // sets globalThis.pdfjsWorker, which PDF.js then runs on this thread
  lib.GlobalWorkerOptions.workerSrc = PDFJS_MODULES.worker.url;
  return { lib, viewer: await import(PDFJS_MODULES.viewer.url) };
}

/** What shows the PDF. */
interface Shown {
  open(pdf: PdfDocument): void;
  goTo(place: PdfPlace): void;
}

/**
 * Makes the place for the pages of `file`, and the bar for them. They open at `first`, or at the place that was asked for
 * last before there were pages.
 */
function prepare({ lib, viewer }: Modules, file: string, first: PdfPlace): Shown {
  let isThere = false;
  const eventBus = new viewer.EventBus();
  const linkService = new viewer.PDFLinkService({
    eventBus,
    externalLinkTarget: viewer.LinkTarget.BLANK,
    externalLinkRel: "noopener noreferrer nofollow",
  });
  const pages = new viewer.PDFViewer({
    container,
    viewer: find("#viewer"),
    eventBus,
    linkService,
    findController: new viewer.PDFFindController({ eventBus, linkService }),
    textLayerMode: 1,
    annotationMode: lib.AnnotationMode.ENABLE,
  });
  linkService.setViewer(pages);
  const fitWidth = letZoom(pages, eventBus);
  letSearch(eventBus);
  keepPlace(file, eventBus);

  const number = find("#pages");
  const showNumber = (page: number) => {
    number.textContent = pages.pagesCount ? `${page} / ${pages.pagesCount}` : "";
  };
  eventBus.on("pagechanging", ({ pageNumber }) => showNumber(pageNumber));
  // Only from here on are there pages: setDocument() makes them a moment later.
  eventBus.on("pagesinit", () => {
    fitWidth();
    isThere = true;
    arriveAt(first, pages, linkService);
    showNumber(pages.currentPageNumber);
  });
  return {
    open(pdf) {
      pages.setDocument(pdf);
      linkService.setDocument(pdf, null);
    },
    goTo(place) {
      if (isThere) goTo(place, pages, linkService);
      else first = place;
    },
  };
}

/** Finds words as they are typed. Enter goes to the next place that has them, Shift+Enter to the one before. */
function letSearch(eventBus: EventBus): void {
  const count = find("#count");
  function search(where: "from here" | "next" | "previous"): void {
    eventBus.dispatch("find", {
      source: window,
      type: where === "from here" ? "" : "again",
      query: query.value,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: where === "previous",
      matchDiacritics: false,
    });
    if (!query.value) count.textContent = "";
  }
  const showCount = ({ matchesCount }: { matchesCount?: { current: number; total: number } }) => {
    const found = matchesCount?.total ? `${matchesCount.current} / ${matchesCount.total}` : "0";
    count.textContent = query.value ? found : "";
  };
  eventBus.on("updatefindmatchescount", showCount);
  eventBus.on("updatefindcontrolstate", showCount);
  query.addEventListener("input", () => search("from here"));
  find("#find").addEventListener("submit", (e) => {
    e.preventDefault();
    search("next");
  });
  find("#next").addEventListener("click", () => search("next"));
  find("#prev").addEventListener("click", () => search("previous"));
  query.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.shiftKey) {
      e.preventDefault();
      search("previous");
    }
    if (e.key === "Escape") {
      e.preventDefault();
      query.value = "";
      search("from here");
      container.focus();
    }
  });
}

/** A link to the file itself would open it here, where not every browser shows one. */
function letSave(pdf: PdfDocument): void {
  const button = find("#save");
  button.hidden = false;
  button.addEventListener("click", async () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([await pdf.getData()], { type: "application/pdf" }));
    link.download = document.title;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000); // when the browser surely has it
  });
}

/** Loads the document. One with a password asks for it here, and asks again while it is wrong. */
function load(lib: PdfJs, url: string): Promise<PdfDocument> {
  const task = lib.getDocument({
    url,
    cMapUrl: `${PDFJS_FOLDER}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${PDFJS_FOLDER}standard_fonts/`,
    wasmUrl: `${PDFJS_FOLDER}wasm/`,
    iccUrl: `${PDFJS_FOLDER}iccs/`,
    enableXfa: false,
  });
  task.onPassword = (answer, reason) => {
    const wrong = reason === lib.PasswordResponses.INCORRECT_PASSWORD;
    find("#password label").textContent = wrong ? t.wrongPassword : t.password;
    say("");
    passwordForm.hidden = false;
    password.value = "";
    password.focus();
    passwordForm.onsubmit = (e) => {
      e.preventDefault();
      passwordForm.hidden = true;
      say(t.opening);
      answer(password.value);
    };
  };
  return task.promise;
}

/** PDF.js names what went wrong. */
function whyNot(error: unknown, file: string): string {
  const { name, missing, status } = error as { name?: string; missing?: boolean; status?: number };
  if (name === "ResponseException" && (missing || status === 404)) return t.noFile(file);
  return name === "InvalidPDFException" ? t.damaged : t.notOpened;
}
