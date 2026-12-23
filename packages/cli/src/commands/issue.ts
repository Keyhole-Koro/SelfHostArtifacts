/** `artifact issue …`: the user's issues on the command line, for people, scripts and agents without the MCP server. */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ArtifactError } from "../client.ts";
import {
  changeIssue,
  commentOnIssue,
  createIssue,
  editIssueComment,
  formatChange,
  formatCounts,
  formatIssue,
  formatIssues,
  formatSync,
  formatTracker,
  issue,
  issueLine,
  issues,
  milestone,
  noIssuesIn,
  savePictures,
  syncPulls,
  trackers,
  workingBranch,
  type IssueChange,
} from "../issues.ts";
import { formatLinear, importLinear } from "../linear.ts";
import { detectProject } from "../project.ts";

/** The lines of `artifact help`. */
export const ISSUE_HELP = `Issues
  artifact issue list [words…] [--project <name> | --everywhere] [--state open|closed|all|<state,…>] [--label <l>]
                      [--milestone <m>|none] [--parent <key>] [--waiting] [--limit n]
                                    The issues of this git repository's project; --waiting: those that wait for your decision
  artifact issue <key> [--all] [--pictures]
                                    One issue whole, as MED-12 (or 12): description, links, pull requests, comments;
                                    --pictures saves its pictures and says where
  artifact issue new <title…> [--body <text> | --body-file <file|->] [--project <name>] [--state <s>] [--priority <p>]
                      [--labels <a,b>] [--parent <key>] [--milestone <m>] [--link <url>]… [--picture <file>]…
                      [--ask <question> [--choice <c>]…] [--key <KEY>]
                                    --key starts the issues of a project that has none: MED makes MED-1, MED-2, …
  artifact issue edit <key> [--title <t>] [--body … | --body-file …] [--state <s>] [--priority <p>] [--labels <a,b>]
                      [--add-label <l>]… [--remove-label <l>]… [--parent <key>|none] [--milestone <m>|none] [--branch <b>|none]
                      [--check <box>]… [--uncheck <box>]… [--blocks|--blocked-by|--related|--unlink|--duplicate-of <key>]…
                      [--link <url>]… [--unlink-url <url>]… [--picture <file>]…
  artifact issue start <key> [--branch <b>] [--take]
                                    In Progress on the branch you are on; refused when another branch has it, unless --take
  artifact issue done <key>         Done (--state canceled: given up)
  artifact issue comment <key> <text…|--body-file …> [--reply-to <id>] [--picture <file>]… [--as-me] [--edit <id>]
  artifact issue ask <key> <question…> [--choice <c>]…
                                    Put it among what the owner has to decide
  artifact issue answer <key> <decision…>
                                    The owner's decision, in your name
  artifact issue projects           The projects that keep issues, with their milestones and labels
  artifact issue milestone <name> [--project <name>] [--rename <n>] [--body …] [--due <2027-01-31>|none] [--closed | --reopen]
  artifact issue sync [--repo <owner/name>] [--limit n]
                                    Take in what gh says about a repository's latest pull requests (its webhook does it by itself)
  artifact issue import linear --team <KEY> [--project <name>] [--waiting-label <l>] [--dry-run] [--force]
                                    Bring a team's issues over from Linear with numbers, comments, links and pictures; it only reads there
                                    (LINEAR_API_KEY, or the linear command's key). Run it again to bring them up to date.
                                    --waiting-label: the label that says there that you have to decide something`;

const text = { type: "string" } as const;
const many = { type: "string", multiple: true } as const;
const yes = { type: "boolean" } as const;

const OPTIONS = {
  project: text, everywhere: yes, state: text, label: text, milestone: text, parent: text, waiting: yes, since: text, limit: text, all: yes, pictures: yes,
  title: text, body: text, "body-file": text, priority: text, labels: text, key: text, link: many, picture: many, ask: text, choice: many,
  "add-label": many, "remove-label": many, branch: text, take: yes, check: many, uncheck: many,
  blocks: many, "blocked-by": many, related: many, unlink: many, "duplicate-of": text, "unlink-url": many,
  "reply-to": text, "as-me": yes, edit: text, rename: text, due: text, closed: yes, reopen: yes, repo: text, team: text, "waiting-label": text, "dry-run": yes, force: yes,
  profile: text, json: yes, help: { type: "boolean", short: "h" },
} as const;

const usage = (what: string): never => {
  throw new ArtifactError(`Usage: artifact issue ${what}. Run \`artifact issue --help\`.`, "bad_args");
};

const list = (s: string | undefined) => s?.split(",").map((x) => x.trim()).filter(Boolean);
/** "none" takes a value away. */
const orNone = (s: string | undefined) => (s === undefined ? undefined : s === "none" ? null : s);
/** Leaves out what was not given, so that it is not sent as an empty change. */
const given = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
const numberOf = (s: string | undefined, name: string) => {
  if (s === undefined) return undefined;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1) throw new ArtifactError(`--${name} takes a number.`, "bad_args");
  return n;
};

export async function issueCommand(args: string[]): Promise<void> {
  const { values: o, positionals } = parseArgs({ args, allowPositionals: true, options: OPTIONS });
  if (o.profile) process.env["ARTIFACT_PROFILE"] = o.profile;
  if (o.help) return console.log(ISSUE_HELP);
  const out = (human: string, json: unknown) => console.log(o.json ? JSON.stringify(json, null, 2) : human);
  const [verb = "list", ...rest] = positionals;
  const words = (from: number) => rest.slice(from).join(" ").trim();
  /** The text of --body or --body-file ("-": what is piped in). */
  const body = () => (o["body-file"] !== undefined ? readFileSync(o["body-file"] === "-" ? 0 : o["body-file"], "utf8") : o.body);
  const pictures = o.picture;
  const show = async (key: string) => {
    const d = await issue(key);
    const saved = o.pictures ? await savePictures(d, mkdtempSync(join(tmpdir(), "artifact-issue-"))) : undefined;
    out(formatIssue(d, { all: o.all, pictures: saved }), saved ? { ...d, pictures: saved } : d);
  };
  const links = o.link?.map((url) => ({ url }));

  switch (verb) {
    case "list":
    case "ls": {
      if (o.everywhere && o.project) usage("list takes --project or --everywhere");
      const project = o.everywhere ? null : o.project;
      const r = await issues({ project, state: o.all ? "all" : o.state, label: o.label, milestone: o.milestone, parent: o.parent, text: words(0) || undefined, deciding: o.waiting, since: o.since, limit: numberOf(o.limit, "limit") });
      const none = !r.issues.length && r.project !== null && noIssuesIn(r.project, await trackers());
      out(none || `${formatIssues(r) || "No issue matches."}\n\n${r.project ?? "Everywhere"}: ${formatCounts(r.counts)}.`, r);
      return;
    }

    case "show":
    case "view":
    case "read": {
      await show(rest[0] ?? usage("show <key>"));
      return;
    }

    case "new":
    case "create": {
      const title = o.title ?? words(0);
      if (!title) usage("new <title…>");
      const r = await createIssue(
        given({
          title, project: o.project, key: o.key, body: body(), state: o.state, priority: o.priority, labels: list(o.labels ?? o.label), parent: o.parent, milestone: o.milestone, branch: o.branch,
          blocks: o.blocks, blocked_by: o["blocked-by"], related: o.related, links, pictures, decision: o.ask, choices: o.choice,
        }),
      );
      out(formatChange(r, "Made"), r);
      return;
    }

    case "edit":
    case "update": {
      const key = rest[0] ?? usage("edit <key> …");
      const change: IssueChange = given({
        title: o.title, body: body(), state: o.state, priority: o.priority, labels: list(o.labels), add_labels: o["add-label"], remove_labels: o["remove-label"], parent: orNone(o.parent), milestone: orNone(o.milestone),
        branch: orNone(o.branch), take: o.take, check: o.check, uncheck: o.uncheck, blocks: o.blocks, blocked_by: o["blocked-by"], related: o.related, unlink: o.unlink, duplicate_of: o["duplicate-of"],
        links, remove_links: o["unlink-url"], pictures, decision: o.ask, choices: o.choice,
      });
      if (!Object.keys(change).length) usage("edit <key> with what to change, e.g. --state in_progress");
      const r = await changeIssue(key, change);
      out(formatChange(r), r);
      return;
    }

    case "start": {
      const key = rest[0] ?? usage("start <key>");
      const branch = o.branch ?? workingBranch();
      const r = await changeIssue(key, given({ state: "in_progress", branch, take: o.take }));
      if (!branch) r.notes.push("You are on no branch of its own; start it again once you are, so that others see where it is worked on.");
      out(formatChange(r), r);
      return;
    }

    case "done":
    case "close": {
      const r = await changeIssue(rest[0] ?? usage("done <key>"), { state: o.state ?? "done" });
      out(formatChange(r), r);
      return;
    }

    case "comment": {
      const key = rest[0] ?? usage("comment <key> <text…>");
      const said = body() ?? words(1);
      if (!said) usage("comment <key> <text…>");
      if (o.edit) {
        const r = await editIssueComment(key, o.edit, said);
        out(formatChange(r, "Changed the comment on"), r);
        return;
      }
      const r = await commentOnIssue(key, given({ body: said, reply_to: o["reply-to"], as_me: o["as-me"], pictures }));
      out(`Commented: ${r.url}`, r);
      return;
    }

    case "ask": {
      const key = rest[0] ?? usage("ask <key> <question…>");
      const question = body() ?? words(1);
      if (!question) usage("ask <key> <question…>");
      const r = await commentOnIssue(key, given({ body: question, ask: true, choices: o.choice, reply_to: o["reply-to"], pictures }));
      out(`Asked: ${r.url}\n${issueLine(r.issue)}`, r);
      return;
    }

    case "answer":
    case "decide": {
      const key = rest[0] ?? usage("answer <key> <decision…>");
      const answer = body() ?? words(1);
      if (!answer) usage("answer <key> <decision…>");
      const r = await commentOnIssue(key, given({ body: answer, reply_to: o["reply-to"], as_me: true, decides: true, pictures }));
      out(`Decided: ${r.url}\n${issueLine(r.issue)}`, r);
      return;
    }

    case "projects": {
      const all = await trackers();
      out(all.map(formatTracker).join("\n") || "No project keeps issues yet. `artifact issue new <title…> --key MED` starts them.", { trackers: all, here: detectProject() ?? null });
      return;
    }

    case "milestone": {
      const name = words(0) || usage("milestone <name>");
      const m = await milestone(given({ name, project: o.project, rename: o.rename, body: body(), due: orNone(o.due), closed: o.closed ? true : o.reopen ? false : undefined }));
      out(`${m.created ? "Made" : "Now"}: the milestone "${m.name}" of ${m.project}${m.due ? `, due ${m.due}` : ""}${m.closed ? ", closed" : ""}.`, m);
      return;
    }

    case "sync": {
      const r = await syncPulls(o.repo, numberOf(o.limit, "limit"));
      out(formatSync(r), r);
      return;
    }

    case "import": {
      if (rest[0] !== "linear" || !o.team) return usage("import linear --team <KEY> [--project <name>] [--waiting-label <l>] [--dry-run] [--force]");
      const r = await importLinear({ team: o.team, project: o.project, waitingLabel: o["waiting-label"], dryRun: o["dry-run"], force: o.force }, (line) => console.error(line));
      out(formatLinear(r), r);
      if (r.differs.length) process.exitCode = 1;
      return;
    }

    default: {
      // `artifact issue MED-12` shows it.
      if (!/^(#?[A-Za-z][A-Za-z0-9]{1,9}-\d+|#?\d+|https?:\/\/\S+)$/.test(verb)) usage(`list|show|new|edit|start|done|comment|ask|answer|projects|milestone|sync|import — there is no "${verb.slice(0, 40)}"`);
      await show(verb);
    }
  }
}
