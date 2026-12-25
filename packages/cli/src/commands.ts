import { ArtifactError } from "./error.ts";
import { askedForHelp, helpFor, type Section } from "./help.ts";
import { ISSUE_COMMANDS, issueCommandOf } from "./issues/commands.ts";
import { verbOf } from "./issues/line.ts";
import { type Command, command } from "./operation.ts";
import { type Line, lineOf, optionsOf, parseLine, wordsIn } from "./options.ts";
import { PAGE_COMMANDS } from "./pages/commands.ts";
import { SECRET_COMMANDS } from "./secrets/commands.ts";
import { SETUP_COMMANDS } from "./setup/commands.ts";
import { VAULT_COMMANDS } from "./vault/commands.ts";
import { VERSION } from "./version.ts";

const mcp = command({
  name: "mcp",
  help: "  artifact mcp                      Run the stdio MCP server (agents start this themselves)",
  // Loaded only now: the server and what it checks its input with are most of the program.
  run: async () => (await import("./mcp.ts")).serveMcp(),
});

const help = command({
  name: "help",
  help: "  artifact help [command]           This text, or the part of it on a command, as with --help",
  words: [0, Infinity],
  run: async ({ words }) => console.log(helpOn(words)),
});

const version = command({
  name: "version",
  help: "  artifact version                  The version of this command, as with --version",
  run: async () => console.log(VERSION),
});

/** All commands, in the order of the help. */
export const SECTIONS: readonly Section[] = [
  { heading: "Setup", commands: SETUP_COMMANDS },
  { heading: "Pages", commands: PAGE_COMMANDS },
  { heading: "Issues", commands: ISSUE_COMMANDS },
  { heading: "Secrets (only the recipient's browser can decrypt)", commands: SECRET_COMMANDS },
  { heading: "Vault (secrets only this computer's key and the owner's key can open)", commands: VAULT_COMMANDS },
  { heading: "Agents", commands: [mcp] },
  { heading: "Help", commands: [help, version] },
];
const COMMANDS = SECTIONS.flatMap((s) => s.commands);
const OTHER_COMMANDS = COMMANDS.filter((c) => !ISSUE_COMMANDS.includes(c));

const onIssues = ([word]: string[]) => word === "issue" || word === "issues";

/** The help on what these words name. */
export function helpOn(words: string[]): string {
  if (!onIssues(words)) return helpFor(SECTIONS, words);
  const verb = verbOf(words[1] ?? "");
  return helpFor(SECTIONS, verb ? ["issue", verb] : ["issue"]);
}

/** The command that these words begin with, and the words after its name. */
function commandOf(words: string[]): { command: Command; words: string[] } {
  for (const n of [3, 2, 1]) {
    const command = OTHER_COMMANDS.find((c) => c.name === words.slice(0, n).join(" "));
    if (command) return { command, words: words.slice(n) };
  }
  for (const n of [2, 1]) {
    const group = words.slice(0, n).join(" ");
    const next = OTHER_COMMANDS.filter((c) => c.name.startsWith(`${group} `)).map((c) => c.name.split(" ")[n]);
    if (!next.length) continue;
    const more = group === "vault target" ? " <collection> <name> …" : ". Run `artifact help`.";
    throw new ArtifactError(`Usage: artifact ${group} ${[...new Set(next)].join("|")}${more}`, "bad_args");
  }
  throw new ArtifactError(`Unknown command "${words[0]}". Run \`artifact help\`.`, "bad_args");
}

/** What a command line asks for. Whatever is wrong with it is told here, before anything happens. */
export function readLine(args: string[]): { command: Command; line: Line } {
  // Alone it asks what every program is asked. With other words it says which version of a page or a secret is meant.
  if (args.length === 1 && args[0] === "--version") return readLine(["version"]);
  // An issue has labels and a key as well, and they are given in another way than those of a page or a secret.
  const issues = onIssues(wordsIn(args, optionsOf(COMMANDS)));
  const read = parseLine(args, optionsOf(issues ? ISSUE_COMMANDS : OTHER_COMMANDS));
  const { positionals: words } = read;
  // Who asks for nothing gets the help, whatever else the line says.
  if (!words.length) return { command: help, line: lineOf(help, [], { ...read, tokens: [] }) };
  if (issues) {
    const { command, words: rest, instead } = issueCommandOf(words.slice(1));
    return { command, line: lineOf(command, rest, read, instead) };
  }
  const { command, words: rest } = commandOf(words);
  return { command, line: lineOf(command, rest, read) };
}

/** Does what a command line asks for, and prints what came of it. */
export async function runCommand(args: string[]): Promise<void> {
  const about = askedForHelp(args);
  if (about) return console.log(helpOn(wordsIn(about, optionsOf(COMMANDS))));

  const { command, line } = readLine(args);
  const { profile, json } = line.options;
  if (typeof profile === "string") process.env["ARTIFACT_PROFILE"] = profile;
  const result = await command.run(line);
  if (!command.text) return;
  if (json) console.log(JSON.stringify(command.json ? command.json(result) : result, null, 2));
  else if (command.raw) process.stdout.write(command.text(result, line));
  else console.log(command.text(result, line));
  if (command.failed?.(result)) process.exitCode = 1;
}
