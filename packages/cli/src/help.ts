import { parseArgs } from "node:util";
import { ISSUE_HELP, takenByIssue, verbOf } from "./commands/issue.ts";
import { EVERY, OPTIONS, takenBy } from "./options.ts";
import { VERSION } from "./version.ts";

export const HELP = `artifact ${VERSION} — publish private HTML pages to your own deployment

Setup
  artifact setup --host <host>      Log in, register the MCP server with Codex / Gemini CLI / Claude Code, install skills
  artifact login --host <host>      Pair this computer (opens the browser for approval)
  artifact status                   Show the deployment and device of this profile
  artifact open [url]               Open a view-only browser session with this computer's key
  artifact install-skills           (Re)install the skills
  artifact uninstall                Remove the MCP registrations and skills

Pages
  artifact publish <file.html|dir>  Publish; publishing the same file again updates the same URL
                                    A dir with artifact-set.json publishes its pages as a set: one page each
      --title <t> --description <d> --url <page url> --file <published=local> --allow-connect <host>
      --project <name>              A new page goes into the project named after this git repository unless given
                                    ("": into none)
      --parent <url>                Put the page under another page, in that page's project
      --labels <a,b>                Set the page's labels (left out: they stay)
      --prune                       For a set: move its pages that the build no longer makes to the trash
  artifact design [--project <name> | --none]
                                    Your own design instructions, as agents get them before they write a page:
                                    the Markdown pages labeled design-instructions (without a project: for every page)
  artifact list [--limit n] [--project <name> | --none] [--label <label>]
  artifact labels <url> [add|remove <label>...]
                                    A page's labels, or add and remove some
  artifact projects                 Projects and how many pages each has
  artifact comments <url> [--all]   Open comment threads on a page (--all: settled ones too)
  artifact comment <url> <text…> [--reply-to <id>] [--resolve]
                                    Comment on a page, or reply in a thread and settle it
  artifact activity [--project <name>] [--limit n]
                                    What changed lately: new pages, changes, comments
  artifact reindex                  Send every page's text and links again, for search (no new versions)
  artifact search <words…> [--limit n]
                                    Pages whose title or text has every word; label:<name> narrows to a label
  artifact move <url> <project>     Move a page, with the pages under it, to another project (--none: out of any project)
  artifact move <url> --parent <url|top> [--position n]
                                    Put a page under another page of its project, or at the top, at place n
  artifact status <url>             A page's version, and what its bar says it was made from
  artifact read <url> [path] [--version n]
  artifact delete <url>             Move to the trash (restorable for 30 days)

${ISSUE_HELP}

Secrets (only the recipient's browser can decrypt)
  artifact secret share <file> --label <l> [--key NAME[=Shown name]]... [--hours n]
                                    Encrypt values now and print a link; the first browser that opens it reads them
  artifact secret request --label <l> [--hours n]   Make a link for the recipient (72 h by default, at most 168)
  artifact secret status [id]                       Who opened it and the key fingerprint; without id, recent requests
  artifact secret send <id> <file> [--key NAME[=Shown name]]...
                                    Encrypt values from a .env, JSON or text file and send them
  artifact secret delete <id>                       End the request and delete the ciphertext

Vault (secrets only this computer's key and the owner's key can open)
  artifact vault init               Make this computer's key and the owner key; prints the recovery key once
  artifact vault key [--replace]    Make (if needed) and show this computer's key fingerprint. --replace makes a new
                                    key, which opens no collection until each is granted or recovered again
  artifact vault devices            Computers with a vault key, with fingerprints
  artifact vault create <collection>
  artifact vault list [collection]  Collections, or the secrets of one (names and the ledger, never values)
  artifact vault show <collection> <name>              Versions of a secret
  artifact vault put <collection> <name> (--from <file> | --generate [--bytes n] | --stdin)
      [--description <d>] [--used-by <what reads it>]  Encrypt a value here and store it as a new version
  artifact vault use <collection> <name> (--out <file> | --run -- <command> | --reveal) [--version n]
                                    Open a value and write it to a 0600 file, pipe it into a command that stores it
                                    (gcloud secrets versions add, gh secret set, wrangler secret put or
                                    circleci context store-secret; no other), or print it
  artifact vault ledger <collection> <name> [--description <d>] [--used-by <w>]
  artifact vault grant <collection> <device>           Let another computer read (compare its fingerprint first)
  artifact vault revoke <collection> <device>          Take that away and replace the collection key
  artifact vault rotate <collection>                   Replace the collection key (after a device was lost)
  artifact vault destroy <collection> <name> [--version n]
                                    Destroy one version's value, or the whole secret
  artifact vault recover (--recovery-key <k> | --recovery-key-file <f>)
                                    With the recovery key, let this computer read every collection
  artifact vault target add <collection> <name> <kind://address> [--plaintext-ok]
                                    Where the value must go: gcp://<project>/<secret>, circleci://<gh>/<org>/<context>/<VAR>[?token=<col>/<name>],
                                    github://<owner>/<repo>/<NAME>[?environment=…], wrangler://<worker>/<NAME>, envfile:///path/.env#KEY
  artifact vault target remove|list <collection> <name> [<address|id>]
  artifact vault status [collection]   Each target: delivered at the current version, stale, or never delivered
  artifact vault push <collection> [name] [--dry-run] [--force] [--only gcp,github] [--no-verify]
                                    Deliver the current version where it is stale; records what arrived
  artifact vault import <collection> <name> gcp://<project>/<secret id>
                                    Bring a Secret Manager value into the vault and record it as delivered

Agents
  artifact mcp                      Run the stdio MCP server (agents start this themselves)

Options
  --profile <name>   Use another profile (separate deployment or device key)
  --agent <a,b>      Limit setup/install-skills/uninstall to codex, gemini, claude
  --json             Machine-readable output
  --browser <name>   Browser for login and open: chrome, firefox, edge, safari, a command, or none
                     (default: $ARTIFACT_BROWSER, then $BROWSER, then the system default)
  --no-browser       Only print the URL
`;

/** A command in the help with the lines that explain it. */
export interface HelpPart {
  /** The heading it stands under. */
  section: string;
  /** The words that name it, each with its alternatives: `vault target remove|list` is [[vault], [target], [remove, list]]. */
  words: string[][];
  text: string;
}

export function helpParts(): HelpPart[] {
  const parts: HelpPart[] = [];
  let section = "";
  let part: HelpPart | undefined;
  for (const line of HELP.split("\n")) {
    if (/^ {2}artifact /.test(line)) {
      const said = line
        .trim()
        .split(/ {2,}/)[0]!
        .match(/(<[^>]*>|\S)+/g)!
        .slice(1);
      const end = said.findIndex((w) => /^[[(-]/.test(w));
      part = {
        section,
        words: said.slice(0, end < 0 ? undefined : end).map((w) => (w.startsWith("<") ? [w] : w.split("|"))),
        text: line,
      };
      parts.push(part);
    } else if (/^\S/.test(line)) {
      [section, part] = [line, undefined];
    } else if (part && line.trim()) {
      part.text += `\n${line}`;
    }
  }
  return parts;
}

/**
 * The help that a command line asks for, with --help or -h anywhere before a "--"; undefined when it
 * asks for none. Whoever writes that wants to read, and never that something happens.
 */
export function helpAsked(args: string[]): string | undefined {
  const end = args.indexOf("--");
  const said = end < 0 ? args : args.slice(0, end);
  const others = said.filter((a) => a !== "--help" && a !== "-h");
  if (others.length === said.length) return undefined;
  return helpFor(parseArgs({ args: others, options: OPTIONS, allowPositionals: true, strict: false }).positionals);
}

/** The lines at the end of the help, about the options that several commands take: those that these take. */
function optionLines(taken: readonly string[]): string {
  const [heading, ...lines] = HELP.slice(HELP.indexOf("\nOptions\n") + 1)
    .trimEnd()
    .split("\n");
  let shown = false;
  const about = lines.filter((line) => {
    const name = /^ {2}--([a-z-]+)/.exec(line)?.[1];
    if (name) shown = EVERY.includes(name) || taken.includes(name);
    return shown;
  });
  return [heading, ...about].join("\n");
}

/** What the help says about a command, named by its words (`vault use`), with the options that others take too; all of it when it says nothing about them. */
export function helpFor(words: string[]): string {
  const [first, second = ""] = words;
  const verb = verbOf(second);
  // The line about an issue shown by its key says <key> where others have their word.
  const asked =
    first === "issue" || first === "issues" ? ["issue", ...(verb ? [verb === "show" ? "<key>" : verb] : [])] : words;
  const parts = helpParts();
  for (let n = asked.length; n > 0; n--) {
    const hits = parts.filter((p) => asked.slice(0, n).every((w, i) => p.words[i]?.includes(w)));
    if (!hits.length) continue;
    const sections = [...new Set(hits.map((p) => p.section))].map((s) =>
      [s, ...hits.filter((p) => p.section === s).map((p) => p.text)].join("\n"),
    );
    const taken = hits.flatMap((p) =>
      p.words[0]!.includes("issue") ? takenByIssue(p.words[1]![0]!) : takenBy(p.words.map((w) => w[0]!))!.options,
    );
    return `${sections.join("\n\n")}\n\n${optionLines(taken)}`;
  }
  return HELP;
}
