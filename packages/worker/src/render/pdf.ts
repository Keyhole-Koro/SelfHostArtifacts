import { TOKENS } from "../ui/layout.tsx";

/**
 * The PDF screen: a page of our own at /c/:token/!artifact/pdf.html#file=<path>, beside every
 * artifact's files, that shows one of its PDF files with PDF.js. The viewer opens it in the paper
 * beside the page (see ui/paper-client.ts) when a link in the page points to a PDF.
 *
 * It runs in the same opaque-origin sandbox as the page, so a PDF made to attack PDF.js can do no
 * more than the page's own scripts can. PDF.js comes from jsDelivr at one pinned version, each
 * module with its integrity hash, as the Markdown editor's modules do (see doc.ts).
 *
 * PDF.js's worker runs on the page's own thread. A worker cannot start from an opaque origin in
 * Chrome, and in a browser where it can, its module would load without the integrity check. The
 * character maps, fonts, colour profiles and image decoders PDF.js fetches come from the same
 * pinned folder, which the CSP of this page alone allows (PDF_CONNECT).
 */
export const PDFJS_VERSION = "6.5.438";
const PDFJS = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/`;

/** The modules of PDF.js the screen imports, in order, each with the integrity hash of that exact file. */
export const PDFJS_MODULES = {
  lib: {
    url: `${PDFJS}build/pdf.min.mjs`,
    integrity: "sha384-6MTG6VynDVMfHzijur0VKc9BdrA6HaXHZd+pK6iGWh2acDj3CibR0CRwHizMoy1N",
  },
  worker: {
    url: `${PDFJS}build/pdf.worker.min.mjs`,
    integrity: "sha384-/+r9qqXFj/8aZJ0d2yiuf6sqAR9T1UyN6NdZoI8cMvzccicdUNx62wDS8JsPedce",
  },
  viewer: {
    url: `${PDFJS}web/pdf_viewer.mjs`,
    integrity: "sha384-mnZsIAGNFZVM6o+aIdzdfDxSpkN1MLDNC80BB46rC+78yWQRVMSlGwWfdVZLyZg5",
  },
} as const;
const VIEWER_CSS = {
  url: `${PDFJS}web/pdf_viewer.css`,
  integrity: "sha384-hluVn3jZnyK+DEGuU61LpUJcRa7k2hZ7tWlgu4f+7F0gitQhLUAAjOWkDqLNRCrP",
};

/** What the PDF screen may fetch besides the artifact's own files: PDF.js's data, from its pinned folder only. */
export const PDF_CONNECT = [PDFJS];

export const PDF_PATH = "!artifact/pdf.html"; // "!" cannot start a published file's name (see NAV_PATH)
export const PDF_JS_PATH = "!artifact/pdf.js";
export const PDF_CSS_PATH = "!artifact/pdf.css";

/** The screen's HTML. The file to show comes in the #fragment, so this page is the same for every PDF. */
export function pdfHtml(): string {
  const map = {
    imports: {},
    integrity: Object.fromEntries(Object.values(PDFJS_MODULES).map((m) => [m.url, m.integrity])),
  };
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PDF</title>
<script type="importmap">${JSON.stringify(map)}</script>
<link rel="stylesheet" href="${VIEWER_CSS.url}" integrity="${VIEWER_CSS.integrity}" crossorigin="anonymous">
<link rel="stylesheet" href="pdf.css">
</head><body>
<div class="bar">
  <span id="pages" class="pages" aria-live="polite"></span>
  <form id="find" class="find" role="search"><input id="query" type="search" placeholder="Find" aria-label="Find in this PDF" autocomplete="off" enterkeyhint="search"><span id="count" class="count" aria-live="polite"></span><button type="button" id="prev" title="Previous match" aria-label="Previous match">&#8593;</button><button type="submit" id="next" title="Next match" aria-label="Next match">&#8595;</button></form>
  <span class="zoom"><button type="button" id="zoom-out" title="Zoom out" aria-label="Zoom out">&#8722;</button><button type="button" id="fit" title="Fit to the width" aria-pressed="true">Fit</button><button type="button" id="zoom-in" title="Zoom in" aria-label="Zoom in">+</button></span>
</div>
<div id="container" class="container" tabindex="0"><div id="viewer" class="pdfViewer"></div></div>
<p id="status" class="status" role="status">Loading&#8230;</p>
<form id="password" class="password" hidden><label for="secret" id="secret-label">This PDF needs a password.</label><input id="secret" type="password" autocomplete="off"><button type="submit">Open</button></form>
<script src="pdf.js"></script>
</body></html>`;
}

/**
 * Which file of the artifact a #file= names: a relative path to a .pdf that stays in the artifact.
 * Shared by the PDF screen and the paper in the viewer (see ui/paper-client.ts), so both refuse the same.
 */
export const PDF_FILE_CORE = String.raw`function pdfFileOf(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return "";
  if (value[0] === "/" || value[0] === "!" || /[\\?#\u0000-\u001f]/.test(value) || !/\.pdf$/i.test(value)) return "";
  if (value.split("/").some((part) => part === "" || part === "." || part === "..")) return "";
  return value;
}`;

/**
 * The screen's script. A classic script, so the import map above applies to the modules it
 * imports; no template literals in it, so this file can hold it as String.raw.
 */
export const PDF_JS = String.raw`(async () => {
  ${PDF_FILE_CORE}
  const M = ${JSON.stringify({ lib: PDFJS_MODULES.lib.url, worker: PDFJS_MODULES.worker.url, viewer: PDFJS_MODULES.viewer.url })};
  const DATA = ${JSON.stringify(PDFJS)};
  const $ = (id) => document.getElementById(id);
  const status = $("status");
  const say = (text, error) => {
    status.textContent = text || "";
    status.hidden = !text;
    status.classList.toggle("error", !!error);
  };
  const params = new URLSearchParams(location.hash.slice(1));
  const file = pdfFileOf(params.get("file") || "");
  if (!file) return say("This is not a PDF of this page.", true);
  // The page a link asked for (report.pdf#page=12), once the pages exist.
  const firstPage = Math.floor(Number(params.get("page"))) || 0;
  // The token is the first part of the path: /c/<token>/<the artifact's files>.
  const base = location.pathname.split("/").slice(0, 3).join("/") + "/";
  const url = base + file.split("/").map(encodeURIComponent).join("/");
  document.title = file.slice(file.lastIndexOf("/") + 1);
  // The paper shows another PDF by changing only the #fragment: start again with that one.
  window.addEventListener("hashchange", () => location.reload());

  // The viewer gives more room to the paper the reader touches (paper-in-paper's layout): told when
  // the pointer is let go, so the paper does not move under a click.
  let touched = 0;
  const touch = () => {
    const now = Date.now();
    if (now - touched < 400) return;
    touched = now;
    parent.postMessage({ type: "artifact:touch" }, "*");
  };
  document.addEventListener("pointerup", touch, true);
  document.addEventListener("keydown", touch, true);

  // Escape closes the paper even while this frame has the keys; Ctrl+F (Cmd+F) finds in the PDF.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.defaultPrevented && document.activeElement !== $("query") && document.activeElement !== $("secret")) {
      parent.postMessage({ type: "artifact:paper-key", key: "Escape" }, "*");
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "f" || e.key === "F")) {
      e.preventDefault();
      $("query").focus();
      $("query").select();
    }
  });

  let lib, V;
  try {
    lib = await import(M.lib);
    await import(M.worker); // sets globalThis.pdfjsWorker, which PDF.js then runs on this thread
    lib.GlobalWorkerOptions.workerSrc = M.worker;
    V = await import(M.viewer);
  } catch (e) {
    console.error(e);
    return say("PDF.js did not load. Check the connection, then open the PDF again.", true);
  }

  const container = $("container");
  const eventBus = new V.EventBus();
  const linkService = new V.PDFLinkService({ eventBus, externalLinkTarget: V.LinkTarget.BLANK, externalLinkRel: "noopener noreferrer nofollow" });
  const findController = new V.PDFFindController({ eventBus, linkService });
  const viewer = new V.PDFViewer({ container, viewer: $("viewer"), eventBus, linkService, findController, textLayerMode: 1, annotationMode: lib.AnnotationMode.ENABLE });
  linkService.setViewer(viewer);

  // Pages fit the width of the paper until the reader zooms; they fit again as the paper changes size.
  let fit = true;
  const fitWidth = () => {
    fit = true;
    $("fit").setAttribute("aria-pressed", "true");
    if (viewer.pagesCount) viewer.currentScaleValue = "page-width";
  };
  const zoom = (more) => {
    fit = false;
    $("fit").setAttribute("aria-pressed", "false");
    if (more) viewer.increaseScale(); else viewer.decreaseScale();
  };
  new ResizeObserver(() => { if (fit && viewer.pagesCount) viewer.currentScaleValue = "page-width"; }).observe(container);
  $("fit").addEventListener("click", fitWidth);
  $("zoom-in").addEventListener("click", () => zoom(true));
  $("zoom-out").addEventListener("click", () => zoom(false));
  const showPage = (n) => { $("pages").textContent = viewer.pagesCount ? n + " / " + viewer.pagesCount : ""; };
  eventBus.on("pagechanging", (e) => showPage(e.pageNumber));
  // The pages exist only from here on: setDocument makes them a moment later.
  eventBus.on("pagesinit", () => {
    fitWidth();
    if (firstPage > 1 && firstPage <= viewer.pagesCount) viewer.currentPageNumber = firstPage;
    showPage(viewer.currentPageNumber || 1);
  });

  // Find: as you type, Enter for the next match, Shift+Enter or the up arrow for the one before.
  const query = $("query"), count = $("count");
  const find = (again, previous) => {
    eventBus.dispatch("find", { source: window, type: again ? "again" : "", query: query.value, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: !!previous, matchDiacritics: false });
    if (!query.value) count.textContent = "";
  };
  const showCount = (m) => { count.textContent = query.value ? (m && m.total ? m.current + " / " + m.total : "0") : ""; };
  eventBus.on("updatefindmatchescount", (e) => showCount(e.matchesCount));
  eventBus.on("updatefindcontrolstate", (e) => showCount(e.matchesCount));
  query.addEventListener("input", () => find(false, false));
  $("find").addEventListener("submit", (e) => { e.preventDefault(); find(true, false); });
  $("prev").addEventListener("click", () => find(true, true));
  query.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); find(true, true); }
    if (e.key === "Escape") { e.preventDefault(); query.value = ""; find(false, false); container.focus(); }
  });

  const task = lib.getDocument({
    url,
    cMapUrl: DATA + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: DATA + "standard_fonts/",
    wasmUrl: DATA + "wasm/",
    iccUrl: DATA + "iccs/",
    enableXfa: false,
  });
  // A PDF with a password asks for it here; a wrong one asks again.
  task.onPassword = (answer, reason) => {
    const form = $("password");
    $("secret-label").textContent = reason === lib.PasswordResponses.INCORRECT_PASSWORD ? "That password is not right. Try again." : "This PDF needs a password.";
    say("");
    form.hidden = false;
    $("secret").value = "";
    $("secret").focus();
    form.onsubmit = (e) => {
      e.preventDefault();
      form.hidden = true;
      say("Opening…");
      answer($("secret").value);
    };
  };
  try {
    const doc = await task.promise;
    $("password").hidden = true;
    viewer.setDocument(doc);
    linkService.setDocument(doc, null);
    say("");
  } catch (e) {
    console.error(e);
    $("password").hidden = true;
    const name = e && e.name;
    if (name === "ResponseException" && (e.missing || e.status === 404)) say("This page has no file " + file + ".", true);
    else if (name === "InvalidPDFException") say("This file is not a PDF, or it is damaged.", true);
    else say("This PDF could not be opened.", true);
  }
})();
`;

export const PDF_CSS = `${TOKENS}
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
html, body { height: 100%; }
body { margin: 0; overflow: hidden; background: var(--surface-2); color: var(--text); font: 400 var(--text-sm)/1.5 var(--font-sans); }
.bar { position: absolute; top: 0; left: 0; right: 0; height: 40px; display: flex; align-items: center; gap: var(--space-3); padding: 0 var(--space-3); background: var(--surface); border-bottom: 1px solid var(--border); }
.pages { flex: 1; min-width: 0; color: var(--text-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
.bar button { font: inherit; min-width: 28px; height: 28px; padding: 0 var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); cursor: pointer; }
.bar button:hover { background: var(--surface-2); }
.bar button[aria-pressed="true"] { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
.find { display: flex; align-items: center; gap: var(--space-1); margin: 0; }
.find input { width: 9em; height: 28px; font: inherit; padding: 0 var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg); color: var(--text); }
.count { min-width: 3.5em; text-align: right; color: var(--text-2); font-variant-numeric: tabular-nums; }
.zoom { display: flex; gap: var(--space-1); }
.container { position: absolute; top: 40px; left: 0; right: 0; bottom: 0; overflow: auto; outline: none; }
.status { position: absolute; top: 64px; left: var(--space-4); right: var(--space-4); margin: 0 auto; max-width: 32em; text-align: center; color: var(--text-2); }
.status.error { color: var(--negative); }
.password { position: absolute; top: 64px; left: var(--space-4); right: var(--space-4); margin: 0 auto; max-width: 24em; display: grid; gap: var(--space-2); padding: var(--space-4); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); }
.password input { font: inherit; padding: 6px var(--space-2); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg); color: var(--text); }
.password button { justify-self: start; font: inherit; padding: 5px var(--space-4); border: 1px solid var(--accent); border-radius: var(--radius-sm); background: var(--accent); color: var(--accent-text); font-weight: 600; cursor: pointer; }
@media (max-width: 480px) {
  .bar { gap: var(--space-2); padding: 0 var(--space-2); }
  .find input { width: 6em; }
  .count { min-width: 0; }
}
`;
