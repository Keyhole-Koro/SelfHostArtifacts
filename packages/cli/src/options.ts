import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { badArgs, CommandError } from "./error.ts";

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
  /** Its own lines of the help tell its options: what the help says of an option of the same name is about others. */
  optionsTold?: true;
}

/** What a line gives a command. */
export interface Line<O extends Options = Options, Least extends number = number> {
  /** The words after its name. */
  words: Words<Least>;
  /** Its own options, and with them those that every command takes: name what is sent on. */
  options: Given<O>;
  /** What to throw when they make no sense together. */
  usage(): CommandError;
}

/** What every command takes. Not --help: it is answered before a command line is read, so that nothing can take it and go on. */
export const EVERY_COMMAND: Options = { profile: value, json: flag };

/**
 * What a line gives a command, by the words after its name. What the command does not take is refused before anything
 * happens: an option that does nothing looks as if it had worked. `instead` may say what does what was probably meant.
 */
export function lineOf<O extends Options, Least extends number>(
  command: Syntax<O, Least>,
  words: string[],
  { values: options, tokens }: ReturnType<typeof parseLine>,
  instead?: (option: string) => string | undefined,
): Line<O, Least> {
  const name = `codesk ${command.name}`;
  const takes: Options = { ...EVERY_COMMAND, ...command.options };
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option") continue;
    const kind = takes[token.name];
    if (!kind) {
      const own = Object.keys(command.options ?? {}).map((o) => `--${o}`);
      const hint = instead?.(token.name) ?? `it takes ${own.join(", ") || "none"}`;
      throw badArgs(`\`${name}\` does not take --${token.name}: ${hint}.`);
    }
    if (seen.has(token.name) && token.name !== "json" && !("multiple" in kind))
      throw badArgs(`--${token.name} is there twice; give it once.`);
    if (token.value !== undefined && !token.value.trim() && !("mayBeEmpty" in kind))
      throw badArgs(`--${token.name} needs a value.`);
    seen.add(token.name);
  }
  const [least, most] = command.words ?? [0, 0];
  // The words themselves are left out: one too many may be a value that belongs in a file.
  if (words.length > most)
    throw badArgs(
      `\`${name}\` takes ${["no word", "one word"][most] ?? `${most} words`} after it, not ${words.length}. \`${name} --help\` shows which.`,
    );
  const usage = () => badArgs(`Usage: codesk ${command.usage ?? command.name}`);
  // An empty word is as good as none.
  if (words.slice(0, least).filter(Boolean).length < least) throw usage();
  // Another command may take several of what this one takes once.
  const own = Object.entries(options).map(([name, given]) => {
    const once = Array.isArray(given) && !("multiple" in takes[name]!);
    return [name, once ? given[0] : given];
  });
  // They were read by these very options, and as many words as it needs are there.
  return { words, options: Object.fromEntries(own), usage } as Line<O, Least>;
}

/** All options of several commands. One that any of them takes several times is read so: lineOf() gives the others one. */
export function optionsOf(commands: readonly Syntax[]): Options {
  const kinds = commands.flatMap(({ options = {} }) => Object.entries(options));
  const several = kinds.filter(([, kind]) => "multiple" in kind);
  return { ...EVERY_COMMAND, ...Object.fromEntries([...kinds, ...several]) };
}

/** Reads a command line. What Node finds wrong with it becomes a line for the person. */
export function parseLine(args: string[], options: Options) {
  try {
    return parseArgs({ args, options, allowPositionals: true, tokens: true });
  } catch (e) {
    if (!(e as { code?: string }).code?.startsWith("ERR_PARSE_ARGS_")) throw e;
    throw badArgs((e as Error).message.replace(/\s*\n\s*/g, " "));
  }
}

/** The words of a command line, whatever is wrong with its options. */
export const wordsIn = (args: string[], options: Options): string[] =>
  parseArgs({ args, options, allowPositionals: true, strict: false }).positionals;

/** The number of --limit, --version, …; undefined when the option is not there. */
export function numberOf(value: string | undefined, name: string, least = 1): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < least) throw badArgs(`--${name} takes a number.`);
  return n;
}

/** The text in the file of --body-file, --steps, … ("-": what is piped in); undefined when the option is not there. */
export function fileOf(file: string | undefined, name: string): string | undefined {
  if (file === undefined) return undefined;
  try {
    return readFileSync(file === "-" ? 0 : file, "utf8");
  } catch {
    throw new CommandError(
      `--${name} takes a file, or - for what is piped in; ${file} cannot be read.`,
      "file_not_found",
    );
  }
}
