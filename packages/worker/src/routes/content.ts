import { type Context, Hono } from "hono";
import type { AppEnv } from "../app-env.ts";
import { contentHeaders, readContentToken } from "../content.ts";
import { getArtifact, getVersion } from "../db/artifacts.ts";
import { setPages } from "../db/sets.ts";
import { RAN_OUT } from "../frame.ts";
import { blobKey } from "./api.ts";
import { shareActive } from "../share.ts";
import { DOC_CSS, DOC_JS, DOC_PATH, EDITOR_JS, EDITOR_PATH, docHtml, editorHtml } from "../doc.ts";
import { MACROS_PATH, macroData, type MacroData } from "../macros.ts";
import { PDF_CONNECT, PDF_CSS, PDF_CSS_PATH, PDF_FILE_CORE, PDF_JS, PDF_JS_PATH, PDF_PATH, pdfHtml } from "../pdf.ts";
import { RAW_PREFIX, SOURCE_JS, SOURCE_JS_PATH, SOURCE_PATH, editableFiles, sourceHtml } from "../source.ts";
import type { Role } from "../app-env.ts";

/**
 * Serves an artifact's files at /c/:token/<path>. The token (from the viewer page) says which
 * artifact and version; relative URLs in the page resolve under the same token, so no cookie
 * is involved. Every response carries the CSP sandbox, so the page runs in an opaque origin
 * even when opened outside the viewer's iframe.
 */
export const content = new Hono<AppEnv>();

/**
 * Served beside every page opened in the viewer, and loaded from the end of its HTML. A click on a
 * link to another artifact on this host asks the viewer (the parent frame) to go there, since
 * the sandbox does not let the page navigate the viewer itself. The viewer checks the path. The
 * page's #fragment and the viewer's go together, so a link can open the page at a place in it.
 * On a page opened in a tab of its own, or through a public link, it does nothing.
 *
 * A page published in a set (POST /api/v1/sets) holds the other pages' files too, and PAGES says which of
 * its files are another page's: a link to one of those opens that page, not the file in this frame.
 *
 * A link to one of the page's own PDFs asks the viewer to show it in the paper beside the page (see
 * ui/paper-client.ts), whatever its target, unless it has a download attribute: a PDF opened in this
 * sandbox, or in a tab of its own under our CSP, is not shown by every browser.
 *
 * A link to another page or to one of the page's PDFs can also be carried out to the viewer with a
 * mouse or a pen: past a few pixels the link captures the pointer, so its moves keep coming here even
 * over the viewer or the paper, and each is sent on (artifact:carry, -move, -drop, -cancel). The
 * viewer opens the link in the paper where it is let go. The browser's own dragging of these links
 * is off, and the click that ends a carry is not a click.
 */
export const NAV_PATH = "!artifact/nav.js"; // "!" cannot start a published file's name, so no page can clash with it

/**
 * Which of the page's own PDFs a link opens, or "": a .pdf under this page's token (see PDF_FILE_CORE
 * in pdf.ts); and the page its #page= asks for, or 0. Functions in nav.js; here so the tests can run them.
 */
export const PDF_LINK_CORE = String.raw`function pdfOfLink(url, host, base) {
  if (url.host !== host || url.pathname.slice(0, base.length) !== base) return "";
  let file = "";
  try { file = decodeURIComponent(url.pathname.slice(base.length)); } catch { return ""; }
  return pdfFileOf(file);
}
function pdfPageOf(url) {
  const n = Number(new URLSearchParams(url.hash.slice(1)).get("page"));
  return Number.isInteger(n) && n > 0 && n < 100000 ? n : 0;
}`;
const NAV_JS = `(() => {
  if (window.parent === window) return;
  const PAGES = __PAGES__;
  // /c/<token>/ from this script's address: a page with paths of its own may have changed location by now.
  const base = new URL(document.currentScript.src).pathname.split("/").slice(0, 3).join("/") + "/";
  ${PDF_FILE_CORE}
  ${PDF_LINK_CORE}
  document.addEventListener("click", (e) => {
    const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!a.hasAttribute("download")) {
      let link = null;
      try { link = new URL(a.getAttribute("href"), document.baseURI); } catch {}
      const pdf = link ? pdfOfLink(link, location.host, base) : "";
      if (pdf) {
        e.preventDefault();
        window.parent.postMessage({ type: "artifact:paper", file: pdf, page: pdfPageOf(link) }, "*");
        return;
      }
    }
    if (a.target && a.target !== "_self") return;
    let url;
    try { url = new URL(a.getAttribute("href"), document.baseURI); } catch { return; }
    if (url.host === location.host && url.pathname.startsWith(base)) {
      let file = "";
      try { file = decodeURIComponent(url.pathname.slice(base.length)); } catch {}
      if (Object.prototype.hasOwnProperty.call(PAGES, file)) {
        e.preventDefault();
        window.parent.postMessage({ type: "artifact:navigate", path: "/a/" + PAGES[file] + url.hash }, "*");
        return;
      }
    }
    if (url.host !== location.host || !/^\\/a\\/[0-9a-z]{16}(\\/v\\/[0-9]+)?\\/?$/.test(url.pathname)) return;
    e.preventDefault();
    window.parent.postMessage({ type: "artifact:navigate", path: url.pathname + url.hash }, "*");
  });
  // Carrying a link out to the viewer (see above).
  const itemOf = (a) => {
    let url;
    try { url = new URL(a.getAttribute("href"), document.baseURI); } catch { return null; }
    const label = (a.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 80);
    const pdf = pdfOfLink(url, location.host, base);
    if (pdf) return { pdf, page: pdfPageOf(url), label };
    if (url.host !== location.host) return null;
    if (url.pathname.startsWith(base)) {
      let file = "";
      try { file = decodeURIComponent(url.pathname.slice(base.length)); } catch {}
      return Object.prototype.hasOwnProperty.call(PAGES, file) ? { page: PAGES[file], hash: url.hash, label } : null;
    }
    const m = /^\\/a\\/([0-9a-z]{16})(?:\\/v\\/([1-9][0-9]{0,8}))?\\/?$/.exec(url.pathname);
    return m ? { page: m[1], version: m[2] ? Number(m[2]) : 0, hash: url.hash, label } : null;
  };
  const linkOf = (e) => (e.target instanceof Element ? e.target.closest("a[href]") : null);
  // carryOff: the viewer says there is nothing to carry to (a narrow screen); lastPointer: the
  // browser's own dragging stays for a finger, which carries nothing.
  let carry = null, carried = false, carryOff = false, lastPointer = "";
  document.addEventListener("dragstart", (e) => {
    const a = linkOf(e);
    if (a && !carryOff && lastPointer !== "touch" && itemOf(a)) e.preventDefault();
  });
  // The viewer gives more room to the paper the reader touches (paper-in-paper's layout): told when
  // the pointer is let go, so the paper does not move under a click.
  let touched = 0;
  const touch = () => {
    const now = Date.now();
    if (now - touched < 400) return;
    touched = now;
    window.parent.postMessage({ type: "artifact:touch" }, "*");
  };
  document.addEventListener("keydown", touch, true);
  document.addEventListener("pointerup", touch, true);
  document.addEventListener("pointerdown", (e) => {
    carry = null;
    carried = false;
    lastPointer = e.pointerType;
    if (carryOff || e.button !== 0 || e.pointerType === "touch" || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = linkOf(e);
    const item = a && itemOf(a);
    if (item) carry = { a, item, id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
  });
  document.addEventListener("pointermove", (e) => {
    if (!carry || e.pointerId !== carry.id) return;
    if (!carry.on) {
      if (Math.abs(e.clientX - carry.x) + Math.abs(e.clientY - carry.y) < 8) return;
      carry.on = true;
      try { carry.a.setPointerCapture(e.pointerId); } catch {}
      window.parent.postMessage({ type: "artifact:carry", item: carry.item, x: e.clientX, y: e.clientY }, "*");
      return;
    }
    window.parent.postMessage({ type: "artifact:carry-move", x: e.clientX, y: e.clientY }, "*");
  });
  const letGo = (e, dropped) => {
    if (!carry || e.pointerId !== carry.id) return;
    const was = carry;
    carry = null;
    if (!was.on) return;
    carried = true;
    setTimeout(() => { carried = false; }, 0);
    try { was.a.releasePointerCapture(e.pointerId); } catch {}
    window.parent.postMessage({ type: dropped ? "artifact:carry-drop" : "artifact:carry-cancel", x: e.clientX, y: e.clientY }, "*");
  };
  document.addEventListener("pointerup", (e) => letGo(e, true));
  document.addEventListener("pointercancel", (e) => letGo(e, false));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !carry || !carry.on) return;
    const was = carry;
    carry = null;
    carried = true;
    try { was.a.releasePointerCapture(was.id); } catch {}
    window.parent.postMessage({ type: "artifact:carry-cancel" }, "*");
  });
  window.addEventListener("click", (e) => {
    if (!carried) return;
    carried = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  // The page's #fragment shows in the viewer's address bar, so a link to the viewer, or reloading
  // it, opens the page at the same place; one typed there comes in below. history.replaceState
  // fires no event, so the fragment is also checked every second.
  let hash = location.hash;
  const sendHash = () => {
    if (location.hash !== hash) { hash = location.hash; window.parent.postMessage({ type: "artifact:hash", hash }, "*"); }
  };
  window.addEventListener("hashchange", sendHash);
  setInterval(sendHash, 1000);
  // Comments: the selected passage goes to the viewer, and passages that have comments are marked.
  let last = "";
  const report = () => {
    const text = String(window.getSelection() || "").replace(/\\s+/g, " ").trim().slice(0, 500);
    if (text !== last) { last = text; window.parent.postMessage({ type: "artifact:selection", text }, "*"); }
  };
  document.addEventListener("mouseup", () => setTimeout(report, 0));
  document.addEventListener("keyup", report);
  const style = document.createElement("style");
  style.textContent = "mark.artifact-comment{background:rgba(245,196,0,.35);color:inherit;cursor:pointer;border-radius:2px}mark.artifact-comment.on{background:rgba(245,196,0,.7)}";
  document.head.append(style);
  function mark(id, quote) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement && n.parentElement.closest("script,style,mark.artifact-comment")) continue;
      const at = n.data.indexOf(quote);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(n, at); range.setEnd(n, at + quote.length);
      const m = document.createElement("mark");
      m.className = "artifact-comment"; m.dataset.comment = id;
      m.addEventListener("click", (e) => { e.stopPropagation(); window.parent.postMessage({ type: "artifact:comment", id }, "*"); });
      range.surroundContents(m);
      return true;
    }
    return false;
  }
  // Takes a mark away. Marking split the page's text in three (before, marked, after): they are joined in the first
  // again, which is the page's own, so a passage that reaches across the place of an old mark is found like any other.
  function unmark(m) {
    const before = m.previousSibling, inner = m.firstChild, after = m.nextSibling;
    const text = (n) => n !== null && n.nodeType === 3;
    if (!text(before) || !text(inner) || m.childNodes.length !== 1) { m.replaceWith(...m.childNodes); return; }
    before.data += inner.data + (text(after) ? after.data : "");
    if (text(after)) after.remove();
    m.remove();
  }
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent) return;
    const d = e.data || {};
    if (d.type === "artifact:highlight" && Array.isArray(d.quotes)) {
      for (const m of document.querySelectorAll("mark.artifact-comment")) unmark(m);
      for (const q of d.quotes) if (q && typeof q.id === "string" && typeof q.text === "string" && q.text) mark(q.id, q.text);
    }
    if (d.type === "artifact:focus") {
      for (const m of document.querySelectorAll("mark.artifact-comment")) m.classList.toggle("on", m.dataset.comment === d.id);
      const m = document.querySelector('mark.artifact-comment[data-comment="' + String(d.id).replace(/[^0-9a-z]/g, "") + '"]');
      if (m) m.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    // The comments changed while this page stayed open: it says once more which page it is, and is told the passages again.
    if (d.type === "artifact:ready?") ready();
    if (d.type === "artifact:carry-off") carryOff = d.off === true;
    if (d.type === "artifact:hash" && typeof d.hash === "string" && d.hash !== location.hash) {
      // A move within this document (an empty fragment still needs its "#"), never a reload.
      const url = new URL(location.href);
      url.hash = d.hash;
      hash = url.hash;
      location.replace(url.hash ? url.href : url.href + "#");
    }
  });
  // The token says that this is the page the viewer opened: it tells no other what people commented on.
  const ready = () => window.parent.postMessage({ type: "artifact:ready", token: base.split("/")[2] }, "*");
  if (document.readyState === "complete") ready(); else window.addEventListener("load", ready);
})();
`;

/** nav.js for a page; `pages` maps the files of the other pages of its set to their ids. */
function navJs(pages: Record<string, string>): string {
  return NAV_JS.replace("__PAGES__", JSON.stringify(pages).replace(/</g, "\\u003c"));
}

/** The bytes of `body`, then `tail`. */
function withTail(body: ReadableStream<Uint8Array>, tail: Uint8Array): ReadableStream<Uint8Array> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>({
    flush(controller) {
      controller.enqueue(tail);
    },
  });
  void body.pipeTo(writable);
  return readable;
}

function plain(c: Context<AppEnv>, status: number, text: string) {
  const headers = contentHeaders(c.get("config").origin, "text/plain; charset=utf-8", []);
  return new Response(text, { status, headers });
}

/** An address that has run out, or never was one. In a frame it also tells the page around it, which knows the one that is good now. */
function ranOut(c: Context<AppEnv>) {
  const text = "This link has expired. Reopen the artifact from its page.";
  if (c.req.header("sec-fetch-dest") !== "iframe") return plain(c, 403, text);
  const headers = contentHeaders(c.get("config").origin, "text/html; charset=utf-8", []);
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Expired</title><p>${text}</p><script>${RAN_OUT}</script></html>`, { status: 403, headers });
}

content.on(["GET", "HEAD"], "/:token/*", async (c) => {
  const token = c.req.param("token");
  const origin = c.get("config").origin;
  const claims = await readContentToken(c.env.DB, c.env.CONTENT_TOKEN_SECRET, token);
  if (!claims) return ranOut(c);
  const artifact = await getArtifact(c.env.DB, claims.a);
  if (!artifact) return plain(c, 404, "This artifact was deleted.");
  // A token from a public link dies with the link: turned off, replaced or expired.
  if (claims.s !== undefined && !(shareActive(artifact) && artifact.share_nonce === claims.s)) {
    return plain(c, 403, "This public link was turned off or has expired.");
  }
  const version = await getVersion(c.env.DB, claims.a, claims.v);
  if (!version) return plain(c, 404, "This version no longer exists.");

  let path: string;
  try {
    path = decodeURIComponent(c.req.path.slice(`/c/${token}/`.length));
  } catch {
    return plain(c, 400, "Bad path.");
  }
  if (path === "" || path.endsWith("/")) path = path + (path === "" ? version.entry : "index.html");
  const viewerFrame = claims.s === undefined;
  // The set's other pages, by the file each opens: what nav.js turns links to into the pages themselves.
  const otherPages: Record<string, string> = {};
  if (viewerFrame && path === NAV_PATH && artifact.set_id) {
    for (const p of await setPages(c.env.DB, artifact.set_id)) if (p.id !== artifact.id && p.entry in version.files) otherPages[p.entry] = p.id;
  }
  // The files that come with every page: the link script, and for a Markdown page its renderer
  // (also on public links) and its editor (only for the viewer).
  const builtIn: Record<string, [string, () => string] | undefined> = {
    [NAV_PATH]: viewerFrame ? ["text/javascript; charset=utf-8", () => navJs(otherPages)] : undefined,
    [DOC_PATH]: version.entry.endsWith(".md") ? ["text/html; charset=utf-8", () => docHtml(version.entry, viewerFrame)] : undefined,
    "!artifact/doc.js": ["text/javascript; charset=utf-8", () => DOC_JS],
    "!artifact/doc.css": ["text/css; charset=utf-8", () => DOC_CSS],
    [EDITOR_PATH]: viewerFrame && version.entry.endsWith(".md") ? ["text/html; charset=utf-8", () => editorHtml(version.entry)] : undefined,
    "!artifact/editor.js": viewerFrame ? ["text/javascript; charset=utf-8", () => EDITOR_JS] : undefined,
    [SOURCE_PATH]: viewerFrame && !version.entry.endsWith(".md") ? ["text/html; charset=utf-8", () => sourceHtml(editableFiles(version.files, version.entry), version.entry)] : undefined,
    [SOURCE_JS_PATH]: viewerFrame ? ["text/javascript; charset=utf-8", () => SOURCE_JS] : undefined,
    // The PDF screen, for any of the artifact's PDFs (see pdf.ts).
    [PDF_PATH]: ["text/html; charset=utf-8", pdfHtml],
    [PDF_JS_PATH]: ["text/javascript; charset=utf-8", () => PDF_JS],
    [PDF_CSS_PATH]: ["text/css; charset=utf-8", () => PDF_CSS],
  };
  // The source editor reads a file's own bytes, without the link script the viewer appends.
  if (viewerFrame && path.startsWith(RAW_PREFIX)) {
    const name = path.slice(RAW_PREFIX.length);
    const file = editableFiles(version.files, version.entry).includes(name) ? version.files[name] : undefined;
    if (!file) return plain(c, 404, `No file ${name} to edit in this artifact.`);
    const headers = contentHeaders(origin, "text/plain; charset=utf-8", version.allow_connect);
    headers.set("cache-control", "no-store");
    if (c.req.method === "HEAD") return new Response(null, { headers });
    const object = await c.env.BLOBS.get(blobKey(file.sha256));
    return object ? new Response(object.body, { headers }) : plain(c, 500, `The stored bytes of ${name} are missing.`);
  }
  if (path === MACROS_PATH && version.entry.endsWith(".md")) {
    const headers = contentHeaders(origin, "application/json; charset=utf-8", version.allow_connect);
    headers.set("cache-control", "no-store");
    if (c.req.method === "HEAD") return new Response(null, { headers });
    let data: MacroData = { public: true };
    const user = viewerFrame && claims.u ? await c.env.DB.prepare("select id, role from users where id = ?").bind(claims.u).first<{ id: string; role: Role }>() : null;
    if (viewerFrame) data = {};
    const entry = version.files[version.entry];
    if (user && entry) {
      const readText = async (sha256: string) => (await c.env.BLOBS.get(blobKey(sha256)))?.text() ?? null;
      const md = await readText(entry.sha256);
      if (md !== null) data = await macroData(c.env.DB, readText, artifact, md, { userId: user.id, role: user.role });
    }
    return new Response(JSON.stringify(data), { headers });
  }
  // Only their own names: every object also answers to "constructor".
  const own = Object.hasOwn(builtIn, path) ? builtIn[path] : undefined;
  if (own) {
    const headers = contentHeaders(origin, own[0], version.allow_connect, path === PDF_PATH ? PDF_CONNECT : []);
    return new Response(c.req.method === "HEAD" ? null : own[1](), { headers });
  }
  const file = Object.hasOwn(version.files, path) ? version.files[path] : undefined;
  if (!file) return plain(c, 404, `No file ${path} in this artifact.`);

  const headers = contentHeaders(origin, file.type, version.allow_connect);
  // An HTML page opened in the viewer gets the link script after its last byte: no parsing, so
  // no CPU time to speak of. Content after </html> still runs, in the body.
  const tail = viewerFrame && file.type.startsWith("text/html") ? new TextEncoder().encode(`\n<script src="/c/${token}/${NAV_PATH}"></script>\n`) : undefined;
  headers.set("content-length", String(file.size + (tail?.length ?? 0)));
  if (c.req.method === "HEAD") return new Response(null, { headers });
  const object = await c.env.BLOBS.get(blobKey(file.sha256));
  if (!object) return plain(c, 500, `The stored bytes of ${path} are missing.`);
  return new Response(tail ? withTail(object.body, tail) : object.body, { headers });
});
