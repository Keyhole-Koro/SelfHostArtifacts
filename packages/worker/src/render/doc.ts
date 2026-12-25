/**
 * How a page is shown that is written in Markdown, which is one whose first file is a .md file: doc.html, a page of ours
 * in the same sandbox as every other page. Its script is doc/doc.browser.ts. The libraries that it needs come from the
 * CDN, each in one version, with the hash of the file. The pages outside the sandbox load nothing from elsewhere.
 */
import { attribute } from "./attribute.ts";

export const DOC_PATH = "!artifact/doc.html";

/** What the frame shows a version at: its first file, or our page for one in Markdown. */
export function frameSrc(token: string, entry: string): string {
  return `/c/${token}/${entry.endsWith(".md") ? DOC_PATH : encodeURI(entry)}`;
}

const MARKED = `<script src="https://cdn.jsdelivr.net/npm/marked@18.2.1/lib/marked.umd.js" integrity="sha384-eGsnYqMR1DwKM8Hap0jzlzZulA9iLneQ1yxDuryiYhQd2xn7qVXF+6yXoP7plj95" crossorigin="anonymous"></script>`;
const PURIFY = `<script src="https://cdn.jsdelivr.net/npm/dompurify@3.4.18/dist/purify.min.js" integrity="sha384-lkArbWjiZKuE+bzKbj1vOEF7DKYBDNvgwZMCt5OH8bdRB92zpzyNska9Q/XKPHQD" crossorigin="anonymous"></script>`;

/** For the text in the file `entry`. `nav` says whether nav.js comes with it, as in the viewer. */
export function docHtml(entry: string, nav: boolean): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="doc.css">${MARKED}${PURIFY}</head>
<body><main id="doc" data-src="../${attribute(encodeURI(entry))}"><p class="loading">Loading…</p></main>
<script src="doc.js"></script>${nav ? `<script src="nav.js"></script>` : ""}</body></html>`;
}

export const DOC_CSS = `
:root { color-scheme: light dark; --text: #1a1a19; --text-2: #5f5e5a; --bg: #ffffff; --surface-2: #f1f1ef; --border: #e4e3df; --accent: #2f5bd3; }
@media (prefers-color-scheme: dark) { :root { --text: #ecebe8; --text-2: #a9a8a3; --bg: #1c1c1b; --surface-2: #262625; --border: #3a3a38; --accent: #7c9dff; } }
html { background: var(--bg); color: var(--text); }
body { margin: 0; font: 400 16px/1.7 system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", sans-serif; }
main { max-width: 760px; margin: 0 auto; padding: 40px 24px 80px; }
h1, h2, h3, h4 { line-height: 1.3; margin: 1.6em 0 0.5em; } h1 { font-size: 30px; margin-top: 0; } h2 { font-size: 22px; } h3 { font-size: 18px; }
a { color: var(--accent); }
code { font: 0.9em ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: var(--surface-2); padding: 1px 4px; border-radius: 4px; }
pre { background: var(--surface-2); padding: 12px 14px; border-radius: 8px; overflow: auto; } pre code { background: none; padding: 0; }
pre.raw { white-space: pre-wrap; font: 14px/1.6 ui-monospace, monospace; }
blockquote { margin: 0; padding: 0 16px; border-left: 3px solid var(--border); color: var(--text-2); }
table { border-collapse: collapse; display: block; max-width: 100%; overflow-x: auto; } th, td { border: 1px solid var(--border); padding: 6px 10px; overflow-wrap: anywhere; }
img { max-width: 100%; }
hr { border: 0; border-top: 1px solid var(--border); }
.loading { color: var(--text-2); }
mark.artifact-comment { background: color-mix(in srgb, #f5c400 35%, transparent); color: inherit; cursor: pointer; border-radius: 2px; }
.macro-note { color: var(--text-2); font-style: italic; }
.macro-list { padding-left: 1.3em; }
.macro-when { color: var(--text-2); font-size: 0.9em; }
.macro-toc { background: var(--surface-2); border-radius: 8px; padding: 10px 18px; margin: 1em 0; }
.macro-toc-head { font-size: 0.8em; font-weight: 600; color: var(--text-2); text-transform: uppercase; letter-spacing: 0.04em; }
.macro-toc ul { list-style: none; margin: 4px 0 0; padding: 0; }
.macro-toc li.sub { padding-left: 1.2em; }
.macro-include { border: 1px solid var(--border); border-radius: 8px; margin: 1.2em 0; }
.macro-include-head { font-size: 0.85em; padding: 6px 14px; border-bottom: 1px solid var(--border); background: var(--surface-2); border-radius: 8px 8px 0 0; }
.macro-include-body { padding: 0 16px; }
.macro-include-body h1 { font-size: 22px; margin-top: 0.8em; }
.fill { display: inline-block; min-width: 6em; padding: 0 6px; background: var(--surface-2); border-bottom: 1px solid var(--text-2); border-radius: 4px 4px 0 0; }
.fill.empty { min-width: 8em; min-height: 1.4em; vertical-align: text-bottom; }
textarea.fill { font: inherit; color: inherit; display: inline-block; width: 16em; min-width: min(16em, 100%); max-width: 100%; box-sizing: border-box; margin: 0; padding: 2px 8px; background: var(--bg); border: 1px solid var(--border); border-bottom-color: var(--text-2); border-radius: 6px; resize: none; overflow: hidden; vertical-align: middle; }
textarea.fill:focus { outline: 2px solid var(--accent); outline-offset: 1px; border-color: var(--accent); }
td textarea.fill, th textarea.fill { width: 100%; min-width: 8em; }
li:has(> input[type=checkbox]:first-child), li:has(> p:first-child > input[type=checkbox]:first-child) { list-style: none; }
li > input[type=checkbox]:first-child, li > p:first-child > input[type=checkbox]:first-child { width: 1rem; height: 1rem; margin: 0 0.4rem 0 -1.4rem; vertical-align: -0.125em; }
input[type=checkbox][data-fill]:not(:disabled) { position: relative; cursor: pointer; accent-color: var(--accent); }
input[type=checkbox][data-fill]:not(:disabled)::after { content: ""; position: absolute; inset: -5px -8px; }
@media (pointer: coarse) {
  li:has(> input[type=checkbox]:first-child) { padding-block: 5px; }
  input[type=checkbox][data-fill]:not(:disabled)::after { inset: -10px -14px; }
}
`;
