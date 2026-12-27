/** What can be open in a paper, and how a link says it. The page that the link is in can say whatever it likes. */
import { pdfFileOf, pdfPage } from "../../render/links.ts";

export interface PageItem {
  page: string;
  /** None: the latest one. */
  version?: number;
  /** A place in the page, such as "#plans", or "". */
  hash: string;
}
export interface PdfItem {
  pdf: string;
  /** The page that the file belongs to. */
  source: Source;
  /** The page of the PDF that shows first. */
  page?: number;
}
export type Item = PageItem | PdfItem;

/** A page whose files can be shown, at `base` (/c/<token>/). */
export interface Source {
  id: string;
  version: number;
  base: string;
}

export const isPageId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-z]{16}$/.test(value);

/** The page that an address of this site leads to. */
export function pageOfPath(path: unknown): PageItem | undefined {
  if (typeof path !== "string" || path.length > 2000) return undefined;
  const found = /^\/a\/([0-9a-z]{16})(?:\/v\/([1-9][0-9]{0,8}))?\/?(#[^\s<>"]*)?$/.exec(path);
  return found
    ? { page: found[1]!, version: found[2] ? Number(found[2]) : undefined, hash: found[3] ?? "" }
    : undefined;
}

/** What a message says that somebody carries out of a frame. The frame shows files of `source`. */
export function itemFrom(value: unknown, source: Source | undefined): Item | undefined {
  const { pdf, page } = fieldsOf(value);
  if (typeof pdf !== "string") return pageFrom(value);
  const file = pdfFileOf(pdf);
  return file && source ? { pdf: file, source, page: pdfPage(page) } : undefined;
}
export function pageFrom(value: unknown): PageItem | undefined {
  const { page, version, hash } = fieldsOf(value);
  if (!isPageId(page)) return undefined;
  return {
    page,
    version: typeof version === "number" && Number.isInteger(version) && version > 0 ? version : undefined,
    hash: typeof hash === "string" && hash.length <= 2000 && /^(#[^\s<>"]*)?$/.test(hash) ? hash : "",
  };
}
/** The fields of what somebody sent, or what was saved: nobody has looked at them yet, and it may not have any. */
export const fieldsOf = (value: unknown): Partial<Record<string, unknown>> =>
  typeof value === "object" && value !== null ? value : {};
export const isNumber = (value: unknown): value is number => Number.isFinite(value);

/** Whether a link in a page leads to nothing but a place in that page. */
export const isPageItself = ({ page, version }: PageItem, source: Source | undefined): boolean =>
  page === source?.id && (!version || version === source.version);

/** Whether two links lead to the same thing, be it to another place in it: a paper shows one page, or one PDF. */
export function sameItem(a: Item, b: Item): boolean {
  if ("pdf" in a) return "pdf" in b && a.pdf === b.pdf && a.source.base === b.source.base;
  return !("pdf" in b) && a.page === b.page && a.version === b.version;
}

/** The place in it that a link names, as the frame that shows it is told: none for a link to all of it. */
export const placeIn = (item: Item): string => ("pdf" in item ? (item.page ? `#page=${item.page}` : "") : item.hash);

/** The name of a file without its folders. */
export const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
