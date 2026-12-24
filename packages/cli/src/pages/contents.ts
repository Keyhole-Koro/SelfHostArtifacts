import { MAX_TEXT_CHARS, markdownLinks, pageLinks, pageText } from "@artifact/shared";

/** The site takes no more of one page. */
const MAX_LINKS = 1000;

/**
 * What a page says, for the search, and which pages it links to. `sources` are its entry and then its other HTML files;
 * of a page in Markdown only the entry says something.
 */
export function contentsOf(sources: string[], markdown: boolean, origin: string): { text: string; links: string[] } {
  const text = markdown ? sources[0]! : sources.map(pageText).join("\n");
  const links = sources.flatMap((source) => (markdown ? markdownLinks(source, origin) : pageLinks(source, origin)));
  return { text: text.slice(0, MAX_TEXT_CHARS), links: [...new Set(links)].slice(0, MAX_LINKS) };
}
