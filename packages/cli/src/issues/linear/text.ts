import type { LinearTeam } from "./read.ts";

/** Texts written at Linear, as they read here. */

const CODE =
  "(?<code>^ {0,3}(?<fence>`{3,}|~{3,})[^\\n]*[\\s\\S]*?(?:\\n {0,3}\\k<fence>[`~]*[^\\S\\n]*(?=\\n|$)|$(?![\\s\\S]))|`[^`\\n]*`)";
const LINK =
  '(?<image>!?)\\[(?<label>(?:\\\\.|[^\\[\\]\\\\])*)\\]\\((?:<(?<angle>[^<>\\n]*)>|(?<plain>[^()\\s]*))(?:\\s+"[^"\\n]*")?\\)';
/** The words of a title in an address, which may be of any script. */
const SLUG = "[\\p{L}\\p{M}\\p{N}_%-]*";
const BARE = `<(?<auto>https?:\\/\\/(?:uploads\\.)?linear\\.app\\/[^\\s<>]*)>|(?<bare>https?:\\/\\/(?:uploads\\.)?linear\\.app\\/(?:[\\w\\-]+\\/issue\\/[A-Za-z][A-Za-z0-9]*-\\d+(?:\\/${SLUG})?)?(?:(?!https?:\\/\\/)[\\w\\-.~:\\/?#@!$&*+,;=%])*)`;
const PIECES = new RegExp(`${CODE}|${LINK}|${BARE}`, "gmu");
const ISSUE_AT = new RegExp(
  `^https?:\\/\\/linear\\.app\\/[^\\/\\s]+\\/issue\\/([A-Za-z][A-Za-z0-9]*-\\d+)(?:\\/${SLUG})?(?:[?#]\\S*)?`,
  "u",
);
const AT_LINEAR = /^https?:\/\/(?:uploads\.)?linear\.app\//;
const UPLOAD = /^https:\/\/uploads\.linear\.app\//;

/** A title as Linear writes it in the address of a review page. */
export const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");

/** An address for people to read. */
export function decoded(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

/** What PIECES finds: code, a link, or an address that stands by itself, in <…> or not. */
type Piece = Record<"code" | "image" | "label" | "angle" | "plain" | "auto" | "bare", string | undefined>;

/** An address at Linear, as it stands in a text. */
interface Address {
  url: string;
  /** The words of the link; undefined when the address stands by itself. */
  label: string | undefined;
  /** "!" when it is shown and not linked to. */
  image: string;
  /** It is the end of a link whose words have brackets of their own, which PIECES does not see as one. */
  inLink: boolean;
  /** What ends the sentence, or what is emphasized, is no part of an address that stands in it by itself. */
  after: string;
}

function addressIn(text: string, at: number, piece: Piece): Address | undefined {
  if (piece.code !== undefined) return undefined;
  const { label, bare } = piece;
  const inLink = /\]\(<?$/.test(text.slice(Math.max(0, at - 3), at));
  const after = bare !== undefined && !inLink ? /[.,:;!?*_~]*$/.exec(bare)![0] : "";
  const url = piece.angle ?? piece.plain ?? piece.auto ?? bare!.slice(0, bare!.length - after.length);
  return AT_LINEAR.test(url) ? { url, label, image: piece.image ?? "", inLink, after } : undefined;
}

export interface TextContext {
  /** The team's key: links to its issues become links to them here. */
  key: string;
  /** Files kept at Linear → where they are here. */
  files: ReadonlyMap<string, string>;
  /** The addresses of pull requests by their titles, as Linear writes titles in the addresses of its review pages. */
  pulls: ReadonlyMap<string, string>;
  /** Told of every address that still leads to Linear. */
  left?: (url: string) => void;
}

/** A file that is here now. */
function fileHere({ url, label, image, inLink, after }: Address, files: TextContext["files"]): string | undefined {
  const here = files.get(url);
  if (!here) return undefined;
  if (label !== undefined) return `${image}[${label}](${here})`;
  return inLink ? here : `[${here}](${here})${after}`;
}

/** An issue of the team, which has the same key here. */
function issueHere({ url, label, inLink, after }: Address, team: string): string | undefined {
  const own = (address: string) => {
    const key = ISSUE_AT.exec(address)?.[1]?.toUpperCase();
    return key?.startsWith(`${team}-`) ? key : undefined;
  };
  const key = own(url);
  if (!key) return undefined;
  if (label === undefined)
    return inLink ? `/issues/${key}` : key + decoded(url.slice(ISSUE_AT.exec(url)![0].length)) + after;
  // "[HAR-1](…)", or an address that was made a link together with the words after it: "[https://…/HAR-1）を見る](…)".
  if (label.toUpperCase() === key) return key;
  const said = /^(https?:\/\/linear\.app\/[^/\s]+\/issue\/[A-Za-z][A-Za-z0-9]*-\d+)(.*)$/s.exec(label);
  return said ? `${own(said[1]!) ?? key}${said[2]!.replace(/^\/[\w-]*/, "")}` : `[${label}](/issues/${key})`;
}

/** A pull request whose review page at Linear is meant: at GitHub, by its number or its title. */
function pullAtGithub({ url, label, after }: Address, pulls: TextContext["pulls"]): string | undefined {
  const review = /^https?:\/\/linear\.app\/[^/]+\/review\/(\S*?)(?:-[0-9a-f]{12})?$/.exec(url)?.[1];
  if (review === undefined) return undefined;
  const named = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(label?.replace(/\\/g, "") ?? "");
  const pull = named ? `https://github.com/${named[1]}/pull/${named[2]}` : pulls.get(decoded(review));
  return pull && (label === undefined ? pull + after : `[${label}](${pull})`);
}

/** A text as it reads here: what led to Linear leads to the same thing here, or at GitHub. Code stays as it is. */
export function textFrom(md: string, { key, files, pulls, left }: TextContext): string {
  return md.replace(PIECES, (all: string, ...rest: unknown[]) => {
    const [at, , piece] = rest.slice(-3) as [number, string, Piece];
    const address = addressIn(md, at, piece);
    if (!address) return all;
    const here = UPLOAD.test(address.url)
      ? fileHere(address, files)
      : (issueHere(address, key) ?? pullAtGithub(address, pulls));
    if (here) return here;
    left?.(address.url);
    return all;
  });
}

/** The files that a team's texts show or link to and Linear keeps. */
export function filesOf({ issues, projects }: LinearTeam): Set<string> {
  const texts = [
    ...issues.flatMap((i) => [i.description, ...i.comments.nodes.flatMap((c) => [c.quotedText, c.body])]),
    ...projects.flatMap((p) => [p.description, p.content]),
  ];
  const urls = texts.flatMap((text) =>
    text ? [...text.matchAll(PIECES)].map((m) => addressIn(text, m.index, m.groups as Piece)?.url ?? "") : [],
  );
  return new Set(urls.filter((url) => UPLOAD.test(url)));
}
