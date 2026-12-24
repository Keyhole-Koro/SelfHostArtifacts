import { type Context, Hono } from "hono";
import type { AppEnv, Role } from "../core/app.ts";
import { first, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { blobKey } from "../pages/blobs.ts";
import { setPages } from "../pages/sets.ts";
import { shareActive } from "../pages/share.ts";
import { editableFiles, RAW_PREFIX, SOURCE_JS, SOURCE_JS_PATH, SOURCE_PATH, sourceHtml } from "../pages/source.ts";
import { getArtifact, getVersion } from "../pages/store.ts";
import { jsonInScript } from "../ui/inline.ts";
import { contentHeaders, readContentToken } from "./content.ts";
import { DOC_CSS, DOC_JS, DOC_PATH, docHtml, EDITOR_JS, EDITOR_PATH, editorHtml } from "./doc.ts";
import { MACROS_PATH, type MacroData, macroData } from "./macros.ts";
import nav from "./nav/nav.browser.ts?script";
import { PDF_CONNECT, PDF_CSS, PDF_CSS_PATH, PDF_JS, PDF_JS_PATH, PDF_PATH, pdfHtml } from "./pdf.ts";

/**
 * Serves an artifact's files at /c/:token/<path>. The token (from the viewer page) says which
 * artifact and version; relative URLs in the page resolve under the same token, so no cookie
 * is involved. Every response carries the CSP sandbox, so the page runs in an opaque origin
 * even when opened outside the viewer's iframe.
 */
export const content = new Hono<AppEnv>();

export const NAV_PATH = "!artifact/nav.js"; // "!" cannot start a published file's name, so no page can clash with it

/**
 * The script of every page (nav/nav.browser.ts). `pages` are the files that are the first one of another page, with that
 * page's id: pages that were published together share all files. They stay out of the page's own scope.
 */
const navJs = (pages: Record<string, string>) => `(() => {\nconst PAGES = ${jsonInScript(pages)};\n${nav}})();\n`;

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

/** An address that has run out, or never was one. In a frame it also tells the screen around it, which knows the one that is good now. */
function ranOut(c: Context<AppEnv>) {
  const text = "This link has expired. Reopen the artifact from its page.";
  if (c.req.header("sec-fetch-dest") !== "iframe") return plain(c, 403, text);
  const tell = 'parent.postMessage({ type: "artifact:ran-out" }, "*");';
  const headers = contentHeaders(c.get("config").origin, "text/html; charset=utf-8", []);
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>Expired</title><p>${text}</p><script>${tell}</script></html>`,
    { status: 403, headers },
  );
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
    for (const p of await setPages(c.env.DB, artifact.set_id))
      if (p.id !== artifact.id && p.entry in version.files) otherPages[p.entry] = p.id;
  }
  // The files that come with every page: the link script, and for a Markdown page its renderer
  // (also on public links) and its editor (only for the viewer).
  const builtIn: Record<string, [string, () => string] | undefined> = {
    [NAV_PATH]: viewerFrame ? ["text/javascript; charset=utf-8", () => navJs(otherPages)] : undefined,
    [DOC_PATH]: version.entry.endsWith(".md")
      ? ["text/html; charset=utf-8", () => docHtml(version.entry, viewerFrame)]
      : undefined,
    "!artifact/doc.js": ["text/javascript; charset=utf-8", () => DOC_JS],
    "!artifact/doc.css": ["text/css; charset=utf-8", () => DOC_CSS],
    [EDITOR_PATH]:
      viewerFrame && version.entry.endsWith(".md")
        ? ["text/html; charset=utf-8", () => editorHtml(version.entry)]
        : undefined,
    "!artifact/editor.js": viewerFrame ? ["text/javascript; charset=utf-8", () => EDITOR_JS] : undefined,
    [SOURCE_PATH]:
      viewerFrame && !version.entry.endsWith(".md")
        ? ["text/html; charset=utf-8", () => sourceHtml(editableFiles(version.files, version.entry), version.entry)]
        : undefined,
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
    const user =
      viewerFrame && claims.u
        ? await first<{ id: string; name: string; role: Role }>(
            c.env.DB,
            sql`select id, name, role from users where id = ${claims.u}`,
          )
        : undefined;
    if (viewerFrame) data = {};
    const entry = version.files[version.entry];
    if (user && entry) {
      const readText = async (sha256: string) => (await c.env.BLOBS.get(blobKey(sha256)))?.text() ?? null;
      const md = await readText(entry.sha256);
      const reader: Reader = { db: c.env.DB, actor: { type: "user", ...user } };
      if (md !== null) data = await macroData(reader, readText, artifact, md);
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
  const tail =
    viewerFrame && file.type.startsWith("text/html")
      ? new TextEncoder().encode(`\n<script src="/c/${token}/${NAV_PATH}"></script>\n`)
      : undefined;
  headers.set("content-length", String(file.size + (tail?.length ?? 0)));
  if (c.req.method === "HEAD") return new Response(null, { headers });
  const object = await c.env.BLOBS.get(blobKey(file.sha256));
  if (!object) return plain(c, 500, `The stored bytes of ${path} are missing.`);
  return new Response(tail ? withTail(object.body, tail) : object.body, { headers });
});
