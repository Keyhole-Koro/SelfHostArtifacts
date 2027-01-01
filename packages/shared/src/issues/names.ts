/** How a text names an issue ("HAR-12": HAR is the key of a project), a page of this site, or anything on the web. */

/** A key for a project that has none yet: the initials of three or more words, else its first three letters. */
export function suggestKey(project: string): string {
  const words = project
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => /^[A-Za-z]/.test(word));
  const key = words.length >= 3 ? words.map((word) => word[0]).join("") : words.join("").slice(0, 3);
  return key.length >= 2 ? key.toUpperCase().slice(0, 10) : "ISS";
}

export interface IssueRef {
  key: string;
  number: number;
}

/** "har-12", "HAR-12" or an address that ends in /issues/HAR-12 (or Linear's /issue/HAR-12/…). */
export function issueRef(text: string): IssueRef | undefined {
  const ref = text.trim();
  const found =
    /^#?([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,7})$/.exec(ref) ??
    /^https?:\/\/[^\s]+\/issues?\/([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,7})(?:[/?#][^\s]*)?$/.exec(ref);
  return found ? { key: found[1]!.toUpperCase(), number: Number(found[2]) } : undefined;
}

/** The ids of this site's pages that a text links to. `origins` are those that the site has and had. */
export function pageIdsIn(text: string, origins: readonly string[]): string[] {
  const sites = origins.map((origin) => origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const pages = text.matchAll(new RegExp(`(?:${sites}|\\]\\(<?)/a/([0-9a-z]{16})(?![0-9a-z])`, "g"));
  return [...new Set([...pages].map(([, id]) => id!))].slice(0, 100);
}

export const MAX_WEB_ADDRESS = 2000;
export const WEB_ADDRESS = /^https?:\/\/[^\s<>"]+$/i;

/** Whether an issue can have a link there. */
export const isWebAddress = (text: string): boolean => text.length <= MAX_WEB_ADDRESS && WEB_ADDRESS.test(text);
