import type { Command } from "./operation.ts";
import { EVERY_COMMAND } from "./options.ts";
import { VERSION } from "./version.ts";

/** Commands that stand together in the help. */
export interface Section {
  heading: string;
  commands: readonly Command[];
}

/** The lines about the options that several commands take, or all. */
const OPTIONS = {
  profile: "  --profile <name>   Use another profile (separate deployment or device key)",
  name: "  --name <name>      What setup and login call this computer on the site (its own name, unless given)",
  agent: "  --agent <a,b>      Limit setup/install-skills/uninstall to codex, gemini, claude",
  json: "  --json             Machine-readable output",
  browser: `  --browser <name>   Browser for login and open: chrome, firefox, edge, safari, a command, or none
                     (default: $ROLLTOP_BROWSER, then $BROWSER, then the system default)`,
  "no-browser": "  --no-browser       Only print the URL",
};

/** What the help says about some commands and about the options that they take. */
function helpAbout(sections: readonly Section[]): string {
  const commands = sections.flatMap((s) => s.commands).filter((c) => !c.optionsTold);
  const taken = Object.assign({}, EVERY_COMMAND, ...commands.map((c) => c.options));
  // Two commands may have the same lines.
  const about = ({ heading, commands }: Section) => [heading, ...new Set(commands.map((c) => c.help))].join("\n");
  const options = Object.entries(OPTIONS).flatMap(([name, lines]) => (name in taken ? [lines] : []));
  return [...sections.map(about), ["Options", ...options].join("\n")].join("\n\n");
}

/** The help on the command that these words name, or on the commands that begin with them; all of it when there are none. */
export function helpFor(all: readonly Section[], words: readonly string[]): string {
  for (let n = words.length; n > 0; n--) {
    const begins = (c: Command) => {
      const name = c.name.split(" ");
      return words.slice(0, n).every((word, i) => word === name[i]);
    };
    const found = all
      .map(({ heading, commands }) => ({ heading, commands: commands.filter(begins) }))
      .filter((s) => s.commands.length);
    if (found.length) return helpAbout(found);
  }
  return `rolltop ${VERSION} — private pages, issues and secrets on your own Cloudflare account\n\n${helpAbout(all)}\n`;
}

/**
 * A command line without the --help or -h that stands before a "--" in it; undefined when there is none. Whoever writes
 * that wants to read, and never that something happens.
 */
export function askedForHelp(args: string[]): string[] | undefined {
  const end = args.indexOf("--");
  const said = end < 0 ? args : args.slice(0, end);
  const others = said.filter((a) => a !== "--help" && a !== "-h");
  return others.length < said.length ? others : undefined;
}
