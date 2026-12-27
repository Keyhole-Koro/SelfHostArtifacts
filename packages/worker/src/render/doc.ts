/**
 * How a page is shown that is written in Markdown, which is one whose first file is a .md file: doc.html, a page of ours
 * in the same sandbox as every other page. Its script is doc/doc.browser.ts. The libraries that it needs come from the
 * CDN, each in one version, with the hash of the file. The pages outside the sandbox load nothing from elsewhere.
 */
import { html } from "../ui/html.ts";
import type { Lang } from "../ui/lang.ts";
import doc from "./doc/doc.browser.ts?script";
import { DOC_WORDS } from "./doc/words.ts";
import { frameDocument, type Library, scriptFrom } from "./document.ts";
import { formerHosts } from "./nav.ts";

export const DOC_PATH = "!artifact/doc.html";

/** What the frame shows a version at: its first file, or our page for one in Markdown. */
export function frameSrc(token: string, entry: string): string {
  return `/c/${token}/${entry.endsWith(".md") ? DOC_PATH : encodeURI(entry)}`;
}

export const MARKED: Library = {
  url: "https://cdn.jsdelivr.net/npm/marked@18.2.1/lib/marked.umd.js",
  integrity: "sha384-eGsnYqMR1DwKM8Hap0jzlzZulA9iLneQ1yxDuryiYhQd2xn7qVXF+6yXoP7plj95",
};
const PURIFY: Library = {
  url: "https://cdn.jsdelivr.net/npm/dompurify@3.4.18/dist/purify.min.js",
  integrity: "sha384-lkArbWjiZKuE+bzKbj1vOEF7DKYBDNvgwZMCt5OH8bdRB92zpzyNska9Q/XKPHQD",
};

/** Its script, which knows where the site was before. */
export const docJs = (origins: readonly string[]): string => `(() => {\n${formerHosts(origins)}\n${doc}})();\n`;

/** For the text in the file `entry`, to a reader who speaks `lang`. */
export const docHtml = (entry: string, lang: Lang): string =>
  frameDocument({
    lang,
    head: html`<link rel="stylesheet" href="doc.css">${scriptFrom(MARKED)}${scriptFrom(PURIFY)}`,
    body: html`<main id="doc" class="md doc" data-src="../${encodeURI(entry)}" aria-busy="true"><p class="macro-note">${DOC_WORDS[lang].loading}</p></main>
<script src="doc.js"></script><script src="nav.js"></script>`,
  });
