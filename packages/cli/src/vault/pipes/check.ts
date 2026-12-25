import { ArtifactError } from "../../error.ts";
import { shellQuote } from "../shell-quote.ts";
import { circleci } from "./circleci.ts";
import { gcloud } from "./gcloud.ts";
import { gh } from "./gh.ts";
import type { Flag, Pipe } from "./pipe.ts";
import { wrangler } from "./wrangler.ts";

/** Every command that a value may be piped into. Another one is a file like these, and its place here. */
const PIPES: readonly Pipe[] = [gcloud, gh, wrangler, circleci];

/** The first word of an allowed command, and how each is written, for tool descriptions and error messages. */
export const ALLOWED_TOOLS: readonly string[] = PIPES.map((pipe) => pipe.tool);
export const ALLOWED_USES: readonly string[] = PIPES.map((pipe) => pipe.usage);

export interface CheckedCommand {
  pipe: Pipe;
  /** What the tool is given, rebuilt from the checked words. */
  args: string[];
  /** The command for messages, e.g. `gh secret set API_KEY --repo owner/repo`. */
  display: string;
}

function refuse(problem: string): never {
  throw new ArtifactError(
    `${problem}\nA vault value can be piped only into:\n${ALLOWED_USES.map((u) => `  ${u}`).join("\n")}\n` +
      "To use it another way, the user can run `artifact vault use <collection> <name> --out <file>` in a terminal.",
    "bad_command",
  );
}

/** Checks a command word by word and returns what to run. Whatever is not among the rules of its pipe is refused. */
export function checkCommand(command: readonly string[]): CheckedCommand {
  const [tool, ...rest] = command;
  if (!tool || !ALLOWED_TOOLS.includes(tool)) refuse(`A value cannot be piped into "${tool ?? ""}".`);
  if (command.length > 32 || command.some((word) => word.length > 1000))
    refuse("The command is longer than any allowed use.");
  const shown = command.map(shellQuote).join(" ");
  const pipe = PIPES.find((p) => p.tool === tool && p.words.every((word, i) => rest[i] === word));
  if (!pipe) refuse(`"${shown}" is not one of the uses a value can be piped into.`);

  const { positionals, flags } = readWords(pipe, rest.slice(pipe.words.length));
  const layout = pipe.positionals.find((l) => l.length === positionals.length);
  if (!layout) refuse(`"${shown}" does not fit: ${pipe.usage}`);
  layout.forEach((p, i) => {
    if (!p.pattern.test(positionals[i]!)) refuse(`"${positionals[i]}" is not ${p.hint} (${pipe.usage}).`);
  });
  const has = (name: string) => [...flags.keys()].some((flag) => flag.names[0] === name);
  const problem = pipe.check?.(has, positionals.length);
  if (problem) refuse(problem);

  const args = [...pipe.words, ...positionals, ...(pipe.fixed ?? [])];
  for (const [flag, value] of flags) {
    if (flag.implied) continue;
    args.push(flag.names[0]!);
    if (value !== true) args.push(value);
  }
  return { pipe, args, display: [tool, ...args].map(shellQuote).join(" ") };
}

/** Tells the words after the subcommand apart: --flag, --flag=value or --flag value, a short flag only as -x value, and positionals. */
function readWords(pipe: Pipe, words: string[]): { positionals: string[]; flags: Map<Flag, string | true> } {
  const positionals: string[] = [];
  const flags = new Map<Flag, string | true>();
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (!word.startsWith("-") || word === "-") {
      positionals.push(word);
      continue;
    }
    const eq = word.startsWith("--") ? word.indexOf("=") : -1;
    const name = eq > 0 ? word.slice(0, eq) : word;
    const flag = pipe.flags.find((f) => f.names.includes(name));
    if (!flag) {
      const allowed = pipe.flags.map((f) => f.hint).join(", ");
      refuse(`${name} is not allowed in "${[pipe.tool, ...pipe.words].join(" ")}" (allowed: ${allowed}).`);
    }
    if (flags.has(flag)) refuse(`${flag.names[0]} is given twice.`);
    if (!flag.value) {
      if (eq > 0) refuse(`${flag.names[0]} takes no value.`);
      flags.set(flag, true);
      continue;
    }
    const value = eq > 0 ? word.slice(eq + 1) : words[++i];
    if (value === undefined || !flag.value.test(value))
      refuse(`${value === undefined ? "Nothing" : `"${value}"`} is not a value for ${flag.hint}.`);
    flags.set(flag, value);
  }
  return { positionals, flags };
}
