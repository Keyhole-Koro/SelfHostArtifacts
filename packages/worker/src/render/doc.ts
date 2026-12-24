/**
 * Pages written in the browser are Markdown (their entry is a .md file). They are shown and
 * edited inside the same sandbox as every other page: the renderer and the editor below are
 * served from /c/<token>/!artifact/ and load their libraries from the CDN with pinned versions
 * (and integrity hashes where the CDN serves a fixed file). The app's own pages load nothing
 * from outside.
 */
import { OPEN_LINE } from "./frame.ts";

export const DOC_PATH = "!artifact/doc.html";
export const EDITOR_PATH = "!artifact/editor.html";

/** The frame URL of a version: its entry, or the Markdown renderer for a .md entry. */
export function frameSrc(token: string, entry: string): string {
  return `/c/${token}/${entry.endsWith(".md") ? DOC_PATH : encodeURI(entry)}`;
}

const MARKED = `<script src="https://cdn.jsdelivr.net/npm/marked@18.2.1/lib/marked.umd.js" integrity="sha384-eGsnYqMR1DwKM8Hap0jzlzZulA9iLneQ1yxDuryiYhQd2xn7qVXF+6yXoP7plj95" crossorigin="anonymous"></script>`;
const PURIFY = `<script src="https://cdn.jsdelivr.net/npm/dompurify@3.4.18/dist/purify.min.js" integrity="sha384-lkArbWjiZKuE+bzKbj1vOEF7DKYBDNvgwZMCt5OH8bdRB92zpzyNska9Q/XKPHQD" crossorigin="anonymous"></script>`;
const EDITOR_CSS = `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@toast-ui/editor@3.2.3/dist/toastui-editor.css" integrity="sha384-udi9FPDSHUG6vLHzZhP8WMnN+ELzFMPWKKV1W7l5SgATWCeWCqSCbCSIHn6oCjwX" crossorigin="anonymous">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@toast-ui/editor@3.2.3/dist/theme/toastui-editor-dark.css" integrity="sha384-Ok3+liBSwABxWE//cTHVpZ2V85VPNgjNP+S5en3dpDbW0Aut8M/BBjKy2WxjJj+g" crossorigin="anonymous">`;
const CDN = "https://cdn.jsdelivr.net/npm/";
/**
 * The editor and every module it imports, each at one pinned version, with the file's integrity
 * hash. The editor's ES build imports ProseMirror by bare name. jsDelivr's `+esm` build of it
 * resolved each package's version range on its own, so the page loaded several copies of
 * prosemirror-model and prosemirror-state, `new Editor()` failed ("Adding different instances of
 * a keyed plugin") and every page fell back to plain text. An import map now resolves each name
 * to one file. tui-code-snippet is CommonJS, so its helpers come through `+esm`, which bundles
 * each one whole; the CDN makes those files, so they carry no hash.
 */
const EDITOR_MODULES: Record<string, [path: string, integrity: string]> = {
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
/** The editor as an ES module; the import map below resolves what it imports. */
export const EDITOR_MODULE = CDN + EDITOR_MODULES["@toast-ui/editor"]![0];
/** The import map of the editor page: one URL for each name, and the hashes of the fixed files. */
export const EDITOR_IMPORT_MAP = {
  imports: {
    ...Object.fromEntries(Object.entries(EDITOR_MODULES).map(([name, [path]]) => [name, CDN + path])),
    ...Object.fromEntries(SNIPPETS.map((p) => [`tui-code-snippet/${p}`, `${CDN}tui-code-snippet@2.3.3/${p}.js/+esm`])),
  },
  integrity: Object.fromEntries(Object.values(EDITOR_MODULES).map(([path, hash]) => [CDN + path, hash])),
};

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** The renderer page: `entry` relative to the token's root; `nav` adds the viewer's link script. */
export function docHtml(entry: string, nav: boolean): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="doc.css">${MARKED}${PURIFY}</head>
<body><main id="doc" data-src="../${esc(encodeURI(entry))}"><p class="loading">Loading…</p></main>
<script src="doc.js"></script>${nav ? `<script src="nav.js"></script>` : ""}</body></html>`;
}

/**
 * Fill-in fields. `{{field}}` in a Markdown page (`{{field: value}}` once filled) is a text box,
 * and the [ ] or [x] of a task list item a checkbox, for the people who may edit the page: they
 * fill them in where they read, and what they fill in is saved by itself, written into the
 * Markdown as a new version. These functions find them in the text and write values back. They run in the page
 * (DOC_JS) and in the tests, so they are plain JavaScript.
 *
 * A value is one line. `\`, `}`, `|` and backticks in it are escaped with a backslash (the `|` so that
 * a field can sit in a table cell, a backtick so that two of them never make a code span); a field the rich
 * editor saved with escaped braces (`\{\{field\}\}`) is read too. Fields in fenced code blocks and code spans
 * are left alone.
 */
export const FILL_CORE = String.raw`
const FIELD_RE = /\{\{[ \t]*field(?:[ \t]*:((?:\\.|[^\\}\n])*?))?[ \t]*\}\}|\\\{\\\{[ \t]*field(?:[ \t]*:((?:\\.|[^\\}\n])*?))?[ \t]*\\\}\\\}/g;
function fillables(md) {
  const out = [];
  let fence = "", at = 0;
  for (const line of md.split("\n")) {
    const open = /^[ \t>]*(\x60{3,}|~{3,})/.exec(line);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length && /^[ \t>]*(\x60+|~+)[ \t]*\r?$/.test(line)) fence = "";
    } else if (open) {
      fence = open[1];
    } else {
      const task = /^((?:[ \t]*>)*[ \t]*(?:[*+-]|\d{1,9}[.)])[ \t]+)\[([ xX])\](?=[ \t])/.exec(line);
      if (task) out.push({ kind: "check", start: at + task[1].length, end: at + task[1].length + 3, checked: task[2] !== " " });
      // Code spans keep their text: blanked out, at the same length, before looking for fields. A value
      // may have one in it, so it is read from the line itself.
      const bare = line.replace(/\\.|(\x60+)[^\x60]*?\1/g, (m, ticks) => (ticks ? " ".repeat(m.length) : m));
      for (const m of bare.matchAll(FIELD_RE)) {
        const from = m.index + m[0].indexOf(":") + 1, value = line.slice(from, from + (m[1] || m[2] || "").length);
        out.push({ kind: "field", start: at + m.index, end: at + m.index + m[0].length, value: value.replace(/\\(.)/g, "$1").trim() });
      }
    }
    at += line.length + 1;
  }
  return out;
}
function fieldText(value) {
  const v = String(value).replace(/[\r\n]+/g, " ").trim();
  return v ? "{{field: " + v.replace(/[\\}|\x60]/g, "\\$&") + "}}" : "{{field}}";
}
// What each place is for: its line without what is filled in, under the heading before it. The same place in
// a newer text has the same number and the same words; another item that took its number has not.
function fillSpots(md, fills) {
  const out = [];
  let heading = "", at = 0, next = 0;
  for (const line of md.split("\n")) {
    const end = at + line.length, first = next;
    let bare = "", from = at;
    for (; next < fills.length && fills[next].end <= end; next++) {
      bare += md.slice(from, fills[next].start) + (fills[next].kind === "check" ? "\ue002" : "\ue000");
      from = fills[next].end;
    }
    bare += md.slice(from, end);
    for (let i = first; i < next; i++) out.push(heading + "\n" + bare);
    if (/^ {0,3}#{1,6}[ \t]/.test(line)) heading = bare;
    at = end + 1;
  }
  return out;
}
// The Markdown with the changed places rewritten (changes: index -> text or checked); the rest as it was.
function writeFillables(md, fills, changes) {
  let out = "", at = 0;
  fills.forEach((f, i) => {
    if (!changes.has(i)) return;
    const v = changes.get(i);
    out += md.slice(at, f.start) + (f.kind === "field" ? fieldText(v) : v ? "[x]" : "[ ]");
    at = f.end;
  });
  return out + md.slice(at);
}
// The Markdown to render: each field becomes a mark the renderer leaves alone, and a mark after
// each checkbox says which one it is. key: digits that the text cannot know, so it cannot write marks.
function markFillables(md, fills, key) {
  let out = "", at = 0;
  fills.forEach((f, i) => {
    if (f.kind === "field") {
      out += md.slice(at, f.start) + "\ue000" + key + i + "\ue001";
      at = f.end;
    } else {
      out += md.slice(at, f.end + 1) + "\ue002" + key + i + "\ue003";
      at = f.end + 1;
    }
  });
  return out + md.slice(at);
}
`;

/** The fields in the rendered page, and filling them in when the viewer says this person may. */
const FILL_DOM = String.raw`
// The marks become a span with the value (a field), or lead to the checkbox before them. Returns the
// places to fill in, by index: only these elements count, whatever else the page's own HTML shows.
function placeFills(root, fills, key) {
  const mark = new RegExp("\ue000" + key + "(\\d+)\ue001|\ue002" + key + "(\\d+)\ue003");
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), found = [], places = new Map();
  while (walk.nextNode()) if (mark.test(walk.currentNode.data)) found.push(walk.currentNode);
  for (const node of found) {
    const parts = node.data.split(mark), before = node.previousSibling, out = [];
    for (let k = 0; k < parts.length; k += 3) {
      if (parts[k]) out.push(parts[k]);
      const f = parts[k + 1] === undefined ? undefined : fills[Number(parts[k + 1])];
      if (f && f.kind === "field") {
        const span = document.createElement("span");
        span.className = f.value ? "fill" : "fill empty";
        span.textContent = f.value;
        places.set(Number(parts[k + 1]), span);
        out.push(span);
      }
      // The renderer puts a task's box right before its mark. Any other box is the page's own HTML.
      if (parts[k + 2] !== undefined && k === 0 && !parts[0].trim() && before && before.matches && before.matches('input[type="checkbox"]')) places.set(Number(parts[k + 2]), before);
    }
    node.replaceWith(...out);
  }
  return places;
}
// What a text box is for, for screen readers: its row's first cell, or the text around it.
function fillLabel(el) {
  const cell = el.closest("td");
  const head = cell && cell.parentElement && cell.parentElement.cells[0];
  const text = head && head !== cell ? head.textContent : (el.closest("li, p, td, th, h1, h2, h3, h4") || el).textContent;
  return text.replace(/\s+/g, " ").trim().slice(0, 80) || "Fill in";
}
// The viewer saves what is filled in by itself: each change sends it the page's text with the
// values written in (artifact:fill-change), against the version the text came from. Once saved,
// the viewer sends back the saved text (artifact:fill-saved), with what others saved meanwhile.
// viewer: the line to it (src/render/frame.ts).
function fillIn(root, md, fills, places, viewer) {
  let on = false, version = 0;
  const fields = () => [...places].filter(([i]) => fills[i].kind === "field").map(([, box]) => box);
  const typed = (box) => box.value.replace(/[\r\n]+/g, " ").trim();
  const changes = () => {
    const out = new Map();
    for (const [i, box] of places) {
      const f = fills[i];
      if (f.kind === "field" && typed(box) !== f.value) out.set(i, box.value);
      if (f.kind === "check" && box.checked !== f.checked) out.set(i, box.checked);
    }
    return out;
  };
  // A text box grows with what is written in it. In a table it is as wide as its cell and takes
  // more lines; elsewhere it widens with the text up to the line, then takes more lines.
  const measure = document.createElement("canvas").getContext("2d");
  const fit = (box) => {
    const cs = getComputedStyle(box);
    if (!box.closest("td, th") && measure) {
      measure.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      const edge = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
      box.style.width = Math.ceil(measure.measureText(box.value).width + edge + 4) + "px";
    }
    box.style.height = "auto";
    box.style.height = box.scrollHeight + box.offsetHeight - box.clientHeight + "px";
  };
  const fitAll = () => { for (const box of fields()) fit(box); };
  // A value is one line: a line break typed or pasted becomes a space, and the caret stays put.
  const oneLine = (box) => {
    if (!/[\r\n]/.test(box.value)) return;
    const at = box.value.slice(0, box.selectionStart).replace(/\r\n|[\r\n]/g, " ").length;
    box.value = box.value.replace(/\r\n|[\r\n]/g, " ");
    box.setSelectionRange(at, at);
  };
  const tell = () => {
    const c = changes();
    viewer.postMessage({ type: "artifact:fill-change", version, count: c.size, markdown: writeFillables(md, fills, c) });
  };
  // Saved as version v with this text. A box that still shows what it had takes the saved value
  // (someone else may have filled it in); one changed since keeps its value, to be saved next.
  // When someone else changed the items themselves, a box could belong to another one by now: the
  // reader is asked to reload.
  const saved = (v, text) => {
    const next = fillables(text), was = fillSpots(md, fills), now = fillSpots(text, next);
    if (now.length !== was.length || now.some((spot, i) => spot !== was[i])) {
      viewer.postMessage({ type: "artifact:fill-stale" });
      return;
    }
    for (const [i, box] of places) {
      const was = fills[i], now = next[i];
      if (now.kind === "field" && typed(box) === was.value && box.value !== now.value) { box.value = now.value; fit(box); }
      if (now.kind === "check" && box.checked === was.checked) box.checked = now.checked;
    }
    md = text; fills = next; version = v;
    tell();
  };
  const start = (v) => {
    if (on) return;
    on = true;
    version = v;
    for (const [i, place] of places) {
      if (fills[i].kind === "check") { place.dataset.fill = ""; place.disabled = false; continue; }
      const box = document.createElement("textarea");
      box.className = "fill";
      box.rows = 1;
      box.value = place.textContent;
      box.setAttribute("aria-label", fillLabel(place));
      place.replaceWith(box);
      places.set(i, box);
    }
    fitAll();
    // The lines change with the page's width (a phone turned, the side bar opened) and once the fonts are in.
    window.addEventListener("resize", fitAll);
    if (document.fonts) document.fonts.ready.then(fitAll);
    root.addEventListener("input", (e) => {
      if (fields().includes(e.target)) { oneLine(e.target); fit(e.target); }
      tell();
    });
    root.addEventListener("change", tell);
    // Enter goes to the next box, as in a form: a value has no line breaks.
    root.addEventListener("keydown", (e) => {
      const all = fields(), at = all.indexOf(e.target), next = all[at + 1];
      if (e.key !== "Enter" || e.isComposing || at < 0) return;
      e.preventDefault();
      if (next) next.focus();
    });
  };
  viewer.onmessage = (e) => {
    const d = e.data || {};
    if (d.type === "artifact:fill-on" && Number.isInteger(d.version)) start(d.version);
    if (d.type === "artifact:fill-saved" && on && Number.isInteger(d.version) && typeof d.markdown === "string") saved(d.version, d.markdown);
  };
}
`;

export const DOC_JS = `(async () => {
${OPEN_LINE}${FILL_CORE}${FILL_DOM}
  const main = document.getElementById("doc"), viewer = openLine();
  let md;
  try { md = await (await fetch(main.dataset.src)).text(); } catch { main.textContent = "This page could not be loaded."; return; }
  if (!window.marked || !window.DOMPurify) {
    // The renderer's libraries did not load: show the Markdown as it is written.
    const pre = document.createElement("pre"); pre.className = "raw"; pre.textContent = md; main.replaceChildren(pre); return;
  }
  // A line of its own like {{children}} is a macro: a placeholder now, filled in below.
  const attr = (s) => s.replace(/[&<>"]/g, (ch) => "&#" + ch.charCodeAt(0) + ";");
  marked.use({ extensions: [{
    name: "macro",
    level: "block",
    start(src) { const m = /(^|\\n) {0,3}\\{\\{/.exec(src); return m ? m.index + m[1].length : undefined; },
    tokenizer(src) {
      const m = /^ {0,3}\\{\\{\\s*(children|toc|recent|include|label)(?:\\s+([^{}\\n]*?))?\\s*\\}\\}[ \\t]*(?:\\n+|$)/.exec(src);
      if (m) return { type: "macro", raw: m[0], name: m[1], arg: (m[2] || "").trim() };
    },
    renderer(t) { return '<div class="macro" data-macro="' + t.name + '" data-arg="' + attr(t.arg) + '"></div>\\n'; },
  }] });
  const render = (text) => DOMPurify.sanitize(marked.parse(text, { gfm: true }));
  const fills = fillables(md), key = crypto.getRandomValues(new Uint32Array(2)).join("");
  main.innerHTML = render(markFillables(md, fills, key));
  const places = placeFills(main, fills, key);
  // Headings get ids, for the table of contents and for links to a section.
  const used = new Set();
  for (const h of main.querySelectorAll("h1, h2, h3, h4")) {
    if (h.id) { used.add(h.id); continue; }
    const base = h.textContent.trim().toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "section";
    let id = base, k = 1;
    while (used.has(id)) id = base + "-" + ++k;
    used.add(id); h.id = id;
  }
  const macros = [...main.querySelectorAll("div.macro[data-macro]")];
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const note = (text) => el("p", "macro-note", text);
  let data = {};
  if (macros.some((m) => m.dataset.macro !== "toc")) {
    try { data = await (await fetch("macros.json")).json(); } catch { data = null; }
  }
  const list = (pages, dated) => {
    if (!pages) return note("This list could not be loaded.");
    if (!pages.length) return note("No pages yet.");
    const ul = el("ul", "macro-list");
    for (const p of pages) {
      const li = el("li"), a = el("a", "", p.title);
      a.href = p.href; li.append(a);
      if (dated && p.updated_at) li.append(el("span", "macro-when", " · " + new Date(p.updated_at).toLocaleDateString()));
      ul.append(li);
    }
    return ul;
  };
  for (const m of macros) {
    const name = m.dataset.macro, arg = m.dataset.arg || "";
    if (name === "toc") {
      const heads = [...main.querySelectorAll(":scope > h2, :scope > h3")];
      if (!heads.length) { m.replaceWith(note("No sections yet.")); continue; }
      const nav = el("nav", "macro-toc"), ul = el("ul");
      nav.setAttribute("aria-label", "Contents");
      for (const h of heads) { const li = el("li", h.tagName === "H3" ? "sub" : ""), a = el("a", "", h.textContent); a.href = "#" + h.id; li.append(a); ul.append(li); }
      nav.append(el("div", "macro-toc-head", "Contents"), ul);
      m.replaceWith(nav);
    } else if (data === null) m.replaceWith(note("This list could not be loaded."));
    else if (data.public) m.replaceWith(note("Not shown on a public link."));
    else if (name === "children") m.replaceWith(list(data.children || []));
    else if (name === "recent") m.replaceWith(list(data.recent || [], true));
    else if (name === "label") m.replaceWith(list((data.labels || {})[arg] || []));
    else if (name === "include") {
      const inc = (data.include || {})[arg];
      if (!inc || inc.error) { m.replaceWith(note(inc ? inc.error : "Only a page of the same project can be embedded.")); continue; }
      const box = el("section", "macro-include"), head = el("div", "macro-include-head"), a = el("a", "", inc.title), body = el("div", "macro-include-body");
      a.href = inc.href; head.append(a);
      // An embedded page shows its values; its places are not this page's to fill in.
      const incFills = fillables(inc.markdown);
      body.innerHTML = render(markFillables(inc.markdown, incFills, key));
      placeFills(body, incFills, key);
      // Macros in the embedded page are not expanded.
      for (const x of body.querySelectorAll("div.macro")) x.remove();
      box.append(head, body);
      m.replaceWith(box);
    } else m.remove();
  }
  for (const a of main.querySelectorAll("a[href]")) {
    let url; try { url = new URL(a.getAttribute("href"), location.href); } catch { continue; }
    if (url.host !== location.host) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
  }
  const h = main.querySelector("h1"); if (h && !document.title) document.title = h.textContent;
  // A link to a section (#its-id) came in before the section existed: go there now.
  if (location.hash) {
    let target = null;
    try { target = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch {}
    if (target) target.scrollIntoView();
  }
  // The viewer says when this person may fill in the fields (artifact:fill-on).
  fillIn(main, md, fills, places, viewer);
  // Rendered: the viewer can now mark the passages that have comments.
  if (window.parent !== window) window.parent.postMessage({ type: "artifact:ready", token: location.pathname.split("/")[2] }, "*");
})();
`;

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
input[type=checkbox][data-fill]:not(:disabled) { width: 1.1em; height: 1.1em; cursor: pointer; accent-color: var(--accent); }
li:has(> input[type=checkbox]:first-child), li:has(> p:first-child > input[type=checkbox]:first-child) { list-style: none; }
li > input[type=checkbox]:first-child, li > p:first-child > input[type=checkbox]:first-child { margin: 0 0.4em 0 -1.3em; vertical-align: -0.1em; }
`;

/** The editor page, inside the sandbox; the viewer's edit page asks it for the Markdown to save. */
export function editorHtml(entry: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><script type="importmap">${JSON.stringify(EDITOR_IMPORT_MAP)}</script>${EDITOR_CSS}
<style>html, body { margin: 0; height: 100%; } #ed { height: 100%; } #plain { box-sizing: border-box; width: 100%; height: 100%; border: 0; padding: 20px; font: 15px/1.6 ui-monospace, monospace; resize: none; outline: none; }
@media (prefers-color-scheme: dark) { html, #plain { background: #1c1c1b; color: #ecebe8; } }</style></head>
<body><div id="ed" data-src="../${esc(encodeURI(entry))}"></div><script type="module" src="editor.js"></script></body></html>`;
}

export const EDITOR_JS = `${OPEN_LINE}const host = document.getElementById("ed");
const initial = await (await fetch(host.dataset.src)).text();
let read, insert, set, link;
try {
  const load = import(${JSON.stringify(EDITOR_MODULE)});
  const { default: Editor } = await Promise.race([load, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 15000))]);
  const ed = new Editor({
    el: host, height: "100%", initialEditType: "wysiwyg", previewStyle: "vertical", initialValue: initial,
    usageStatistics: false, autofocus: false, theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  });
  read = () => ed.getMarkdown();
  insert = (text) => ed.insertText(text);
  // A link to another page is a real link in both modes; inserting "[title](url)" as text would be escaped in WYSIWYG.
  link = (href, text) => ed.exec("addLink", { linkUrl: href, linkText: text });
  // A merge with conflict marks is shown as Markdown, where the marks are plain lines.
  set = (md, mode) => { if (mode === "markdown" && ed.isWysiwygMode()) ed.changeMode("markdown", true); ed.setMarkdown(md, false); };
  // A link in the preview opens in a tab: here it would take the editor's place, and the text with it.
  // One to a section of this text does nothing: a tab would open a second editor, which saves nothing, and
  // a step in the history here would let Back open this one again with the text it began with.
  host.addEventListener("click", (e) => {
    const a = e.target.closest(".toastui-editor-md-preview a[href]");
    if (!a) return;
    if (a.getAttribute("href").startsWith("#")) e.preventDefault();
    else a.target = "_blank";
  }, true);
} catch (e) {
  // Without the editor's library, the Markdown is edited as text; the console says why.
  console.warn("The editor did not start, so the page is edited as text:", e);
  const area = document.createElement("textarea");
  area.id = "plain"; area.value = initial; area.spellcheck = true;
  host.replaceWith(area);
  read = () => area.value;
  insert = (text) => { area.setRangeText(text, area.selectionStart, area.selectionEnd, "end"); area.focus(); };
  link = (href, text) => insert("[" + text.replace(/[\\[\\]]/g, "") + "](" + href + ")");
  set = (md) => { area.value = md; };
}
// The editor writes Markdown its own way, and without the last line break. A text that nobody changed is given
// back as it came, and a changed one with that line break: the merge would take it for a change at the end.
let came = initial, shown = read();
const get = () => {
  const now = read();
  return now === shown ? came : came.endsWith("\\n") && !now.endsWith("\\n") ? now + "\\n" : now;
};
const page = openLine();
page.onmessage = (e) => {
  const d = e.data || {};
  if (d.type === "artifact:get") page.postMessage({ type: "artifact:markdown", markdown: get() });
  if (d.type === "artifact:insert" && typeof d.text === "string") insert(d.text);
  if (d.type === "artifact:link" && typeof d.href === "string" && typeof d.text === "string") link(d.href, d.text);
  if (d.type === "artifact:set" && typeof d.markdown === "string") { set(d.markdown, d.mode); came = d.markdown; shown = read(); }
};
`;

/** The ids of the pages on `host` that Markdown links to: [text](/a/<id>) or a full URL. */
export function markdownLinks(md: string, origin: string): string[] {
  const host = new URL(origin).host;
  const out = new Set<string>();
  for (const m of md.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|<(https?:\/\/[^>\s]+)>/g)) {
    let url: URL;
    try {
      url = new URL(m[1] ?? m[2]!, origin);
    } catch {
      continue;
    }
    const id = /^\/a\/([0-9a-z]{16})(?:\/|$)/.exec(url.pathname)?.[1];
    if (id && url.host === host) out.add(id);
  }
  return [...out].slice(0, 1000);
}
