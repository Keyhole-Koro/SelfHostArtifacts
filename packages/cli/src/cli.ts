import { issueCommand } from "./commands/issue.ts";
import { runCommand } from "./commands.ts";
import { ArtifactError, formatError } from "./error.ts";
import { helpAsked, helpFor } from "./help.ts";
import { serveMcp } from "./mcp.ts";
import { OPTIONS, parseCommand, parseLine } from "./options.ts";
import { VERSION } from "./version.ts";

/** Where the command stands among the arguments: options that go for all commands may come before it. */
function commandAt(args: string[]): number {
  let at = 0;
  while (args[at]?.startsWith("--")) at += args[at] === "--profile" ? 2 : 1;
  return at;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const help = helpAsked(args);
  if (help !== undefined) return console.log(help);

  // Issues have options of their own.
  const at = commandAt(args);
  if (args[at] === "issue" || args[at] === "issues") return issueCommand([...args.slice(0, at), ...args.slice(at + 1)]);

  if (await runCommand(parseLine(args, OPTIONS))) return;
  const { values: o, positionals } = parseCommand(args);
  if (o.profile) process.env["ARTIFACT_PROFILE"] = o.profile;
  const [command, ...rest] = positionals;

  switch (command) {
    case undefined:
    case "help":
      console.log(helpFor(rest));
      return;

    case "version":
      console.log(VERSION);
      return;

    case "mcp":
      await serveMcp();
      return;

    default:
      throw new ArtifactError(`Unknown command "${command}". Run \`artifact help\`.`, "bad_args");
  }
}

main().catch((e: unknown) => {
  console.error(formatError(e));
  process.exit(1);
});
