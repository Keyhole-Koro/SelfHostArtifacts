/**
 * What is within a line: emphasis, code, links, and the issues that it names. Emphasis is read leniently, so that
 * **「太字」**の works, which CommonMark refuses next to Japanese brackets. A line break in the text is one on the page.
 */
import { escapeHtml } from "./escape.ts";
import type { Links } from "./links.ts";
import {
  type BracketEnd,
  bracketsIn,
  type CodeAt,
  codeIn,
  destinationAt,
  type EmphasisEnd,
  emphasisIn,
  PUNCTUATION,
  WORD,
  withoutSentenceMarks,
} from "./marks.ts";

/** How deep emphasis and links may nest. */
const MAX_DEPTH = 8;

// Each looks at one place only.
const BARE_URL = /https?:\/\/[\w\-.~:/?#[\]@!$&*+,;=%()']+/iy;
const IN_ANGLES = /<(https?:\/\/[^\s<>]+|mailto:[^\s<>]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)>/iy;
const BREAK = /<br\s*\/?>/iy;
const ENTITY = /&(lt|gt|amp|quot|nbsp|#39);/y;
const ISSUE_KEY = /([A-Z][A-Z0-9]{1,9})-(\d{1,7})(?![A-Za-z0-9_])(?!-[A-Za-z0-9])/y;
const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', nbsp: "\u00a0", "#39": "'" };

/** A text while it becomes HTML. */
interface Line {
  text: string;
  links: Links;
  codeAt: CodeAt;
  bracketEnd: BracketEnd;
  emphasisEnd: EmphasisEnd;
  /** Makes the HTML of a part of it. */
  within: (part: string) => string;
}

/** What begins at a place: its HTML, and the place after it. */
interface Found {
  html: string;
  end: number;
}

export function lineToHtml(text: string, links: Links, depth = 0): string {
  if (depth > MAX_DEPTH) return escapeHtml(text);
  const codeAt = codeIn(text);
  const line: Line = {
    text,
    links,
    codeAt,
    bracketEnd: bracketsIn(text, codeAt),
    emphasisEnd: emphasisIn(text, codeAt),
    within: (part) => lineToHtml(part, links, depth + 1),
  };
  let html = "";
  let done = 0; // up to this place
  for (const { index } of text.matchAll(SIGNS)) {
    const found = index < done ? undefined : foundAt(line, index);
    if (!found) continue;
    html += escapeHtml(text.slice(done, index)) + found.html;
    done = found.end;
  }
  return html + escapeHtml(text.slice(done));
}

/** With these begins all that is more than plain text. */
const SIGNS = /[\\\n`[!<&*_~h@A-Z]/g;

/** Undefined for a sign that means nothing but itself. */
function foundAt(line: Line, i: number): Found | undefined {
  switch (line.text[i]) {
    case "\\":
      return escapedAt(line, i);
    case "\n":
      return { html: "<br>", end: i + 1 };
    case "`":
      return codeSpanAt(line, i);
    case "[":
    case "!":
      return linkAt(line, i);
    case "<":
      return breakAt(line, i) ?? addressInAnglesAt(line, i);
    case "&":
      return entityAt(line, i);
    case "*":
    case "_":
    case "~":
      return emphasisAt(line, i);
    case "@":
      return personAt(line, i);
    case "h":
    case "H":
      return bareUrlAt(line, i) ?? issueAt(line, i);
    default:
      return issueAt(line, i);
  }
}

function matchAt(pattern: RegExp, text: string, i: number): string[] {
  pattern.lastIndex = i;
  return pattern.exec(text) ?? [];
}

function escapedAt({ text }: Line, i: number): Found | undefined {
  const mark = text[i + 1] ?? "";
  return PUNCTUATION.test(mark) ? { html: escapeHtml(mark), end: i + 2 } : undefined;
}

function codeSpanAt({ text, codeAt }: Line, i: number): Found {
  const { marks, end } = codeAt(i);
  if (end === undefined) return { html: text.slice(i, i + marks), end: i + marks };
  const code = text.slice(i + marks, end - marks).replace(/\n/g, " ");
  // One space on each side is there to part the code from its marks.
  const isParted = code.length > 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim() !== "";
  return { html: `<code>${escapeHtml(isParted ? code.slice(1, -1) : code)}</code>`, end };
}

/** [words](address), or ![words](address) for a picture. */
function linkAt({ text, links, bracketEnd, within }: Line, i: number): Found | undefined {
  const isPicture = text[i] === "!";
  const open = isPicture ? i + 1 : i;
  const close = bracketEnd(open);
  const destination = close === undefined ? undefined : destinationAt(text, close + 1);
  if (!destination) return undefined;
  const { address, end } = destination;
  const words = text.slice(open + 1, close);
  const picture = isPicture ? links.picture(address, words) : undefined;
  if (picture) return { html: picture, end };
  const target = links.target(address);
  if (!target) return { html: within(words || address), end };
  if (!words || words === address) return { html: links.link(target), end };
  return { html: links.link(target, isPicture ? `${escapeHtml(words)} ↗` : within(words)), end };
}

function breakAt({ text }: Line, i: number): Found | undefined {
  const [tag] = matchAt(BREAK, text, i);
  return tag ? { html: "<br>", end: i + tag.length } : undefined;
}

/** <https://example.com>, or <somebody@example.com>. */
function addressInAnglesAt({ text, links }: Line, i: number): Found | undefined {
  const [all, address] = matchAt(IN_ANGLES, text, i);
  const target = address && links.target(address.includes(":") ? address : `mailto:${address}`);
  return all && target ? { html: links.link(target), end: i + all.length } : undefined;
}

function entityAt({ text }: Line, i: number): Found | undefined {
  const [all, name = ""] = matchAt(ENTITY, text, i);
  return all ? { html: escapeHtml(ENTITIES[name] ?? all), end: i + all.length } : undefined;
}

function bareUrlAt({ text, links }: Line, i: number): Found | undefined {
  const [found] = WORD.test(text[i - 1] ?? "") ? [] : matchAt(BARE_URL, text, i);
  if (!found) return undefined;
  const address = withoutSentenceMarks(found);
  const target = links.target(address);
  return { html: target ? links.link(target) : escapeHtml(address), end: i + address.length };
}

function emphasisAt({ text, emphasisEnd, within }: Line, i: number): Found {
  const sign = text[i] ?? "";
  const mark = text[i + 1] === sign ? sign + sign : sign;
  const from = i + mark.length;
  const end = mark === "~" ? undefined : emphasisEnd(i, mark);
  if (end === undefined) return { html: mark, end: from };
  const tag = sign === "~" ? "del" : mark.length === 2 ? "strong" : "em";
  return { html: `<${tag}>${within(text.slice(from, end))}</${tag}>`, end: end + mark.length };
}

/** "@Sam", but not what stands in an address like sam@example.com. */
function personAt({ text, links }: Line, i: number): Found | undefined {
  const found = WORD.test(text[i - 1] ?? "") ? undefined : links.person(text, i);
  return found && { html: found.html, end: i + found.length };
}

function issueAt({ text, links }: Line, i: number): Found | undefined {
  const [key] = /[A-Za-z0-9_/-]/.test(text[i - 1] ?? "") ? [] : matchAt(ISSUE_KEY, text, i);
  const html = key && links.issue(key);
  return html ? { html, end: i + key.length } : undefined;
}
