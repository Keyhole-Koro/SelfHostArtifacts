/**
 * Which of its own PDF files a page's links lead to. The script in the page's frame, the papers around it and the PDF
 * screen all go by this, so that what one of them sends the others take.
 */

/** The file that `value` names, if it is a PDF inside the page. */
export function pdfFileOf(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 512 || !/\.pdf$/i.test(value)) return undefined;
  // Not our own files, which begin with "!", and nothing that an address would take for more than a path.
  if (value.startsWith("!") || /[\\?#\u0000-\u001f]/.test(value)) return undefined;
  return value.split("/").some((part) => ["", ".", ".."].includes(part)) ? undefined : value;
}

/** The PDF that `url` opens, if it is one of the page whose files are at `base` (/c/<token>/) on `host`. */
export function pdfOfLink(url: URL, host: string, base: string): string | undefined {
  if (url.host !== host || !url.pathname.startsWith(base)) return undefined;
  try {
    return pdfFileOf(decodeURIComponent(url.pathname.slice(base.length)));
  } catch {
    return undefined; // a "%" that begins nothing
  }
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
