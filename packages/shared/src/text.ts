import { pageIdAt } from "./pages.ts";

/**
 * What a page says and what it links to, read from its HTML: by the command when it publishes, and by
 * the site when someone changes a page's source in the browser. With it, the site can search
 * pages, show what links to each page and compare versions. Text that a page's scripts write at
 * run time is not seen.
 */

/** At most this much of a page's text is kept for search and comparing versions. */
export const MAX_TEXT_CHARS = 100_000;
/** At most so many of the pages it links to. */
export const MAX_LINKS = 1000;

const BLOCK =
  /<\/?(?:p|div|h[1-6]|li|ul|ol|tr|td|th|table|thead|tbody|section|article|header|footer|main|nav|aside|pre|blockquote|figure|figcaption|dt|dd|dl|details|summary|br|hr|title|label|button|option)\b[^>]*>/gi;
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  middot: "·",
  rarr: "→",
  larr: "←",
  copy: "©",
};

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/** The visible text of an HTML document, one line per block, without scripts, styles or markup. */
export function pageText(html: string): string {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(BLOCK, "\n")
    .replace(/<[^>]*>/g, " ");
  const lines = decode(body)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return lines.join("\n").slice(0, MAX_TEXT_CHARS);
}

/**
 * The ids of the pages that the HTML links to (/a/<id>, absolute or from the root). `origins` are those that the site has
 * and had.
 */
export function pageLinks(html: string, origins: readonly string[]): string[] {
  const links = [...html.matchAll(/\bhref\s*=\s*(["'])(.*?)\1/gis)].map((link) => decode(link[2]!));
  return pagesAt(links, origins);
}

/** The same for Markdown: [text](/a/<id>), or a URL in <…>. */
export function markdownLinks(md: string, origins: readonly string[]): string[] {
  const links = md.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|<(https?:\/\/[^>\s]+)>/g);
  const addresses = [...links].map((link) => link[1] ?? link[2]!);
  return pagesAt(addresses, origins);
}

function pagesAt(addresses: string[], origins: readonly string[]): string[] {
  const hosts = origins.map((origin) => new URL(origin).host);
  const ids = new Set<string>();
  for (const address of addresses) {
    let url: URL;
    try {
      url = new URL(address, origins[0]);
    } catch {
      continue;
    }
    const id = pageIdAt(url.pathname);
    if (id && hosts.includes(url.host)) ids.add(id);
  }
  return [...ids].slice(0, MAX_LINKS);
}
