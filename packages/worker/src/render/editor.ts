/**
 * The editor for a page that is written in Markdown: editor.html, in the same sandbox as the page itself. The screen
 * around it (pages/screens/edit.tsx) saves the text. Its script is editor/editor.browser.ts.
 */
import { attribute } from "./attribute.ts";

export const EDITOR_PATH = "!artifact/editor.html";

const CDN = "https://cdn.jsdelivr.net/npm/";

/**
 * The editor and every module that it imports, each in one version, with the hash of the file. It imports ProseMirror by
 * bare names. jsDelivr's `+esm` build of it chose the version of each package by itself, so the page had several copies
 * of prosemirror-model and prosemirror-state, `new Editor()` failed ("Adding different instances of a keyed plugin"), and
 * every page was edited as plain text. With an import map, each name leads to one file.
 */
const MODULES: Record<string, [path: string, integrity: string]> = {
  "@toast-ui/editor": [
    "@toast-ui/editor@3.2.3/dist/esm/index.js",
    "sha384-fmGfbO8bslq+UcmnQKYe4+S9ltmhZsOFo4A9HcRmyXjCu+yRw1BrAiFvj+o7WxJp",
  ],
  "prosemirror-commands": [
    "prosemirror-commands@1.7.2/dist/index.js",
    "sha384-WebZiHVQT3V134moJOj3RBmYQEmf/nTvDwlLe+4SMjTSLg30TbpMNxfgw7y+oMTg",
  ],
  "prosemirror-history": [
    "prosemirror-history@1.5.1/dist/index.js",
    "sha384-fYpLJu9tKsDJ8EYSRnU265TGKh8ysJ/Hn2grj0i5pecB6N3Ziim1vtLdo2O60Iza",
  ],
  "prosemirror-inputrules": [
    "prosemirror-inputrules@1.6.0/dist/index.js",
    "sha384-2RzFKwjUlU/bf3lVJparyOjZ/d7u392LOfAdmsMw9FASD3ZCRCheoXzlJFOWE4P2",
  ],
  "prosemirror-keymap": [
    "prosemirror-keymap@1.2.3/dist/index.js",
    "sha384-rfyXBcNoHYaCnrpEaiyyu7/e2Zpicn4D7GlttYfENnWXlFjSNUI+x/610x0xaLal",
  ],
  "prosemirror-model": [
    "prosemirror-model@1.25.13/dist/index.js",
    "sha384-OKp9FE6oUMJqB1uk9Qte0Ub4qyQXDf+JnrhC1NQQ6J15OsXzQx7hW8vv/YaodBes",
  ],
  "prosemirror-state": [
    "prosemirror-state@1.4.4/dist/index.js",
    "sha384-sGbbDHjJrJ3k8SOiST4Ad/TtnreH2RjXL8kYCcCidEC6DbYXEIqwxk1qBbuUY3sy",
  ],
  "prosemirror-transform": [
    "prosemirror-transform@1.12.7/dist/index.js",
    "sha384-5rzP99Mlbh5f433k1SW/NerqlsCu5e4PsTRacZgdyGGQudtd7XyJcEoHbrFMuine",
  ],
  "prosemirror-view": [
    "prosemirror-view@1.42.9/dist/index.js",
    "sha384-r86Sb1HfRxSA3gwSeY5SlSrDRlez8nSZYqXItjaqJbahLGNk7F1B+/juXIxC3+k6",
  ],
  orderedmap: [
    "orderedmap@2.1.1/dist/index.js",
    "sha384-G209vaEmWD5iC9b133nVzSWW8OJcuyarMOZEL2osz2YmnI5cnMQsVHodxrVHRfHt",
  ],
  "rope-sequence": [
    "rope-sequence@1.3.4/dist/index.js",
    "sha384-uGPtH2VcWU9jpn++Aw+qXuPPWyQ0hrhhL+66a24Xxf2mugsv+krWgWXbAlxz8yor",
  ],
  "w3c-keyname": [
    "w3c-keyname@2.2.8/index.js",
    "sha384-1cLRGZ765v2w2cWNAbTW6QL/LIGcZsXoCv5mK85ze5/6X/PpExFxU1WvvzqSzr09",
  ],
};
/**
 * Helpers of the editor. The file above has them in it by now and asks for none of these. They are CommonJS, so they
 * would come through `+esm`, which bundles each one whole; the CDN makes such a file itself, so there is no hash for it.
 */
const SNIPPETS = [
  "array/inArray",
  "collection/forEach",
  "collection/forEachArray",
  "collection/forEachOwnProperties",
  "collection/toArray",
  "request/imagePing",
  "tricks/debounce",
  "tricks/throttle",
  "type/isExisty",
];
const IMPORT_MAP = {
  imports: {
    ...Object.fromEntries(Object.entries(MODULES).map(([name, [path]]) => [name, CDN + path])),
    ...Object.fromEntries(
      SNIPPETS.map((it) => [`tui-code-snippet/${it}`, `${CDN}tui-code-snippet@2.3.3/${it}.js/+esm`]),
    ),
  },
  integrity: Object.fromEntries(Object.values(MODULES).map(([path, hash]) => [CDN + path, hash])),
};

const STYLES = `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@toast-ui/editor@3.2.3/dist/toastui-editor.css" integrity="sha384-udi9FPDSHUG6vLHzZhP8WMnN+ELzFMPWKKV1W7l5SgATWCeWCqSCbCSIHn6oCjwX" crossorigin="anonymous">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@toast-ui/editor@3.2.3/dist/theme/toastui-editor-dark.css" integrity="sha384-Ok3+liBSwABxWE//cTHVpZ2V85VPNgjNP+S5en3dpDbW0Aut8M/BBjKy2WxjJj+g" crossorigin="anonymous">`;

/** For the page whose text is in the file `entry`. */
export function editorHtml(entry: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><script type="importmap">${JSON.stringify(IMPORT_MAP)}</script>${STYLES}
<style>html, body { margin: 0; height: 100%; } #ed { height: 100%; } #plain { box-sizing: border-box; width: 100%; height: 100%; border: 0; padding: 20px; font: 15px/1.6 ui-monospace, monospace; resize: none; outline: none; }
@media (prefers-color-scheme: dark) { html, #plain { background: #1c1c1b; color: #ecebe8; } }</style></head>
<body><div id="ed" data-src="../${attribute(encodeURI(entry))}"></div><script type="module" src="editor.js"></script></body></html>`;
}
