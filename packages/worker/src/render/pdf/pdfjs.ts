/**
 * PDF.js, from the CDN in one version: its address, the modules with the hash of each file, and what we use of them. The
 * addresses are written in full, for the script that imports the modules has them as they stand here.
 *
 * It is the build for older browsers. The other one uses what browsers have learned within the last year.
 */

/** It also has what PDF.js loads by itself: character maps, fonts, colour profiles, and what decodes pictures. */
export const PDFJS_FOLDER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/";

export const PDFJS_MODULES = {
  lib: {
    url: "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs",
    integrity: "sha384-8Nzt4NtLKsO5Ksqwrdc+JzLh0297H8590bi0lcBPKcMRxReio/DNZsRsiBMZydqe",
  },
  worker: {
    url: "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.min.mjs",
    integrity: "sha384-h2OX4gf3I6e1sZFfB/7wpAKzqaygzUba1e7GWT5x1gZqWrNDRIrSERQHlEFPSfu+",
  },
  viewer: {
    url: "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/web/pdf_viewer.mjs",
    integrity: "sha384-ERMyhDGHCfyzFAbklIRO4n+24s4k46tLmyhYN2LPwiPN8poJIsSeqOcTVPbxwlMC",
  },
};

/** For the pages, and what is selected or found in them */
export const PDFJS_STYLE = {
  url: "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/web/pdf_viewer.css",
  integrity: "sha384-hluVn3jZnyK+DEGuU61LpUJcRa7k2hZ7tWlgu4f+7F0gitQhLUAAjOWkDqLNRCrP",
};

/** The module `lib`. */
export interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  AnnotationMode: { ENABLE: number };
  PasswordResponses: { INCORRECT_PASSWORD: number };
  getDocument(options: object): {
    promise: Promise<PdfDocument>;
    onPassword: (answer: (password: string) => void, reason: number) => void;
  };
}

export interface PdfDocument {
  /** The file as it came. */
  getData(): Promise<Uint8Array<ArrayBuffer>>;
}

/** The module `viewer`, which shows the pages of a document. */
export interface PdfJsViewer {
  EventBus: new () => EventBus;
  LinkTarget: { BLANK: number };
  PDFLinkService: new (options: object) => LinkService;
  PDFFindController: new (options: object) => object;
  PDFViewer: new (options: object) => Pages;
}

export interface LinkService {
  setViewer(viewer: Pages): void;
  setDocument(document: PdfDocument, base: null): void;
  /** Goes where an address of a PDF says behind its "#", without the "#": "page=12&zoom=150,0,640". */
  setHash(hash: string): void;
}

export interface Pages {
  /** 0 until the document is there. */
  readonly pagesCount: number;
  currentPageNumber: number;
  /** How large the pages are drawn: 1 is their own size. */
  readonly currentScale: number;
  /** The same, or a way to choose it, such as "page-width". */
  currentScaleValue: string;
  /**
   * Draws them larger or smaller: by so many `steps` of a tenth, or `scaleFactor` times as large. The point `origin` of
   * the window stays where it is, and with a `drawingDelay` the pages are stretched for so many ms before they are
   * drawn anew.
   */
  updateScale(change: { steps?: number; scaleFactor?: number; origin?: [number, number]; drawingDelay?: number }): void;
  setDocument(document: PdfDocument): void;
}

export interface EventBus {
  on(name: "pagesinit", heard: () => void): void;
  /** With `presetValue` the size was chosen by a name, such as "page-width". */
  on(name: "scalechanging", heard: (event: { presetValue?: string }) => void): void;
  /** Other pages are in sight, or the same at another size: `pdfOpenParams` is "#page=12&zoom=150,0,640". */
  on(name: "updateviewarea", heard: (event: { location?: { pdfOpenParams: string } }) => void): void;
  on(name: "pagechanging", heard: (event: { pageNumber: number }) => void): void;
  on(
    name: "updatefindmatchescount" | "updatefindcontrolstate",
    heard: (event: { matchesCount?: { current: number; total: number } }) => void,
  ): void;
  dispatch(name: "find", event: object): void;
}
