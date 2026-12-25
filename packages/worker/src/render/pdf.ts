/**
 * The page that shows a PDF file of an artifact with PDF.js: /c/<token>/!artifact/pdf.html#file=plans/sails.pdf. The
 * viewer opens it in a paper when a link in the artifact points to a PDF. Its script is pdf/pdf.browser.ts.
 *
 * It runs in the same sandbox as the artifact itself, so a PDF made to attack PDF.js can do no more than the artifact's
 * own scripts can. PDF.js comes from the CDN in one version, each module with its hash (see pdf/pdfjs.ts).
 *
 * PDF.js's worker runs on the page's own thread. A worker cannot start from an opaque origin in Chrome, and in a browser
 * where it can, its module would load without the check of its hash.
 */
import { TOKENS } from "../ui/layout.tsx";
import { PDFJS_FOLDER, PDFJS_MODULES } from "./pdf/pdfjs.ts";

// For test/paper.test.ts.
export { default as PDF_JS } from "./pdf/pdf.browser.ts?script";
export { PDFJS_MODULES, PDFJS_VERSION } from "./pdf/pdfjs.ts";

/** What this page may fetch besides the artifact's files: what PDF.js loads by itself, from its one folder only. */
export const PDF_CONNECT = [PDFJS_FOLDER];

export const PDF_PATH = "!artifact/pdf.html";

/** The same for every PDF: which one to show comes after the "#". */
export function pdfHtml(): string {
  const map = {
    imports: {},
    integrity: Object.fromEntries(Object.values(PDFJS_MODULES).map(({ url, integrity }) => [url, integrity])),
  };
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PDF</title>
<script type="importmap">${JSON.stringify(map)}</script>
<link rel="stylesheet" href="${PDFJS_FOLDER}web/pdf_viewer.css" integrity="sha384-hluVn3jZnyK+DEGuU61LpUJcRa7k2hZ7tWlgu4f+7F0gitQhLUAAjOWkDqLNRCrP" crossorigin="anonymous">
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

/** What `pdfFileOf` in links.ts says, as a text: it goes with the script of the papers, ui/paper-client.ts. */
export const PDF_FILE_CORE = String.raw`function pdfFileOf(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return "";
  if (value[0] === "/" || value[0] === "!" || /[\\?#\u0000-\u001f]/.test(value) || !/\.pdf$/i.test(value)) return "";
  if (value.split("/").some((part) => part === "" || part === "." || part === "..")) return "";
  return value;
}`;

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
