/** An HTML text, cut where a browser would cut it. Nothing is checked: somebody may be in the middle of writing it. */

const ATTRIBUTES = `(?:[^>"']|"[^"]*"|'[^']*')*`;

/**
 * What a page does not show as it stands there: a comment; an element whose text is none of the page's, by its name, with
 * its attributes and that text; or a tag, with its name and its attributes.
 */
export const HIDDEN = new RegExp(
  `<!--[^]*?(?:-->|$)|<(script|style|title|textarea)\\b(${ATTRIBUTES})>([^]*?)(?:</\\1\\s*>|$)|<(/?[a-z][^\\s/>]*)(${ATTRIBUTES})>|<[!?][^>]*>`,
  "gi",
);

/** Where the texts between all that begin and end. */
export function* textsIn(html: string): Generator<[from: number, to: number]> {
  let from = 0;
  for (const { 0: piece, index } of html.matchAll(HIDDEN)) {
    if (index > from) yield [from, index];
    from = index + piece.length;
  }
  if (from < html.length) yield [from, html.length];
}

/** What an attribute says, among those of a tag. */
export function valueIn(attributes: string, name: string): string | undefined {
  const [, , one, two, bare] = attributeAt(name).exec(attributes) ?? [];
  return one ?? two ?? bare;
}
/** The attributes of a tag without this one, or with something else in its place. */
export const without = (attributes: string, name: string, instead = ""): string =>
  attributes.replace(attributeAt(name), (_, space) => (instead ? space + instead : ""));

const attributeAt = (name: string): RegExp =>
  new RegExp(`(\\s|^)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i");
