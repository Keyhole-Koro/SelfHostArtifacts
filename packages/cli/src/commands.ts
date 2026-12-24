import { ArtifactError } from "./error.ts";
import type { Command } from "./operation.ts";
import { lineOf, type parseLine } from "./options.ts";
import { PAGE_COMMANDS } from "./pages/commands.ts";
import { SECRET_COMMANDS } from "./secrets/commands.ts";
import { SETUP_COMMANDS } from "./setup/commands.ts";
import { VAULT_COMMANDS } from "./vault/commands.ts";

const COMMANDS: readonly Command[] = [...SETUP_COMMANDS, ...PAGE_COMMANDS, ...SECRET_COMMANDS, ...VAULT_COMMANDS];

/** The command that a line names, with the words after its name. */
function commandOf(words: string[]): { command: Command; words: string[] } | undefined {
  for (const n of [3, 2, 1]) {
    const command = COMMANDS.find((c) => c.name === words.slice(0, n).join(" "));
    if (command) return { command, words: words.slice(n) };
  }
  for (let n = Math.min(words.length, 2); n > 0; n--) {
    const group = words.slice(0, n).join(" ");
    const next = COMMANDS.filter((c) => c.name.startsWith(`${group} `)).map((c) => c.name.split(" ")[n]);
    if (next.length)
      throw new ArtifactError(
        `Usage: artifact ${group} ${[...new Set(next)].join("|")}${group === "vault target" ? " <collection> <name> …" : ". Run `artifact help`."}`,
        "bad_args",
      );
  }
  return undefined;
}

/** Runs the command that a line names; false when there is no such command. */
export async function runCommand(line: ReturnType<typeof parseLine>): Promise<boolean> {
  const found = commandOf(line.positionals);
  if (!found) return false;
  const { command, words } = found;
  const given = lineOf(command, words, line);
  const { profile, json } = line.values;
  if (typeof profile === "string") process.env["ARTIFACT_PROFILE"] = profile;
  const result = await command.run(given);
  if (!command.text) return true;
  if (json) console.log(JSON.stringify(command.json ? command.json(result) : result, null, 2));
  else if (command.raw) process.stdout.write(command.text(result, given));
  else console.log(command.text(result, given));
  if (command.failed?.(result)) process.exitCode = 1;
  return true;
}
