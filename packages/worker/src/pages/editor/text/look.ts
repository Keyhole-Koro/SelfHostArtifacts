/** What a reader sees of a text, as words to compare: two texts are the same when they look alike, however written. */
import type { Mark, Node } from "prosemirror-model";
import { schema } from "./schema.ts";

const { nodes, marks } = schema;

/** The addresses of links that stand elsewhere: nobody sees them. */
export const isAddresses = (node: Node): boolean =>
  node.type === nodes.source && /^ {0,3}\[[^\]]+\]:/.test(node.textContent);

/** Whether it has no words: what one has begun to write, and nothing that is kept. */
export function isNothing(node: Node): boolean {
  if (node.type === nodes.paragraph)
    return node.children.every(({ type, text }) => type === nodes.break || (text !== undefined && !text.trim()));
  if (node.type === nodes.source) return !node.textContent.trim();
  return [nodes.bullets, nodes.numbers, nodes.item].includes(node.type) && node.children.every(isNothing);
}

/** The box of a task stands before its first words. */
export const isTask = ({ attrs, firstChild }: Node): boolean =>
  typeof attrs["done"] === "boolean" && firstChild?.type === nodes.paragraph && !isNothing(firstChild);

/** A line for each block, further in for each one around it. */
export const lookOf = (blocks: readonly Node[], inset = ""): string =>
  blocks.map((block) => blockLook(block, inset)).join("");

function blockLook(node: Node, inset: string): string {
  const { type, attrs } = node;
  if (isAddresses(node) || isNothing(node)) return "";
  const seen = ["level", "start", "info", "align"].map((name) => attrs[name] ?? "").join(" ");
  const line = `${inset}${type.name} ${seen}`.trimEnd();
  if (type.spec.code)
    return `${line} ${JSON.stringify(type === nodes.source ? node.textContent.trimEnd() : node.textContent)}\n`;
  // Tags on lines of their own are a block of HTML.
  if (type === nodes.paragraph && node.children.every((child) => child.type === nodes.tag))
    return `${inset}source ${JSON.stringify(node.children.map((tag) => tag.attrs["text"]).join(""))}\n`;
  if (node.isTextblock) return `${line} ${JSON.stringify(lineLook(node))}\n`;
  if (node.isLeaf) return `${line} ${type === nodes.macro ? attrs["text"].trim() : ""}\n`;
  return `${line} ${isTask(node) ? attrs["done"] : ""}\n${lookOf(node.children, `${inset}  `)}`;
}

/** A letter, or a thing that stands among the letters, with its marks and the link in which it is. */
type Letter = [is: string, marks: string, link: string];

/**
 * The words of a line. Several spaces are one, nobody sees whether that is bold, and there is none at the ends of a line.
 * Only a paragraph can begin with a wide space.
 */
function lineLook({ type, children }: Node): string {
  const seen: Letter[] = [];
  for (const letter of children.flatMap(lettersOf)) {
    const last = seen.at(-1)?.[0];
    if (letter[0] === "\n" && last === " ") seen.pop();
    if (/^[ \n]$/.test(letter[0]) && !seen.length) continue;
    if (letter[0] !== " " || !/^[ \n]$/.test(last!)) seen.push(letter);
  }
  while (/^\s$/.test(seen.at(-1)?.[0] ?? "")) seen.pop();
  while (type !== nodes.paragraph && /^\s$/.test(seen[0]?.[0] ?? "")) seen.shift();
  let on = "";
  let line = "";
  for (const [i, [is, marks, link]] of seen.entries()) {
    const now = is === " " ? (link && link === seen[i - 1]?.[2] && link === seen[i + 1]?.[2] ? link : "") : marks;
    line += now === on ? is : `<${now}>${is}`;
    on = now;
  }
  return line;
}

function lettersOf({ type, attrs, text, marks }: Node): Letter[] {
  const seen = marks.flatMap(markLook);
  const link = seen.find((mark) => mark.startsWith("link")) ?? "";
  if (type === nodes.break) return [["\n", "", ""]];
  if (type === nodes.picture) return [[JSON.stringify([attrs["src"], attrs["alt"], attrs["title"]]), link, link]];
  if (text === undefined) return [[JSON.stringify(attrs["value"] ?? attrs["text"]), "", ""]];
  const isCode = seen.includes("code");
  return [...text].map((letter) => {
    if (isCode) return [/\s/.test(letter) ? "␣" : letter, seen.join(), link];
    return letter === "\n" ? [letter, "", ""] : [letter === "\t" ? " " : letter, seen.join(), link];
  });
}

function markLook({ type, attrs }: Mark): string[] {
  if (type === marks.as) return [];
  // An address in the text is a link by itself.
  if (type === marks.link) return attrs["auto"] === null ? [`link ${attrs["href"]} ${attrs["title"] ?? ""}`] : [];
  return [type.name];
}
