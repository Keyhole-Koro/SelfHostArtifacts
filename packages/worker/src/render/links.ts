/**
 * What the links of a page lead to, as far as the site opens it beside the page: one of the page's own PDF files, or
 * another page. The script in the page's frame, the papers around it and the PDF screen all go by this, so that what
 * one of them sends the others take.
 */

/** A PDF file of the page, at one of its pages; or a page of the site, or one version of it, at a place in it. */
export type Target = { pdf: string; page?: number } | { page: string; version?: number; hash: string };

/**
 * What `url` leads to in a page whose files are at `base` (/c/<token>/) on `host`. Pages that were published together
 * share their files: `pages` has those files that are the first one of another page, with its id.
 */
export function targetOf(url: URL, host: string, base: string, pages: ReadonlyMap<string, string>): Target | undefined {
  const pdf = pdfOfLink(url, host, base);
  if (pdf) return { pdf, page: pdfPageOf(url) };
  const other = pages.get(fileOfLink(url, host, base) ?? "");
  if (other) return { page: other, hash: url.hash };
  const [, page, version] = (url.host === host && /^\/a\/([0-9a-z]{16})(?:\/v\/(\d+))?\/?$/.exec(url.pathname)) || [];
  return page ? { page, version: version ? Number(version) : undefined, hash: url.hash } : undefined;
}

/** The path of a file as an address has it. */
export const inAddress = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The folder in which a file of a page is: "docs/" for docs/boat.md. */
export const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);

/** The address of a page. */
export const pathOfPage = ({ page, version, hash }: { page: string; version?: number; hash: string }): string =>
  `/a/${page}${version ? `/v/${version}` : ""}${hash}`;

/** The address of our screen for a PDF of the page whose files are at `base` (pdf.ts). */
export const pdfScreen = (base: string, { pdf, page }: { pdf: string; page?: number | undefined }): string =>
  `${base}!artifact/pdf.html#file=${encodeURIComponent(pdf)}${page ? `&page=${page}` : ""}`;

/** The PDF that `url` opens, if it is one of the page whose files are at `base` (/c/<token>/) on `host`. */
export function pdfOfLink(url: URL, host: string, base: string): string | undefined {
  return pdfFileOf(fileOfLink(url, host, base));
}

function fileOfLink(url: URL, host: string, base: string): string | undefined {
  if (url.host !== host || !url.pathname.startsWith(base)) return undefined;
  try {
    return decodeURIComponent(url.pathname.slice(base.length));
  } catch {
    return undefined; // a "%" that begins nothing
  }
}

/** The file that `value` names, if it is a PDF inside the page. */
export function pdfFileOf(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 512 || !/\.pdf$/i.test(value)) return undefined;
  // Not our own files, which begin with "!", and nothing that an address would take for more than a path.
  if (value.startsWith("!") || /[\\?#\u0000-\u001f]/.test(value)) return undefined;
  return value.split("/").some((part) => ["", ".", ".."].includes(part)) ? undefined : value;
}

/** The number of a page in a PDF. */
export function pdfPage(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 100_000 ? n : undefined;
}

/** The page of a PDF that an address asks for, in the way of all PDF viewers: report.pdf#page=12. */
export function pdfPageOf(url: URL): number | undefined {
  return pdfPage(new URLSearchParams(url.hash.slice(1)).get("page"));
}
