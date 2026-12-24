import { type ParseArgsConfig, parseArgs } from "node:util";
import { ArtifactError } from "./error.ts";

interface Value {
  readonly type: "string";
  readonly mayBeEmpty?: true;
}
interface Values extends Value {
  readonly multiple: true;
}
interface Flag {
  readonly type: "boolean";
}
export type Options = Readonly<Record<string, Value | Values | Flag>>;

/** The kinds of options: with a value, with one each time it is given, and with none. */
export const value: Value = { type: "string" };
export const values: Values = { type: "string", multiple: true };
export const flag: Flag = { type: "boolean" };
/**
 * One whose empty value takes something away: a page's labels, a description. For any other option it is a mistake,
 * often a variable that was not set.
 */
export const orEmpty = <K extends Value>(kind: K): K => ({ ...kind, mayBeEmpty: true });

type ValueOf<K> = K extends Flag ? boolean : K extends Values ? string[] : string;
/** What a line gives for some options. */
export type Given<O extends Options> = { [Name in keyof O]?: ValueOf<O[Name]> };
type Words<Least extends number> = Least extends 1
  ? [string, ...string[]]
  : Least extends 2
    ? [string, string, ...string[]]
    : Least extends 3
      ? [string, string, string, ...string[]]
      : string[];

/** What a command says of its line. */
export interface Syntax<O extends Options = Options, Least extends number = number> {
  /** The words that name it: "vault target add". */
  name: string;
  /** How many words it needs after its name, and how many it takes at most; none, if not given. */
  words?: readonly [least: Least, most: number];
  /** How it is written, for those who leave out what it needs. */
  usage?: string;
  /** Its options besides those that every command takes. */
  options?: O;
}

/** What a line gives a command. */
export interface Line<O extends Options = Options, Least extends number = number> {
  /** The words after its name. */
  words: Words<Least>;
  options: Given<O>;
  /** What to throw when they make no sense together. */
  usage(): ArtifactError;
}

/** Not --help: it is answered before a command line is read (help.ts), so that nothing can take it and go on. */
const EVERY_COMMAND: Options = { profile: value, json: flag };

const wrong = (message: string) => new ArtifactError(message, "bad_args");

/**
 * What a line gives a command, by the words after its name. What the command does not take is refused before anything
 * happens: an option that does nothing looks as if it had worked.
 */
export function lineOf<O extends Options, Least extends number>(
  command: Syntax<O, Least>,
  words: string[],
  { values: options, tokens }: ReturnType<typeof parseLine>,
): Line<O, Least> {
  const name = `artifact ${command.name}`;
  const own = Object.keys(command.options ?? {}).map((o) => `--${o}`);
  const takes: Options = { ...EVERY_COMMAND, ...command.options };
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option") continue;
    const kind = takes[token.name];
    if (!kind) throw wrong(`\`${name}\` does not take --${token.name}: it takes ${own.join(", ") || "none"}.`);
    if (seen.has(token.name) && token.name !== "json" && !("multiple" in kind))
      throw wrong(`--${token.name} is there twice; give it once.`);
    if (token.value !== undefined && !token.value.trim() && !("mayBeEmpty" in kind))
      throw wrong(`--${token.name} needs a value.`);
    seen.add(token.name);
  }
  const [least, most] = command.words ?? [0, 0];
  // The words themselves are left out: one too many may be a value that belongs in a file.
  if (words.length > most)
    throw wrong(
      `\`${name}\` takes ${["no word", "one word"][most] ?? `${most} words`} after it, not ${words.length}. \`${name} --help\` shows which.`,
    );
  const usage = () => wrong(`Usage: artifact ${command.usage ?? command.name}`);
  // An empty word is as good as none.
  if (words.slice(0, least).filter(Boolean).length < least) throw usage();
  // They were read by these very options, and as many words as it needs are there.
  return { words, options, usage } as Line<O, Least>;
}

/**
 * The options of the command line and which command takes them (those of `artifact issue …` are in
 * commands/issue.ts). What a command does not take it refuses before anything happens: an option that
 * does nothing looks as if it had worked.
 */

export const OPTIONS = {
  host: value,
  name: value,
  "skip-login": flag,
  agent: value,
  browser: value,
  "no-browser": flag,
  title: value,
  description: value,
  url: value,
  file: values,
  "allow-connect": values,
  project: value,
  parent: value,
  labels: value,
  prune: flag,
  none: flag,
  limit: value,
  label: value,
  all: flag,
  "reply-to": value,
  resolve: flag,
  position: value,
  version: value,
  hours: value,
  key: values,
  from: value,
  generate: flag,
  bytes: value,
  stdin: flag,
  out: value,
  run: flag,
  reveal: flag,
  "used-by": value,
  "recovery-key": value,
  "recovery-key-file": value,
  "plaintext-ok": flag,
  "dry-run": flag,
  force: flag,
  only: value,
  "no-verify": flag,
  replace: flag,
  profile: value,
  json: flag,
} as const;
type Option = keyof typeof OPTIONS;

const ANY = Infinity;

/** How many words each command takes at most after its name, and which options besides those of every command. */
const TAKES = {
  help: [ANY],
  version: [0],
  mcp: [0],
  login: [0, "host", "name", "browser", "no-browser"],
  setup: [0, "host", "name", "browser", "no-browser", "skip-login", "agent"],
  "install-skills": [0, "agent"],
  uninstall: [0, "agent"],
  open: [1, "browser", "no-browser"],
  status: [1],
  publish: [1, "title", "description", "url", "file", "allow-connect", "project", "parent", "labels", "prune"],
  design: [0, "project", "none"],
  list: [0, "limit", "project", "none", "label"],
  labels: [ANY],
  projects: [0],
  comments: [1, "all"],
  comment: [ANY, "reply-to", "resolve"],
  activity: [0, "project", "limit"],
  reindex: [0],
  search: [ANY, "limit"],
  move: [2, "project", "none", "parent", "position"],
  read: [2, "version"],
  delete: [1],
  "secret share": [1, "label", "key", "hours"],
  "secret request": [0, "label", "hours"],
  "secret status": [1, "limit"],
  "secret send": [2, "key"],
  "secret delete": [1],
  "vault init": [0],
  "vault key": [0, "replace"],
  "vault devices": [0],
  "vault create": [1],
  "vault list": [1],
  "vault show": [2],
  "vault put": [2, "from", "generate", "bytes", "stdin", "description", "used-by"],
  "vault use": [ANY, "out", "run", "reveal", "version"],
  "vault ledger": [2, "description", "used-by"],
  "vault grant": [2],
  "vault revoke": [2],
  "vault rotate": [1],
  "vault destroy": [2, "version"],
  "vault recover": [0, "recovery-key", "recovery-key-file"],
  "vault target add": [3, "plaintext-ok"],
  "vault target remove": [3],
  "vault target list": [2],
  "vault status": [1],
  "vault push": [2, "dry-run", "force", "only", "no-verify"],
  "vault import": [3, "description", "used-by"],
} as const satisfies Record<string, readonly [words: number, ...options: Option[]]>;

/** What every command takes. Not --help: it is answered before a command line is read (help.ts), so that nothing can take it and go on. */
export const EVERY = ["profile", "json"];
/** Empty, these take something away: a page's labels, a description. Any other option without its value is a mistake, often a variable that was not set. */
const MAY_BE_EMPTY = ["labels", "description", "used-by", "body"];
/** Here it stands for no project at all, where a new page would go into the one named after the repository. */
const mayBeEmpty = (command: string, option: string) =>
  MAY_BE_EMPTY.includes(option) || (command === "artifact publish" && option === "project");

const no = (message: string): never => {
  throw new ArtifactError(message, "bad_args");
};

type Config = NonNullable<ParseArgsConfig["options"]>;

/** Reads a command line. What Node finds wrong with it becomes a line for the person. */
export function parseLine<const T extends Config>(args: string[], options: T) {
  try {
    return parseArgs({ args, options, allowPositionals: true, tokens: true });
  } catch (e) {
    if (!(e as { code?: string }).code?.startsWith("ERR_PARSE_ARGS_")) throw e;
    return no((e as Error).message.replace(/\s*\n\s*/g, " "));
  }
}

/**
 * Refuses an option that a command does not take, one that is there twice, and one whose value is empty.
 * `meant` may say what does what was probably meant.
 */
export function checkOptions(
  command: string,
  takes: readonly string[],
  given: {
    tokens: readonly { kind: string; name?: string; value?: string | undefined }[];
    options: Config;
    meant?: (option: string) => string | undefined;
  },
): void {
  const seen = new Set<string>();
  for (const { kind, name, value } of given.tokens) {
    if (kind !== "option" || !name) continue;
    if (!EVERY.includes(name) && !takes.includes(name)) {
      no(
        `\`${command}\` does not take --${name}: ${given.meant?.(name) ?? (takes.length ? `it takes ${takes.map((o) => `--${o}`).join(", ")}` : "it takes none")}.`,
      );
    }
    if (seen.has(name) && name !== "json" && !given.options[name]?.multiple)
      no(`--${name} is there twice; give it once.`);
    if (value !== undefined && !value.trim() && !mayBeEmpty(command, name)) no(`--${name} needs a value.`);
    seen.add(name);
  }
}

/** The options that a command takes, named by its words (and maybe more after them); undefined when there is no such command. */
export function takenBy(
  words: readonly string[],
): { command: string; words: number; options: readonly string[] } | undefined {
  for (const n of [3, 2, 1]) {
    const command = words.slice(0, n).join(" ");
    if (!Object.hasOwn(TAKES, command)) continue;
    const [most, ...options] = TAKES[command as keyof typeof TAKES];
    return { command, words: most, options };
  }
  return undefined;
}

/** Reads the command line of every command but `artifact issue …`, and refuses what the command does not take. */
export function parseCommand(args: string[]) {
  const { values, positionals, tokens } = parseLine(args, OPTIONS);
  const taken = takenBy(positionals);
  if (taken) {
    const command = `artifact ${taken.command}`;
    checkOptions(command, taken.options, { tokens, options: OPTIONS });
    const words = positionals.length - taken.command.split(" ").length;
    // The words themselves are left out: one too many may be a value that belongs in a file.
    if (words > taken.words)
      no(
        `\`${command}\` takes ${["no word", "one word"][taken.words] ?? `${taken.words} words`} after it, not ${words}. \`${command} --help\` shows which.`,
      );
  }
  return { values, positionals };
}

/** The number of --limit, --version, …; undefined when the option is not there. */
export function numberOf(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : no(`--${name} takes a number.`);
}
