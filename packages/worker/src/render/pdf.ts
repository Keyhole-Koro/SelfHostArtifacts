/**
 * The screen that shows a PDF file of a page with PDF.js: /c/<token>/!artifact/pdf.html#file=plans/sails.pdf. A link to
 * a PDF opens it in a paper beside the page, or in a tab of its own. Its script is pdf/pdf.browser.ts.
 *
 * It runs in the same sandbox as the page itself, so a PDF made to attack PDF.js can do no more than the page's own
 * scripts can. PDF.js comes from the CDN in one version, each module with its hash (pdf/pdfjs.ts).
 *
 * PDF.js's worker runs on the screen's own thread. A worker cannot start from an opaque origin in Chrome, and in a
 * browser where it can, its module would load without the check of its hash.
 */
import { attributes, html, raw } from "../ui/html.ts";
import { type Icon, icon } from "../ui/icons.ts";
import { jsonInScript } from "../ui/inline.ts";
import type { Lang } from "../ui/lang.ts";
import { frameDocument, styleFrom } from "./document.ts";
import { PDFJS_MODULES, PDFJS_STYLE } from "./pdf/pdfjs.ts";
import { PDF_WORDS } from "./pdf/words.ts";

const HASHES = {
  imports: {},
  integrity: Object.fromEntries(Object.values(PDFJS_MODULES).map(({ url, integrity }) => [url, integrity])),
};

/** The same for every PDF: which one to show comes after the "#". */
export function pdfHtml(lang: Lang): string {
  const t = PDF_WORDS[lang];
  const tool = (id: string, sign: Icon, says: string, more = {}) =>
    html`<button type="button" id="${id}" class="tool" title="${says}" aria-label="${says}"${attributes(more)}>${icon(sign, 20)}</button>`;
  return frameDocument({
    lang,
    title: "PDF",
    head: html`<script type="importmap">${raw(jsonInScript(HASHES))}</script>${styleFrom(PDFJS_STYLE)}<link rel="stylesheet" href="pdf.css">`,
    body: html`<header>
<span id="pages" aria-live="polite"></span>
<form id="find" role="search"><label class="find">${icon("find", 18)}<input id="query" type="search" placeholder="${t.find}" aria-label="${t.findHere}" autocomplete="off" enterkeyhint="search"></label><span id="count" aria-live="polite"></span>${tool("prev", "up", t.previous)}${tool("next", "down", t.next)}</form>
<span class="tools">${tool("zoom-out", "minus", t.zoomOut)}${tool("fit", "width", t.fit, { "aria-pressed": "true" })}${tool("zoom-in", "plus", t.zoomIn)}${tool("save", "download", t.save, { hidden: true })}</span>
</header>
<div id="container" role="main" tabindex="0"><div id="viewer" class="pdfViewer"></div></div>
<p id="status" role="status">${t.loading}</p>
<form id="password" hidden><label for="secret">${t.password}</label><input id="secret" type="password" autocomplete="off"><button class="btn go">${t.open}</button></form>
<script src="pdf.js"></script>`,
  });
}
