import type { Source } from "./manifest.ts";

/** What a page may be made of, and the words about pages that the site and the command share. */

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_VERSION_BYTES = 100 * 1024 * 1024;
export const MAX_FILES_PER_VERSION = 500;
const MAX_PATH_LENGTH = 512;

/** The extensions that a page's files may have, and the Content-Type each one is served with. */
export const CONTENT_TYPES: Readonly<Record<string, string>> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  woff2: "font/woff2",
  mp4: "video/mp4",
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8",
};

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

export function contentTypeFor(path: string): string | undefined {
  return CONTENT_TYPES[extensionOf(path)];
}

const SEGMENT = /^[A-Za-z0-9._~@+-][A-Za-z0-9._~@+ -]*$/;

/** Why `path` cannot be published, or undefined when it can. */
export function invalidPathReason(path: string): string | undefined {
  if (path.length === 0) return "path is empty";
  if (path.length > MAX_PATH_LENGTH) return `path is longer than ${MAX_PATH_LENGTH} characters`;
  if (path.startsWith("/")) return "path must be relative (no leading /)";
  if (path.includes("\\")) return "path must use / as the separator";
  for (const segment of path.split("/")) {
    if (segment === "" || segment === "." || segment === "..") return "path has an empty, . or .. segment";
    if (!SEGMENT.test(segment)) return `path segment "${segment}" has characters that are not allowed`;
  }
  const ext = extensionOf(path);
  if (!(ext in CONTENT_TYPES)) {
    return `.${ext || "(none)"} files cannot be published. Allowed: ${Object.keys(CONTENT_TYPES).join(", ")}`;
  }
  return undefined;
}

/** The id in the path of a page's address: /a/<id>, and what is under it. */
export const pageIdAt = (path: string): string | undefined => /^\/a\/([0-9a-z]{16})(?:\/|$)/.exec(path)?.[1];

/** Marks the Markdown pages with the owner's own design instructions, which agents get before they write a page. */
export const DESIGN_LABEL = "design-instructions";
/** Marks the Markdown pages that bring more kinds of diagram: each script beside them, <name>.js, draws one. */
export const DIAGRAM_LABEL = "diagram-kind";
/** What such a page says counts for everybody, so only the owner gives these labels and changes the pages. */
export const OWNERS_LABELS = [DESIGN_LABEL, DIAGRAM_LABEL] as const;
export type OwnersLabel = (typeof OWNERS_LABELS)[number];

/** The file a build writes beside its pages to publish them as a set (`codesk publish <dir>`). */
export const SET_FILE = "codesk-set.json";
/** What it was called up to 0.10: builds that write it go on working. */
export const OLD_SET_FILE = "artifact-set.json";

/** "<repo> <commit>": what a source names, as a page's bar shows it. */
export const madeFrom = (s: Source): string => [s.repo, s.commit].filter(Boolean).join(" ");

/**
 * The words after "from" in a page's bar: "<repo> <commit>", then " + changes" when the build read changes not
 * committed yet. Empty when the bar says nothing (no source, or one that names neither a repository nor a commit).
 */
export const sourceText = (s: Source | null | undefined): string => {
  const made = s ? madeFrom(s) : "";
  return made && s?.dirty ? `${made} + changes` : made;
};
