import { MAX_LINKS, MAX_TEXT_CHARS, markdownLinks, pageLinks, pageText } from "@rolltop/shared";

/**
 * What a page says, for the search, and which pages it links to. `sources` are its entry and then its other HTML files;
 * of a page in Markdown only the entry says something.
 */
export function contentsOf(
  sources: string[],
  markdown: boolean,
  origins: readonly string[],
): { text: string; links: string[] } {
  const text = markdown ? sources[0]! : sources.map(pageText).join("\n");
  const links = sources.flatMap((source) => (markdown ? markdownLinks(source, origins) : pageLinks(source, origins)));
  return { text: text.slice(0, MAX_TEXT_CHARS), links: [...new Set(links)].slice(0, MAX_LINKS) };
}
