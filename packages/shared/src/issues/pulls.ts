/** Which issues a pull request or a commit is for, by what is written on it. */
import { linesOutsideCode } from "./code-blocks.ts";

/** closes: merging ends the issue. contributes: it belongs to the issue, which goes on after it. relates: it is only linked. */
export type PullRelation = "closes" | "contributes" | "relates";
type Said = PullRelation | "skip";

const WORDS: Record<Said, string> = {
  closes:
    "close[sd]?|closing|fix(?:e[sd])?|fixing|resolve[sd]?|resolving|complete[sd]?|completing|implement(?:s|ed|ing)?|linear issue",
  contributes: "refs?|references|part of|contributes to|towards?",
  relates: "relates to|related to",
  skip: "skip|ignore",
};
/** When a text says several things of an issue, the strongest counts. */
const STRENGTH: Record<Said, number> = { relates: 1, contributes: 2, closes: 3, skip: 4 };

/** "har-2.3.1" is a version. */
const KEY = "[a-z][a-z0-9]{1,9}-\\d{1,7}(?![a-z0-9]|\\.\\d)";
/** What an address is made of. A bracket or a letter of another script ends it, as in "…/HAR-6（HAR-7 is another）". */
const IN_ADDRESS = "[\\w\\-.~:/?#@!$&'*+;=%]";
/** An issue's address. Only its /issue/<KEY> names one: what comes after is a title, which may name others. */
const issueAddress = (group: "(" | "(?:"): string =>
  `https?:\\/\\/${IN_ADDRESS}{1,300}?\\/issues?\\/${group}${KEY})(?:[/?#]${IN_ADDRESS}{0,2000})?`;
/** An issue as a text names it: a link whose words begin with it, "[HAR-6: Pay](https://…)", its address, or "HAR-6". */
const oneIssue = (group: "(" | "(?:"): string =>
  `(?:\\[${group}${KEY})[^\\]\\n]{0,300}\\]\\([^)\\s]{0,2000}\\)|[[#]?(?:${issueAddress(group)}|${group}${KEY})))`;
/** On one line: a heading "What this fixes" says nothing about the issue that the next paragraph begins with. */
const GAP = "[^\\S\\n]{0,20}";
const NAMED = new RegExp(
  `(?<![\\w-])(${Object.values(WORDS).join("|")})(?![\\w-])${GAP}[:：]?${GAP}(${oneIssue("(?:")}(?:${GAP}(?:,${GAP}and\\b|and\\b|[,，、・&/と])${GAP}${oneIssue("(?:")})*)`,
  "gi",
);
const EACH = new RegExp(oneIssue("("), "gi");
const KEYS = new RegExp(`(?<![a-z0-9])(${KEY})`, "gi");
const ADDRESS = new RegExp(`https?:\\/\\/${IN_ADDRESS}*`, "gi");
const ISSUE_ADDRESS = new RegExp(issueAddress("("), "i");
/** "This does not close HAR-1" */
const NOT = /(?:\b(?:not|never|without)|n['’]t)(?:\s(?:yet|fully|completely))?\s$/i;
/** It takes another one back. */
const REVERT = /^\s*Revert "/;

/** "har-012" → "HAR-12" */
function normal(key: string): string {
  const dash = key.lastIndexOf("-");
  return `${key.slice(0, dash).toUpperCase()}-${Number(key.slice(dash + 1))}`;
}

/** Tells the issues of projects that have one of the keys from "utf-8" and "fix-2". */
function amongProjects(known: Iterable<string>): (key: string) => boolean {
  const keys = new Set(known);
  return (key) => keys.has(key.slice(0, key.lastIndexOf("-")));
}

/** The issues that a branch or a title names: by their keys alone, or by their addresses. */
function keysIn(text: string): string[] {
  const keys: string[] = [];
  const rest = text.replace(ADDRESS, (address) => {
    const key = ISSUE_ADDRESS.exec(address)?.[1];
    if (key) keys.push(normal(key));
    return " ";
  });
  for (const [, key] of rest.matchAll(KEYS)) keys.push(normal(key!));
  return keys;
}

/** A Markdown text without its comments (a template's "<!-- Closes HAR-1 -->"), its code and its bold marks. */
function proseOf(text: string): string {
  let shown = "";
  for (let at = 0; at < text.length; ) {
    const open = text.indexOf("<!--", at);
    if (open < 0) {
      shown += text.slice(at);
      break;
    }
    shown += `${text.slice(at, open)} `;
    const close = text.indexOf("-->", open);
    if (close < 0) break;
    at = close + 3;
  }
  return linesOutsideCode(shown)
    .map((line) => line.text.replace(/`[^`]*`/g, " ").replace(/\*\*|__/g, ""))
    .join("\n");
}

function saidWith(words: string): Said {
  const one = words.replace(/\s+/g, " ");
  const all: Said[] = ["closes", "contributes", "relates"];
  return all.find((said) => new RegExp(`^(?:${WORDS[said]})$`, "i").test(one)) ?? "skip";
}

/** What a text says of issues in so many words ("Closes HAR-1, HAR-2", "Part of HAR-26"). */
function saidOfIssues(text: string): Map<string, Said> {
  const out = new Map<string, Said>();
  const prose = proseOf(text);
  for (const { index, 1: words, 2: issues } of prose.matchAll(NAMED)) {
    const denied = NOT.test(prose.slice(Math.max(0, index - 24), index));
    const said = saidWith(words!);
    const relation = said === "closes" && denied ? "contributes" : said;
    for (const [, inLink, inAddress, alone] of issues!.matchAll(EACH)) {
      const key = normal(inLink ?? inAddress ?? alone!);
      const before = out.get(key);
      if (!before || STRENGTH[relation] > STRENGTH[before]) out.set(key, relation);
    }
  }
  return out;
}

/**
 * The issues a pull request is for, as Linear reads them: one in the branch's name or the title ends when it is
 * merged; the title and the description can say otherwise ("Closes", "Part of", "Related to", "Skip"), and what they
 * say counts. One that takes another back names that one's issues in its branch and title, and ends none of them.
 * `known`: the keys that projects have, so that "utf-8" and "fix-2" are not taken for issues.
 */
export function pullIssues(
  pull: { title: string; body?: string | null; branch: string },
  known: Iterable<string>,
): Map<string, PullRelation> {
  const isIssue = amongProjects(known);
  const said = saidOfIssues(`${pull.title}\n${pull.body ?? ""}`);
  const takesBack = REVERT.test(pull.title) || /^revert-\d+-/.test(pull.branch);
  const out = new Map<string, PullRelation>();
  for (const key of [...keysIn(pull.branch), ...keysIn(pull.title)])
    if (isIssue(key) && !said.has(key)) out.set(key, takesBack ? "relates" : "closes");
  for (const [key, relation] of said) if (relation !== "skip" && isIssue(key)) out.set(key, relation);
  return out;
}

/** The issues that the message of a commit names in so many words; a bare number in it is not enough. */
export function commitIssues(message: string, known: Iterable<string>): Map<string, PullRelation> {
  const out = new Map<string, PullRelation>();
  if (REVERT.test(message)) return out;
  const isIssue = amongProjects(known);
  for (const [key, relation] of saidOfIssues(message)) if (relation !== "skip" && isIssue(key)) out.set(key, relation);
  return out;
}
