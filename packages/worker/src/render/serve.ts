/**
 * /c/<token>/<path>: the files of one version of a page, for the frame that shows it. The token says which version, so
 * relative addresses in the page lead to files of the same one, and no cookie is asked for. Every answer has the policy
 * of content.ts: the page stays in its sandbox also when somebody opens its address in a tab.
 */
import type { VersionFile } from "@codesk/shared";
import { Hono } from "hono";
import { openBeside, visibleTo } from "../access/access.ts";
import { getUser } from "../accounts/store.ts";
import type { AppEnv } from "../core/app.ts";
import { utf8 } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { all, type Sql } from "../core/sql.ts";
import type { Actor, Work } from "../core/work.ts";
import { blobKey, readText } from "../pages/blobs.ts";
import { kindScripts, writtenIn } from "../pages/diagram-kinds.ts";
import { closedEntriesQuery, setPages } from "../pages/sets.ts";
import { shareActive } from "../pages/share.ts";
import { getPage, getVersion, type PageRecord, type VersionRow } from "../pages/store.ts";
import { type Lang, langOf } from "../ui/lang.ts";
import { contentHeaders, readContentToken, signedContentClaims } from "./content.ts";
import { diagramsHtml } from "./diagrams.ts";
import docStyle from "./doc/doc.css?style";
import { DOC_PATH, docHtml, docJs } from "./doc.ts";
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

const HTML = "text/html; charset=utf-8";
const SCRIPT = "text/javascript; charset=utf-8";
const STYLES = "text/css; charset=utf-8";
const JSON_TEXT = "application/json; charset=utf-8";
const TEXT = "text/plain; charset=utf-8";
const NOT_KEPT = { "cache-control": "no-store" };

export const content = new Hono<AppEnv>();

// What draws the diagrams of our own screens belongs to no page. No token begins with "!".
content.get("/!diagrams/frame.html", (c) =>
  c.body(diagramsHtml(), { headers: contentHeaders(c.get("config").origin, HTML) }),
);

content.on(["GET", "HEAD"], "/:token/*", async (c) => {
  const work = c.get("work");
  const token = c.req.param("token");
  const named = await shownBy(work, token, langOf(c.req.header("accept-language")));
  const path = fileNamed(c.req.path.slice(`/c/${token}/`.length), named.version.entry);
  const shown = CAN_BE_A_PAGE.test(path) ? await withoutHiddenPages(work.db, named) : named;
  const kinds = (c.req.query("kinds") ?? "").split(",");
  const file = ourFile(work, shown, path, kinds) ?? pageFile(work, shown, path, token);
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
  page: PageRecord;
  version: VersionRow;
  /** By a public link, which shows the page and nothing else. All others have it open in a screen of ours. */
  isPublic: boolean;
  /** The id of who has it open there. */
  reader: string | undefined;
  /** What our own words in it are written in. */
  lang: Lang;
}

async function shownBy({ db, env }: Work, token: string, lang: Lang): Promise<Shown> {
  const claims = await readContentToken(db, env.CONTENT_TOKEN_SECRET, token);
  if (!claims) throw await ranOut(env.CONTENT_TOKEN_SECRET, token);
  const page = await getPage(db, claims.a);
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
  const rows = await all(db, closedEntriesQuery(page.set_id, await openThere(db, shown)));
  const closed = new Set(rows.map(({ entry }) => entry));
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

/**
 * Our own files, which are beside those of every page. No name of a page's file can begin with "!". `kinds` are those of
 * diagrams for which the address asks.
 */
function ourFile(work: Work, shown: Shown, path: string, kinds: string[]): Served | undefined {
  const { isPublic, lang } = shown;
  const { entry } = shown.version;
  const isMarkdown = entry.endsWith(".md");
  switch (path) {
    case DOC_PATH:
      return isMarkdown ? { type: HTML, body: () => docHtml(entry, lang) } : undefined;
    case "!artifact/doc.js":
      return { type: SCRIPT, body: () => docJs(work.config.origins) };
    case "!artifact/doc.css":
      return { type: STYLES, body: () => docStyle };
    case NAV_PATH:
      return {
        type: SCRIPT,
        body: async () => navJs({ pages: await otherPages(work.db, shown), isPublic, origins: work.config.origins }),
      };
    case "!artifact/macros.json":
      return isMarkdown
        ? { type: JSON_TEXT, body: async () => JSON.stringify(await macros(work, shown)), headers: NOT_KEPT }
        : undefined;
    case "!artifact/diagrams.json":
      return isMarkdown
        ? { type: JSON_TEXT, body: async () => JSON.stringify(await drawing(work, shown, kinds)), headers: NOT_KEPT }
        : undefined;
    case "!artifact/pdf.html":
      return { type: HTML, body: () => pdfHtml(lang), connect: [PDFJS_FOLDER] };
    case "!artifact/pdf.js":
      return { type: SCRIPT, body: () => pdf };
    case "!artifact/pdf.css":
      return { type: STYLES, body: () => pdfStyle };
    // While somebody changes the files of the page, and not for a public link.
    case PREVIEW_PATH:
      return isMarkdown || isPublic ? undefined : { type: HTML, body: () => previewHtml(lang, shown.page.title) };
    case "!artifact/preview.js":
      return isPublic ? undefined : { type: SCRIPT, body: () => preview };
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

/** What draws the kinds of diagram that a page names. A public link gives only those that its own text has. */
async function drawing(work: Work, { version, isPublic }: Shown, kinds: string[]): Promise<Record<string, string>> {
  if (!isPublic) return kindScripts(work, kinds);
  const text = (await readText(work.blobs, version.files[version.entry]!)) ?? "";
  return kindScripts(work, writtenIn(text, kinds));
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
