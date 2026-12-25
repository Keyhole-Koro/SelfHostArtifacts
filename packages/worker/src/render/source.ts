/**
 * The editor for a page that is written in HTML: source.html, in the same sandbox as the page itself. The screen around
 * it (pages/screens/edit-source.tsx) saves the files. Its script is source/source.browser.ts.
 */
import type { VersionFile } from "@artifact/shared";
import { attribute } from "./attribute.ts";

export const SOURCE_PATH = "!artifact/source.html";
/** Before a file's path: its very bytes, for the editor. */
export const RAW_PREFIX = "!artifact/raw/";
export const MAX_SOURCE_BYTES = 1_000_000;
const EDITABLE = /\.(html?|css|m?js|json|svg|txt|md|csv|xml|ya?ml)$/i;

/** The files of a version that can be changed as text: the entry first, then by path. */
export function editableFiles(files: Record<string, VersionFile>, entry: string): string[] {
  const all = Object.entries(files)
    .filter(([path, file]) => EDITABLE.test(path) && file.size <= MAX_SOURCE_BYTES)
    .map(([path]) => path)
    .sort();
  return all.includes(entry) ? [entry, ...all.filter((p) => p !== entry)] : all;
}

/** A file of CodeMirror 5, for an element that loads it. Without CodeMirror a plain text box does. */
const codeMirror = (file: string, hash: string): string =>
  `"https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.21/${file}" integrity="${hash}" crossorigin="anonymous" referrerpolicy="no-referrer"`;

/** For a page with these files that can be changed. `entry` is its first one. */
export function sourceHtml(files: string[], entry: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href=${codeMirror("codemirror.min.css", "sha512-yAvYFCgl0jKssk1XXo079Ec7sVXfN3OIotWiUP7zTrHhcRxMgRnEFjYhesnBZSfYPkd3sX7BmVTaWQLXvITMnQ==")}>
<link rel="stylesheet" href=${codeMirror("theme/material-darker.min.css", "sha512-V9I4urh8HJtkmwDe5gEz/YGraX/rjM60xeDxXp8qV16GVWnFJQsGjDmjYgpzPrjlgnudQg0UxR/Tr3DK92hrWQ==")}>
<script src=${codeMirror("codemirror.min.js", "sha512-2GhuAIxcoXqN+nBSa8DZSpChVQNliC1wHHgTE6BEkISu+0+3ywUEF5RJrmWyD67Kxm6XjJkULfpU8hdzLMuFhA==")}></script>
<script src=${codeMirror("mode/xml/xml.min.js", "sha512-AKfonnPRVxSiXGdFWIGewu1j9vgthX1dhL6Q24j/M+YQpxL+ukmwIBmoeVvjY5+UmxBXBCoCXhi2f4EhJvCwkw==")}></script>
<script src=${codeMirror("mode/javascript/javascript.min.js", "sha512-k1xN8Ok3EjJVqkyue+rrYB9WJi34a101SAdtjJGS4sM0ZSFTb7IBseqeCL4OcKzmQRmtrKIYqVROZYIpHXc3Mg==")}></script>
<script src=${codeMirror("mode/css/css.min.js", "sha512-MGm8eF2KK4SjMCaW47o79+MO+UnM0x6wG236/AZ9LcOiB+a5BSSeYFKIEj1/Typ4FjFS0fX7teop2/TEMUnNxw==")}></script>
<script src=${codeMirror("mode/htmlmixed/htmlmixed.min.js", "sha512-8j7xRMYjyMMpQ8lyYEDe+JEQRwFZrGgtSTd22BhjAOQ1aRJjxaskQFjzCVrwagO1lV79RZu1E22Zm9tBmqRJTg==")}></script>
<style>
html, body { margin: 0; height: 100%; }
body { font: 14px/1.5 system-ui, sans-serif; color: #1a1a19; background: #fff; }
#panes { display: flex; height: 100%; }
#code { flex: 1; min-width: 0; height: 100%; overflow: hidden; }
#preview { flex: 1; min-width: 0; height: 100%; border: 0; border-left: 1px solid #e4e3df; background: #fff; display: none; }
#panes[data-preview=on] #preview { display: block; }
.CodeMirror { height: 100%; font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
textarea.plain { box-sizing: border-box; width: 100%; height: 100%; border: 0; padding: 16px; font: 13px/1.55 ui-monospace, monospace; resize: none; outline: none; tab-size: 2; }
#note { position: fixed; left: 12px; bottom: 12px; margin: 0; padding: 6px 10px; border-radius: 6px; background: #fdecea; color: #a1281e; }
@media (max-width: 760px) { #panes { flex-direction: column; } #preview { border-left: 0; border-top: 1px solid #e4e3df; } }
@media (prefers-color-scheme: dark) { body, textarea.plain { color: #ecebe8; background: #1c1c1b; } #preview { border-color: #3a3a38; } }
</style></head>
<body data-files="${attribute(JSON.stringify(files))}" data-entry="${attribute(entry)}">
<div id="panes" data-preview="off"><div id="code"></div><iframe id="preview" sandbox="allow-scripts allow-popups allow-forms" title="Preview"></iframe></div>
<p id="note" hidden></p>
<script src="source.js"></script></body></html>`;
}
