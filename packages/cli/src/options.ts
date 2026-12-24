import { type ParseArgsConfig, parseArgs } from "node:util";
import { ArtifactError } from "./client.ts";

/**
 * The options of the command line and which command takes them (those of `artifact issue …` are in
 * commands/issue.ts). What a command does not take it refuses before anything happens: an option that
 * does nothing looks as if it had worked.
 */

const text = { type: "string" } as const;
const many = { type: "string", multiple: true } as const;
const yes = { type: "boolean" } as const;

export const OPTIONS = {
  host: text,
  name: text,
  "skip-login": yes,
  agent: text,
  browser: text,
  "no-browser": yes,
  title: text,
  description: text,
  url: text,
  file: many,
  "allow-connect": many,
  project: text,
  parent: text,
  labels: text,
  prune: yes,
  none: yes,
  limit: text,
  label: text,
  all: yes,
  "reply-to": text,
  resolve: yes,
  position: text,
  version: text,
  hours: text,
  key: many,
  from: text,
  generate: yes,
  bytes: text,
  stdin: yes,
  out: text,
  run: yes,
  reveal: yes,
  "used-by": text,
  "recovery-key": text,
  "recovery-key-file": text,
  "plaintext-ok": yes,
  "dry-run": yes,
  force: yes,
  only: text,
  "no-verify": yes,
  replace: yes,
  profile: text,
  json: yes,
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
