import { readFileSync } from "node:fs";
import { ArtifactError } from "../error.ts";
import { type Given, orEmpty, value } from "../options.ts";

/** How the commands under `artifact issue` are named, and how they read their lines. */

/** Each with other words for it. */
const VERBS = {
  list: ["ls"],
  show: ["view", "read"],
  new: ["create"],
  edit: ["update"],
  start: [],
  done: ["close"],
  comment: [],
  ask: [],
  answer: ["decide"],
  projects: [],
  pulse: [],
  milestone: [],
  connect: [],
  sync: [],
  import: [],
} satisfies Record<string, string[]>;
export type Verb = keyof typeof VERBS;

/** The command that a word names. */
export const verbNamed = (word: string): Verb | undefined =>
  (Object.keys(VERBS) as Verb[]).find((verb) => verb === word || (VERBS[verb] as string[]).includes(word));

const NAMES_ISSUE = /^(#?[A-Za-z][A-Za-z0-9]{1,9}-\d+|#?\d+|https?:\/\/\S+)$/;
/** The command that a word asks for: an issue alone is shown. */
export const verbOf = (word: string): Verb | undefined =>
  verbNamed(word) ?? (NAMES_ISSUE.test(word) ? "show" : undefined);

const wrong = (message: string) => new ArtifactError(message, "bad_args");

/** What to throw at a line that does not say what its command needs. */
export const usage = (what: string) => wrong(`Usage: artifact issue ${what}. Run \`artifact issue --help\`.`);

export const unknownVerb = (word: string) =>
  usage(`${Object.keys(VERBS).join("|")} — there is no "${word.slice(0, 40)}"`);

/** The issue that a command is about, when it takes nothing else but options. */
export function onlyIssue(verb: Verb, words: string[], needs = ""): string {
  const [key, next, ...more] = words;
  if (key === undefined) throw usage(`${verb} <key>${needs}`);
  if (next === undefined) return key;
  const then = verbNamed(next);
  if (then) throw wrong(`Write what to do first: artifact issue ${then} ${key}`);
  const rest = [next, ...more].join(" ").trim().slice(0, 60);
  throw wrong(
    `\`artifact issue ${verb}\` takes one issue; what is "${rest}"? To say something under it: artifact issue comment ${key} <text…>`,
  );
}

/** The options for a text that is long. */
export const BODY = { body: orEmpty(value), "body-file": value };

/** The text of --body or --body-file ("-": what is piped in). */
export function bodyOf(o: Given<typeof BODY>): string | undefined {
  const file = o["body-file"];
  if (file === undefined) return o.body;
  if (o.body !== undefined) throw wrong("Give the text with --body or with --body-file, not both.");
  try {
    return readFileSync(file === "-" ? 0 : file, "utf8");
  } catch {
    throw new ArtifactError(`--body-file: ${file} cannot be read.`, "file_not_found");
  }
}

/** The issue and the text that a command writes under it: as words, or as above. */
export function issueAndText(
  verb: Verb,
  what: string,
  { words: [key, ...words], options }: { words: string[]; options: Given<typeof BODY> },
): [key: string, text: string] {
  const needed = usage(`${verb} <key> <${what}…>`);
  if (key === undefined) throw needed;
  const inline = words.join(" ").trim();
  const long = bodyOf(options);
  if (inline && long !== undefined) throw wrong(`Give the ${what} once: as words, or with --body or --body-file.`);
  const text = long ?? inline;
  if (!text.trim()) throw needed;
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
