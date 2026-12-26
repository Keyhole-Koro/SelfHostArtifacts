/**
 * /c/<token>/<path>: the files of one version of a page, for the frame that shows it. The token says which version, so
 * relative addresses in the page lead to files of the same one, and no cookie is asked for. Every answer has the policy
 * of content.ts: the page stays in its sandbox also when somebody opens its address in a tab.
 */
import type { VersionFile } from "@artifact/shared";
import { Hono } from "hono";
import { openBeside, visibleTo } from "../access/access.ts";
import { getUser } from "../accounts/store.ts";
import type { AppEnv } from "../core/app.ts";
import { utf8 } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import type { Sql } from "../core/sql.ts";
import type { Actor, Work } from "../core/work.ts";
import { blobKey } from "../pages/blobs.ts";
import { closedEntries, setPages } from "../pages/sets.ts";
import { shareActive } from "../pages/share.ts";
import { type ArtifactRow, getArtifact, getVersion, type VersionRow } from "../pages/store.ts";
import { type Lang, langOf } from "../ui/lang.ts";
import { contentHeaders, readContentToken, signedContentClaims } from "./content.ts";
import doc from "./doc/doc.browser.ts?script";
import docStyle from "./doc/doc.css?style";
import { DOC_PATH, docHtml } from "./doc.ts";
import editor from "./editor/editor.browser.ts?script";
import { EDITOR_PATH, editorHtml } from "./editor.ts";
import { macroData } from "./macro-data.ts";
import type { MacroData } from "./macros.ts";
import { NAV_PATH, navJs } from "./nav.ts";
import pdf from "./pdf/pdf.browser.ts?script";
import pdfStyle from "./pdf/pdf.css?style";
import { PDFJS_FOLDER } from "./pdf/pdfjs.ts";
import { pdfHtml } from "./pdf.ts";
import preview from "./preview/preview.browser.ts?script";
import { PREVIEW_PATH, previewHtml } from "./preview.ts";
import { refusedHtml } from "./refused.ts";
import source from "./source/source.browser.ts?script";
import { editableFiles, RAW_PREFIX, SOURCE_PATH, sourceHtml } from "./source.ts";

const HTML = "text/html; charset=utf-8";
const SCRIPT = "text/javascript; charset=utf-8";
const STYLES = "text/css; charset=utf-8";
const JSON_TEXT = "application/json; charset=utf-8";
const TEXT = "text/plain; charset=utf-8";
const NOT_KEPT = { "cache-control": "no-store" };

export const content = new Hono<AppEnv>();

content.on(["GET", "HEAD"], "/:token/*", async (c) => {
  const work = c.get("work");
  const token = c.req.param("token");
  const named = await shownBy(work, token, langOf(c.req.header("accept-language")));
  const path = fileNamed(c.req.path.slice(`/c/${token}/`.length), named.version.entry);
  const shown = CAN_BE_A_PAGE.test(path) ? await withoutHiddenPages(work.db, named) : named;
  const file = ourFile(work, shown, path) ?? pageFile(work, shown, path, token);
  const hosts = shown.version.allow_connect.map((host) => `https://${host}`);
  const headers = contentHeaders(work.config.origin, file.type, [...hosts, ...(file.connect ?? [])]);
  for (const [name, value] of Object.entries(file.headers ?? {})) headers.set(name, value);
  return new Response(c.req.method === "HEAD" ? null : await file.body(), { headers });
});

content.onError((error, c) => {
  if (!(error instanceof Refusal)) throw error;
  const { status, message } = error;
  const { origin } = c.get("config");
  const whereto = c.req.header("sec-fetch-dest") ?? "";
  // What a page asks for by itself is not read by anybody.
  if (!["iframe", "document"].includes(whereto))
    return new Response(message, { status, headers: contentHeaders(origin, TEXT) });
  const says = refusedHtml(error, langOf(c.req.header("accept-language")), whereto === "iframe");
  return new Response(says, { status, headers: contentHeaders(origin, HTML) });
});

/** What a token leads to. */
interface Shown {
  page: ArtifactRow;
  version: VersionRow;
  /** By a public link, which shows the page and nothing else. All others have it open in the viewer, or in an editor. */
  isPublic: boolean;
  /** The id of who has it open there. */
  reader: string | undefined;
  /** What our own words in it are written in. */
  lang: Lang;
}

async function shownBy({ db, env }: Work, token: string, lang: Lang): Promise<Shown> {
  const claims = await readContentToken(db, env.CONTENT_TOKEN_SECRET, token);
  if (!claims) throw await ranOut(env.CONTENT_TOKEN_SECRET, token);
  const page = await getArtifact(db, claims.a);
  if (!page) throw new Refusal(404, "page_gone", "This page was deleted.");
  const isPublic = claims.s !== undefined;
  // A token from a public link dies with the link: turned off, replaced or expired.
  if (isPublic && !(shareActive(page) && page.share_nonce === claims.s))
    throw new Refusal(403, "link_ended", "This public link was turned off or has expired.");
  const version = await getVersion(db, claims.a, claims.v);
  if (!version) throw new Refusal(404, "version_gone", "This version no longer exists.");
  return { page, version, isPublic, reader: claims.u, lang };
}

/** In a tab of its own a page has no screen around it which makes the time longer. Of a public link this knows only half. */
async function ranOut(secret: string, token: string): Promise<Refusal> {
  const claims = await signedContentClaims(secret, token);
  const page = claims && claims.s === undefined ? `/a/${claims.a}` : undefined;
  return new Refusal(403, "ran_out", "This address has expired. Open the page again from the site.", { page });
}

/** Who has it open. A public link is for anybody. */
async function readerOf(db: D1Database, { reader }: Shown): Promise<Actor> {
  const user = reader === undefined ? null : await getUser(db, reader);
  return user ? { type: "user", id: user.id, name: user.name, role: user.role } : { type: "anonymous" };
}

const CAN_BE_A_PAGE = /\.(html?|md)$/i;

/**
 * Pages that were published together share all files. What one of them begins with is taken out here if the reader may
 * not see that page, or if it was deleted. Its other files stay: nothing says that they are only its own.
 */
async function withoutHiddenPages(db: D1Database, shown: Shown): Promise<Shown> {
  const { page, version } = shown;
  if (!page.set_id) return shown;
  const closed = new Set(await closedEntries(db, page.set_id, await openThere(db, shown)));
  closed.delete(version.entry);
  const files = Object.entries(version.files).filter(([name]) => !closed.has(name));
  return { ...shown, version: { ...version, files: Object.fromEntries(files) } };
}

/** The pages `a` that whoever has a page open may see. With a public link: what is as open as the page itself. */
const openThere = async (db: D1Database, shown: Shown): Promise<Sql> =>
  shown.isPublic ? openBeside(shown.page.project) : visibleTo(await readerOf(db, shown));

/** The file that an address names: without a name, the first one of the page, or the index of a folder. */
function fileNamed(address: string, entry: string): string {
  if (address === "") return entry;
  try {
    const path = decodeURIComponent(address);
    return path.endsWith("/") ? `${path}index.html` : path;
  } catch {
    throw new Refusal(400, "bad_path", "Bad path.");
  }
}

interface Served {
  type: string;
  /** Made only when it is sent: whoever asks for the head alone does not need it. */
  body: () => BodyInit | Promise<BodyInit>;
  headers?: Record<string, string>;
  /** Where this file may fetch from, besides the site and the hosts that the page has asked for. */
  connect?: string[];
}

/** Our own files, which are beside those of every page. No name of a page's file can begin with "!". */
function ourFile(work: Work, shown: Shown, path: string): Served | undefined {
  const { isPublic, lang } = shown;
  const { entry } = shown.version;
  const isMarkdown = entry.endsWith(".md");
  switch (path) {
    case DOC_PATH:
      return isMarkdown ? { type: HTML, body: () => docHtml(entry, lang) } : undefined;
    case "!artifact/doc.js":
      return { type: SCRIPT, body: () => doc };
    case "!artifact/doc.css":
      return { type: STYLES, body: () => docStyle };
    case NAV_PATH:
      return { type: SCRIPT, body: async () => navJs({ pages: await otherPages(work.db, shown), isPublic }) };
    case "!artifact/macros.json":
      return isMarkdown
        ? { type: JSON_TEXT, body: async () => JSON.stringify(await macros(work, shown)), headers: NOT_KEPT }
        : undefined;
    case "!artifact/pdf.html":
      return { type: HTML, body: () => pdfHtml(lang), connect: [PDFJS_FOLDER] };
    case "!artifact/pdf.js":
      return { type: SCRIPT, body: () => pdf };
    case "!artifact/pdf.css":
      return { type: STYLES, body: () => pdfStyle };
    default:
      return isPublic ? undefined : editorFile(work, shown, path);
  }
}

/** The two editors, which are not for a public link. */
function editorFile(work: Work, shown: Shown, path: string): Served | undefined {
  const { entry, files } = shown.version;
  const isMarkdown = entry.endsWith(".md");
  if (path.startsWith(RAW_PREFIX)) return rawFile(work, shown.version, path.slice(RAW_PREFIX.length));
  switch (path) {
    case PREVIEW_PATH:
      return isMarkdown ? undefined : { type: HTML, body: () => previewHtml(shown.lang, shown.page.title) };
    case "!artifact/preview.js":
      return { type: SCRIPT, body: () => preview };
    case EDITOR_PATH:
      return isMarkdown ? { type: HTML, body: () => editorHtml(entry) } : undefined;
    case "!artifact/editor.js":
      return { type: SCRIPT, body: () => editor };
    case SOURCE_PATH:
      return isMarkdown ? undefined : { type: HTML, body: () => sourceHtml(editableFiles(files, entry), entry) };
    case "!artifact/source.js":
      return { type: SCRIPT, body: () => source };
    default:
      return undefined;
  }
}

/** What the macros of a page in Markdown show to its reader. On a public link that is nothing beyond the page. */
async function macros(work: Work, shown: Shown): Promise<MacroData> {
  const { page, version, isPublic } = shown;
  if (isPublic) return { public: true };
  const actor = await readerOf(work.db, shown);
  const file = version.files[version.entry];
  return actor.type === "user" && file ? macroData({ ...work, actor }, page, file) : {};
}

/**
 * The other pages that were published together with this one and that the reader sees, by the file of each. A public link
 * shows one page, and names no other.
 */
async function otherPages(db: D1Database, shown: Shown): Promise<Record<string, string>> {
  const { page, version, isPublic } = shown;
  const pages = page.set_id && !isPublic ? await setPages(db, page.set_id, await openThere(db, shown)) : [];
  const others = pages.filter(({ id, entry }) => id !== page.id && entry in version.files);
  return Object.fromEntries(others.map(({ id, entry }) => [entry, id]));
}

/** For the editor of a page's source: the very bytes of a file, without the script that comes with a page. */
function rawFile(work: Work, { files, entry }: VersionRow, name: string): Served {
  const file = editableFiles(files, entry).includes(name) ? files[name] : undefined;
  if (!file) throw new Refusal(404, "no_file", `No file ${name} to edit in this page.`, { file: name });
  return { type: TEXT, body: () => stored(work, file, name), headers: NOT_KEPT };
}

/** A file of the page itself. */
function pageFile(work: Work, { version }: Shown, path: string, token: string): Served {
  // Only its own names: every object also answers to "constructor".
  const file = Object.hasOwn(version.files, path) ? version.files[path] : undefined;
  if (!file) throw new Refusal(404, "no_file", `No file ${path} in this page.`, { file: path });
  // An HTML page gets our script after its last byte: nothing is parsed, so it takes no CPU time to speak of. What comes
  // after </html> still runs, in the body.
  const isHtml = file.type.startsWith("text/html");
  const tail = utf8(isHtml ? `\n<script src="/c/${token}/${NAV_PATH}"></script>\n` : "");
  return {
    type: file.type,
    headers: { "content-length": String(file.size + tail.length) },
    body: async () => {
      const bytes = await stored(work, file, path);
      return tail.length ? withTail(bytes, tail) : bytes;
    },
  };
}

async function stored({ blobs }: Work, { sha256 }: VersionFile, name: string): Promise<ReadableStream<Uint8Array>> {
  const object = await blobs.get(blobKey(sha256));
  if (object) return object.body;
  throw new Refusal(500, "bytes_missing", `The stored bytes of ${name} are missing.`);
}

function withTail(body: ReadableStream<Uint8Array>, tail: Uint8Array): ReadableStream<Uint8Array> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>({
    flush: (controller) => controller.enqueue(tail),
  });
  void body.pipeTo(writable);
  return readable;
}
