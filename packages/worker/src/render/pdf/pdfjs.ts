/**
 * PDF.js, from the CDN in one version: its address, the modules with the hash of each file, and what we use of them. The
 * addresses are written in full, for the script that imports the modules has them as they stand here.
 */
export const PDFJS_VERSION = "6.5.438";

/** It also has what PDF.js loads by itself: character maps, fonts, colour profiles, and what decodes pictures. */
export const PDFJS_FOLDER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/";

export const PDFJS_MODULES = {
  lib: {
    url: "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.min.mjs",
    integrity: "sha384-6MTG6VynDVMfHzijur0VKc9BdrA6HaXHZd+pK6iGWh2acDj3CibR0CRwHizMoy1N",
  },
  worker: {
    url: "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs",
    integrity: "sha384-/+r9qqXFj/8aZJ0d2yiuf6sqAR9T1UyN6NdZoI8cMvzccicdUNx62wDS8JsPedce",
  },
  viewer: {
    url: "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/web/pdf_viewer.mjs",
    integrity: "sha384-mnZsIAGNFZVM6o+aIdzdfDxSpkN1MLDNC80BB46rC+78yWQRVMSlGwWfdVZLyZg5",
  },
};

/** The module `lib`. */
export interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  AnnotationMode: { ENABLE: number };
  PasswordResponses: { INCORRECT_PASSWORD: number };
  getDocument(options: object): {
    promise: Promise<object>;
    onPassword: (answer: (password: string) => void, reason: number) => void;
  };
}

/** The module `viewer`, which shows the pages of a document. */
export interface PdfJsViewer {
  EventBus: new () => EventBus;
  LinkTarget: { BLANK: number };
  PDFLinkService: new (
    options: object,
  ) => { setViewer(viewer: Pages): void; setDocument(document: object, base: null): void };
  PDFFindController: new (options: object) => object;
  PDFViewer: new (options: object) => Pages;
}

export interface Pages {
  /** 0 until the document is there. */
  readonly pagesCount: number;
  currentPageNumber: number;
  currentScaleValue: string;
  increaseScale(): void;
  decreaseScale(): void;
  setDocument(document: object): void;
}

export interface EventBus {
  on(name: "pagesinit", heard: () => void): void;
  on(name: "pagechanging", heard: (event: { pageNumber: number }) => void): void;
  on(
    name: "updatefindmatchescount" | "updatefindcontrolstate",
    heard: (event: { matchesCount?: { current: number; total: number } }) => void,
  ): void;
  dispatch(name: "find", event: object): void;
}
