import { badArgs } from "../error.ts";
import { fileOf, type Given, orEmpty, value } from "../options.ts";

/** How the commands under `codesk issue` are named, and how they read their lines. */

/** Each with other words for it. */
const VERBS = {
  list: ["ls"],
  show: ["view", "read"],
  new: ["create"],
  edit: ["update"],
  start: [],
  done: ["close"],
  next: [],
  comment: [],
  ask: [],
  answer: ["decide"],
  projects: [],
  pulse: [],
  milestone: [],
  connect: [],
  sync: [],
  import: [],
  work: [],
  deck: [],
  takes: [],
} satisfies Record<string, string[]>;
export type Verb = keyof typeof VERBS;

/** The command that a word names. */
export const verbNamed = (word: string): Verb | undefined =>
  (Object.keys(VERBS) as Verb[]).find((verb) => verb === word || (VERBS[verb] as string[]).includes(word));

const NAMES_ISSUE = /^(#?[A-Za-z][A-Za-z0-9]{1,9}-\d+|#?\d+|https?:\/\/\S+)$/;
/** The command that a word asks for: an issue alone is shown. */
export const verbOf = (word: string): Verb | undefined =>
  verbNamed(word) ?? (NAMES_ISSUE.test(word) ? "show" : undefined);

/** What to throw at a line that does not say what its command needs. */
export const usage = (what: string) => badArgs(`Usage: codesk issue ${what}. Run \`codesk issue --help\`.`);

export const unknownVerb = (word: string) =>
  usage(`${Object.keys(VERBS).join("|")} — there is no "${word.slice(0, 40)}"`);

/** The issue that a command is about, when it takes nothing else but options. */
export function onlyIssue(verb: Verb, words: string[], needs = ""): string {
  const [key, next, ...more] = words;
  if (key === undefined) throw usage(`${verb} <key>${needs}`);
  if (next === undefined) return key;
  const then = verbNamed(next);
  if (then) throw badArgs(`Write what to do first: codesk issue ${then} ${key}`);
  const rest = [next, ...more].join(" ").trim().slice(0, 60);
  throw badArgs(
    `\`codesk issue ${verb}\` takes one issue; what is "${rest}"? To say something under it: codesk issue comment ${key} <text…>`,
  );
}

/** The options for a text that is long. */
export const BODY = { body: orEmpty(value), "body-file": value };

/** The text of --body or --body-file. */
export function bodyOf(o: Given<typeof BODY>): string | undefined {
  if (o.body !== undefined && o["body-file"] !== undefined)
    throw badArgs("Give the text with --body or with --body-file, not both.");
  return o.body ?? fileOf(o["body-file"], "body-file");
}

type TextLine = { words: string[]; options: Given<typeof BODY> };

/** The text that a line has after the issue: as words, or as above; undefined when there is none. */
export function textAfterIssue(what: string, { words: [, ...words], options }: TextLine): string | undefined {
  const inline = words.join(" ").trim();
  const long = bodyOf(options);
  if (inline && long !== undefined) throw badArgs(`Give the ${what} once: as words, or with --body or --body-file.`);
  const text = long ?? inline;
  return text.trim() ? text : undefined;
}

/** The issue and the text that a command writes under it. */
export function issueAndText(verb: Verb, what: string, line: TextLine): [key: string, text: string] {
  const [key] = line.words;
  const text = key === undefined ? undefined : textAfterIssue(what, line);
  if (key === undefined || text === undefined) throw usage(`${verb} <key> <${what}…>`);
  return [key, text];
}

/** Several of a kind, given one by one or with commas between them. */
export function each(...given: (string[] | undefined)[]): string[] | undefined {
  if (!given.some(Boolean)) return undefined;
  return given
    .flatMap((g) => g ?? [])
    .flatMap((x) => x.split(","))
    .map((x) => x.trim())
    .filter(Boolean);
}

/** "none" takes a value away. */
export const orNone = (s: string | undefined) => (s === "none" ? null : s);

/** Leaves out what was not given, so that it is not sent as an empty change. */
export const given = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
