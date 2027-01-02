/**
 * Whether a text in Markdown has only what one reads: words, tables, code, diagrams, and links to sites that were allowed
 * before. For pages that nobody has read yet when they come in, and in which words of strangers may be (issues/run-pages.ts).
 * The parser is the one that draws a page (doc/draw.browser.ts), so what is looked at here is what is shown there.
 */
import { Marked, type Token } from "marked";
import { fieldsIn } from "./doc/fields.ts";
import { MACRO_BLOCK } from "./macros.ts";

const marked = new Marked({ gfm: true, extensions: [MACRO_BLOCK] });

/** All else that marked knows is left out, and so is what a later version of it may know. */
const READ = new Set([
  ..."space heading paragraph text list list_item table blockquote code hr".split(" "),
  ..."strong em del codespan br escape def".split(" "),
]);
/** What is called otherwise for whoever reads the refusal. */
const CALLED: Record<string, string> = { html: "HTML", image: "a picture", macro: "a macro" };
/** No more than the host is read, and it ends with one of these signs: so a browser cannot take it for another. */
const ADDRESS = /^https:\/\/([a-z\d.-]+)(?:[/?#]|$)/i;
const SECTION = /^#[^\s]*$/;
/** So many things are named. */
const MOST = 5;

/** What the text has beside that, in words; empty: nothing. `hosts`: where its links may lead. */
export function notPlain(md: string, hosts: readonly string[]): string[] {
  const found = new Set<string>();
  const words = (text: string) => JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}…` : text);
  const look = (token: Token): void => {
    if (token.type === "link") {
      const href = String(token["href"]);
      const host = ADDRESS.exec(href)?.[1]?.toLowerCase();
      if (!SECTION.test(href) && !(host && hosts.includes(host))) found.add(`a link to ${words(href)}`);
    } else if (!READ.has(token.type) && !(token.type === "html" && /^<br\s*\/?>$/i.test(token.raw.trim())))
      found.add(`${CALLED[token.type] ?? token.type} (${words(token.raw.trim())})`);
  };
  void marked.walkTokens(marked.lexer(md), look);
  if (fieldsIn(md).length) found.add("something to fill in or to tick");
  return [...found].slice(0, MOST);
}
