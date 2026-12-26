/**
 * What an HTML page becomes while somebody changes its files: preview.html, in the same sandbox as the page itself. The
 * screen around it (pages/screens/edit-code.ts) sends the texts, and the script here shows them (preview/preview.browser.ts).
 */
import { html, raw } from "../ui/html.ts";
import type { Lang } from "../ui/lang.ts";
import { frameDocument } from "./document.ts";

export const PREVIEW_PATH = "!artifact/preview.html";

/** Where it shows nothing, one sees the sheet that it is on. */
const STYLE = `:root { color-scheme: light dark; }
html, body { height: 100%; margin: 0; }
iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }`;

/** `title`: what the reader hears of the frames. */
export const previewHtml = (lang: Lang, title: string): string =>
  frameDocument({
    lang,
    title,
    head: html`<style>${raw(STYLE)}</style>`,
    body: html`<script src="preview.js"></script>`,
  });
