/** `artifact issue …`: the user's issues on the command line, for people, scripts and agents without the MCP server. */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArtifactError } from "../client.ts";
import { connectRepository, formatConnected } from "../connect.ts";
import {
  answerIssue,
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
  gist,
  type IssueChange,
  issue,
  issueLine,
  issues,
  milestone,
  noIssuesIn,
  pulse,
  savePictures,
  syncPulls,
  trackers,
  workingBranch,
} from "../issues.ts";
import { formatLinear, importLinear } from "../linear.ts";
import { checkOptions, numberOf, parseLine } from "../options.ts";
import { detectProject } from "../project.ts";

/** The lines of `artifact help`. */
export const ISSUE_HELP = `Issues
  artifact issue list [words…] [--project <name> | --everywhere] [--state open|closed|all|<state,…>] [--label <l>]…
                      [--milestone <m>|none] [--parent <key>] [--waiting] [--since <time>] [--limit n]
                                    The issues of this git repository's project; --waiting: those that wait for your decision
  artifact issue <key> [--all] [--pictures]
                                    One issue whole, as HAR-12 (or 12): description, links, pull requests, comments;
                                    --all: all comments, however long; --pictures saves its pictures and says where
  artifact issue new <title…> [--body <text> | --body-file <file|->] [--project <name>] [--state <s>] [--priority <p>]
                      [--labels <a,b>] [--parent <key>] [--milestone <m>] [--branch <b>] [--blocks|--blocked-by|--related <key>]…
                      [--link <url>]… [--picture <file>]… [--ask <question> [--choice <c>]…] [--key <KEY>]
                                    --key starts the issues of a project that has none: HAR makes HAR-1, HAR-2, …
  artifact issue edit <key> [--title <t>] [--body … | --body-file …] [--state <s>] [--priority <p>] [--labels <a,b>]
                      [--add-label <l>]… [--remove-label <l>]… [--parent <key>|none] [--milestone <m>|none] [--branch <b>|none]
                      [--check <box>]… [--uncheck <box>]… [--blocks|--blocked-by|--related|--unlink <key>]… [--duplicate-of <key>]
                      [--link <url>]… [--unlink-url <url>]… [--picture <file>]… [--ask <question> [--choice <c>]…]
  artifact issue start <key> [--branch <b>] [--take]
                                    In Progress on the branch you are on; refused when another branch has it, unless --take
  artifact issue done <key>         Done (--state canceled: given up). Like start, it takes what edit takes too
  artifact issue comment <key> <text…|--body-file …> [--reply-to <id>] [--picture <file>]… [--as-me | --settles]
                                    --settles: it tells what the owner decided elsewhere (of the question it replies to, or of all)
  artifact issue comment <key> --edit <id> <text…>
                                    Put another text in the place of a comment you wrote
  artifact issue ask <key> <question…> [--choice <c>]…
                                    Put it among what the owner has to decide
  artifact issue answer <key> <decision…> [--question <id>]
                                    The owner's decision, in your name; --question says of what, when several things are asked
  artifact issue projects           The projects that keep issues, with their milestones and labels
  artifact issue pulse              A value that changes with every change of an issue, in any project: a program that shows issues
                                    looks at it again and again, and reads them only when it is another one
  artifact issue milestone <name> [--project <name>] [--rename <n>] [--body …] [--due <2027-01-31>|none] [--closed | --reopen]
  artifact issue connect [--repo <owner/name>] [--project <name>] [--autolink] [--no-browser]
                                    From now on GitHub tells the site of a repository's pull requests by itself, and they move the
                                    issues they name. You say yes to it in the browser. --autolink: HAR-12 becomes a link on GitHub
  artifact issue sync [--repo <owner/name>] [--limit n]
                                    Take in what gh says about a repository's latest pull requests: for one that is not connected
  artifact issue import linear --team <KEY> [--project <name>] [--waiting-label <l>] [--dry-run] [--force]
                                    Bring a team's issues over from Linear with numbers, comments, links and pictures; it only reads there
                                    (LINEAR_API_KEY, or the linear command's key). Run it again to bring them up to date.
                                    --waiting-label: the label that says there that you have to decide something`;

const text = { type: "string" } as const;
const many = { type: "string", multiple: true } as const;
const yes = { type: "boolean" } as const;

const OPTIONS = {
  project: text,
  everywhere: yes,
  state: text,
  label: many,
  milestone: text,
  parent: text,
  waiting: yes,
  since: text,
  limit: text,
  all: yes,
  pictures: yes,
  title: text,
  body: text,
  "body-file": text,
  priority: text,
  labels: many,
  key: text,
  link: many,
  picture: many,
  ask: text,
  choice: many,
  "add-label": many,
  "remove-label": many,
  branch: text,
  take: yes,
  check: many,
  uncheck: many,
  blocks: many,
  "blocked-by": many,
  related: many,
  unlink: many,
  "duplicate-of": text,
  "unlink-url": many,
  "reply-to": text,
  "as-me": yes,
  settles: yes,
  edit: text,
  question: text,
  rename: text,
  due: text,
  closed: yes,
  reopen: yes,
  repo: text,
  team: text,
  "waiting-label": text,
  "dry-run": yes,
  force: yes,
  autolink: yes,
  "no-browser": yes,
  profile: text,
  json: yes,
} as const;
type Option = keyof typeof OPTIONS;

const WRITTEN = ["body", "body-file"] as const;
const CHANGES: readonly Option[] = [
  "title",
  ...WRITTEN,
  "state",
  "priority",
  "labels",
  "add-label",
  "remove-label",
  "parent",
  "milestone",
  "branch",
  "take",
  "check",
  "uncheck",
  "blocks",
  "blocked-by",
  "related",
  "unlink",
  "duplicate-of",
  "link",
  "unlink-url",
  "picture",
  "ask",
  "choice",
];

/** What each subcommand takes besides --json and --profile. Anything else it refuses: an option that does nothing looks as if it had worked. */
const TAKES = {
  list: [
    "project",
    "everywhere",
    "state",
    "all",
    "label",
    "labels",
    "milestone",
    "parent",
    "waiting",
    "since",
    "limit",
  ],
  show: ["all", "pictures"],
  new: [
    "project",
    "key",
    "title",
    ...WRITTEN,
    "state",
    "priority",
    "labels",
    "label",
    "add-label",
    "parent",
    "milestone",
    "branch",
    "blocks",
    "blocked-by",
    "related",
    "link",
    "picture",
    "ask",
    "choice",
  ],
  edit: CHANGES,
  start: CHANGES.filter((o) => o !== "state"),
  done: CHANGES,
  comment: [...WRITTEN, "reply-to", "as-me", "settles", "edit", "picture"],
  ask: [...WRITTEN, "choice", "reply-to", "picture"],
  answer: [...WRITTEN, "question", "picture"],
  projects: [],
  pulse: [],
  milestone: ["project", "rename", ...WRITTEN, "due", "closed", "reopen"],
  connect: ["repo", "project", "autolink", "no-browser"],
  sync: ["repo", "limit"],
  import: ["team", "project", "waiting-label", "dry-run", "force"],
} as const satisfies Record<string, readonly Option[]>;
type Verb = keyof typeof TAKES;

const VERBS = new Map<string, Verb>([
  ...(Object.keys(TAKES) as Verb[]).map((v) => [v, v] as const),
  ["ls", "list"],
  ["view", "show"],
  ["read", "show"],
  ["create", "new"],
  ["update", "edit"],
  ["close", "done"],
  ["decide", "answer"],
]);
const NAMES_ISSUE = /^(#?[A-Za-z][A-Za-z0-9]{1,9}-\d+|#?\d+|https?:\/\/\S+)$/;
/** The subcommand that a word asks for: its name, another word for it, or an issue, which `artifact issue APP-12` shows. */
export const verbOf = (word: string): Verb | undefined =>
  VERBS.get(word) ?? (NAMES_ISSUE.test(word) ? "show" : undefined);
/** The options that a subcommand takes, by its name in the help, where <key> stands for the one that shows an issue. */
export const takenByIssue = (name: string): readonly string[] => TAKES[name === "<key>" ? "show" : (name as Verb)];

const no = (message: string): never => {
  throw new ArtifactError(message, "bad_args");
};
const usage = (what: string): never => no(`Usage: artifact issue ${what}. Run \`artifact issue --help\`.`);

/** What does what was probably meant with an option that a subcommand does not take. */
const meant =
  (verb: Verb, key = "<key>") =>
  (option: string): string | undefined =>
    verb === "show" && (CHANGES as readonly string[]).includes(option)
      ? `\`artifact issue edit ${key} --${option} …\` changes it`
      : option === "label"
        ? "--add-label adds one, --labels a,b sets them all"
        : verb === "comment" && (option === "ask" || option === "choice")
          ? "`artifact issue ask <key> <question…> [--choice <c>]…` asks the owner"
          : verb === "answer" && option === "reply-to"
            ? "--question says which question it answers"
            : undefined;

/** Several of a kind, given one by one or with commas between them. */
const each = (...given: (string[] | undefined)[]) => {
  const all = given
    .flatMap((g) => g ?? [])
    .flatMap((x) => x.split(","))
    .map((x) => x.trim())
    .filter(Boolean);
  return given.some((g) => g) ? all : undefined;
};
/** "none" takes a value away. */
const orNone = (s: string | undefined) => (s === undefined ? undefined : s === "none" ? null : s);
/** Leaves out what was not given, so that it is not sent as an empty change. */
const given = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Reads the command line after `artifact issue`, and refuses what its subcommand does not take. */
export function parseIssue(args: string[]) {
  const { values, positionals, tokens } = parseLine(args, OPTIONS);
  const [first = "list", ...after] = positionals;
  const verb = verbOf(first) ?? usage(`${Object.keys(TAKES).join("|")} — there is no "${first.slice(0, 40)}"`);
  const rest = VERBS.has(first) ? after : positionals;
  checkOptions(`artifact issue ${verb}`, TAKES[verb], { tokens, options: OPTIONS, meant: meant(verb, rest[0]) });
  return { values, verb, rest };
}

export async function issueCommand(args: string[]): Promise<void> {
  const { values: o, verb, rest } = parseIssue(args);
  if (o.profile) process.env["ARTIFACT_PROFILE"] = o.profile;

  const out = (human: string, json: unknown) => console.log(o.json ? JSON.stringify(json, null, 2) : human);
  const words = (from: number) => rest.slice(from).join(" ").trim();
  /** The issue that a subcommand is about, which takes nothing else but options. */
  const one = (): string => {
    const key =
      rest[0] ?? usage(`${verb} <key>${verb === "edit" ? " --state in_progress, or what else is to change" : ""}`);
    if (rest.length === 1) return key;
    const then = VERBS.get(rest[1]!);
    return then
      ? no(`Write what to do first: artifact issue ${then} ${key}`)
      : no(
          `\`artifact issue ${verb}\` takes one issue; what is "${words(1).slice(0, 60)}"? To say something under it: artifact issue comment ${key} <text…>`,
        );
  };
  /** The text of --body or --body-file ("-": what is piped in). */
  const body = () => {
    if (o.body !== undefined && o["body-file"] !== undefined)
      no("Give the text with --body or with --body-file, not both.");
    if (o["body-file"] === undefined) return o.body;
    try {
      return readFileSync(o["body-file"] === "-" ? 0 : o["body-file"], "utf8");
    } catch {
      throw new ArtifactError(`--body-file: ${o["body-file"]} cannot be read.`, "file_not_found");
    }
  };
  /** The issue and the text that a subcommand writes under it: as words, or as above. */
  const said = (what: string): [key: string, text: string] => {
    const [key, inline] = [rest[0] ?? usage(`${verb} <key> <${what}…>`), words(1)];
    const long = body();
    if (inline && long !== undefined) no(`Give the ${what} once: as words, or with --body or --body-file.`);
    return [key, (long ?? inline).trim() ? (long ?? inline) : usage(`${verb} <key> <${what}…>`)];
  };
  const pictures = o.picture;
  const links = o.link?.map((url) => ({ url }));
  const change = (): IssueChange =>
    given({
      title: o.title,
      body: body(),
      state: o.state,
      priority: o.priority,
      labels: each(o.labels),
      add_labels: o["add-label"],
      remove_labels: o["remove-label"],
      parent: orNone(o.parent),
      milestone: orNone(o.milestone),
      branch: orNone(o.branch),
      take: o.take,
      check: o.check,
      uncheck: o.uncheck,
      blocks: o.blocks,
      blocked_by: o["blocked-by"],
      related: o.related,
      unlink: o.unlink,
      duplicate_of: o["duplicate-of"],
      links,
      remove_links: o["unlink-url"],
      pictures,
      decision: o.ask,
      choices: o.choice,
    });

  switch (verb) {
    case "list": {
      if (o.everywhere && o.project) usage("list takes --project or --everywhere");
      if (o.all && o.state) usage("list takes --state or --all, which is --state all");
      const project = o.everywhere ? null : o.project;
      const r = await issues({
        project,
        state: o.all ? "all" : o.state,
        labels: each(o.label, o.labels),
        milestone: o.milestone,
        parent: o.parent,
        text: words(0) || undefined,
        deciding: o.waiting,
        since: o.since,
        limit: numberOf(o.limit, "limit"),
      });
      const none = !r.issues.length && r.project !== null && noIssuesIn(r.project, await trackers());
      out(
        none || `${formatIssues(r) || "No issue matches."}\n\n${r.project ?? "Everywhere"}: ${formatCounts(r.counts)}.`,
        r,
      );
      return;
    }

    case "show": {
      const d = await issue(one());
      const saved = o.pictures ? await savePictures(d, mkdtempSync(join(tmpdir(), "artifact-issue-"))) : undefined;
      out(formatIssue(d, { all: o.all, pictures: saved }), saved ? { ...d, pictures: saved } : d);
      return;
    }

    case "new": {
      if (o.title !== undefined && words(0)) no("Give the title once: as words, or with --title.");
      const title = o.title ?? words(0);
      if (!title.trim()) usage("new <title…>");
      const r = await createIssue(
        given({
          title,
          project: o.project,
          key: o.key,
          body: body(),
          state: o.state,
          priority: o.priority,
          labels: each(o.labels, o.label, o["add-label"]),
          parent: o.parent,
          milestone: o.milestone,
          branch: o.branch,
          blocks: o.blocks,
          blocked_by: o["blocked-by"],
          related: o.related,
          links,
          pictures,
          decision: o.ask,
          choices: o.choice,
        }),
      );
      out(formatChange(r, "Made"), r);
      return;
    }

    case "edit": {
      const key = one();
      const what = change();
      if (!Object.keys(what).length) usage("edit <key> with what to change, e.g. --state in_progress");
      const r = await changeIssue(key, what);
      out(formatChange(r), r);
      return;
    }

    case "start": {
      const key = one();
      const branch = o.branch === undefined ? workingBranch() : orNone(o.branch);
      const r = await changeIssue(key, given({ ...change(), state: "in_progress", branch }));
      if (branch === undefined)
        r.notes.push(
          "You are on no branch of its own; start it again once you are, so that others see where it is worked on.",
        );
      out(formatChange(r), r);
      return;
    }

    case "done": {
      // One that says the same as another is not done, but given up: the site knows.
      const r = await changeIssue(one(), { ...(o["duplicate-of"] ? {} : { state: "done" }), ...change() });
      out(formatChange(r), r);
      return;
    }

    case "comment": {
      const [key, text] = said("text");
      if (o.edit !== undefined) {
        if (o["reply-to"] !== undefined || o["as-me"] || o.settles)
          no("An edit only replaces the comment's text: leave --reply-to, --as-me and --settles out.");
        const r = await editIssueComment(key, o.edit, text, pictures);
        out(formatChange(r, "Changed the comment on"), r);
        return;
      }
      if (o["as-me"] && o.settles)
        no("What you decide yourself you say with `artifact issue answer`; --settles tells what somebody else heard.");
      const r = await commentOnIssue(
        key,
        given({ body: text, reply_to: o["reply-to"], as_me: o["as-me"], settles: o.settles, pictures }),
      );
      out(`Commented: ${r.url}${o.settles ? `\n${issueLine(r.issue)}` : ""}`, r);
      return;
    }

    case "ask": {
      const [key, question] = said("question");
      const r = await commentOnIssue(
        key,
        given({ body: question, ask: true, choices: o.choice, reply_to: o["reply-to"], pictures }),
      );
      out(`Asked: ${r.url}\n${issueLine(r.issue)}`, r);
      return;
    }

    case "answer": {
      const [key, decision] = said("decision");
      const { question, ...r } = await answerIssue(key, decision, o.question, pictures);
      out(`Decided${question ? ` — ${gist(question.body)}` : ""}: ${r.url}\n${issueLine(r.issue)}`, r);
      return;
    }

    case "pulse": {
      if (rest.length) usage("pulse");
      const v = await pulse();
      out(v, { v });
      return;
    }

    case "projects": {
      if (rest.length) usage("projects");
      const all = await trackers();
      out(
        all.map(formatTracker).join("\n") ||
          "No project keeps issues yet. `artifact issue new <title…> --key HAR` starts them.",
        { trackers: all, here: detectProject() ?? null },
      );
      return;
    }

    case "milestone": {
      const name = words(0) || usage("milestone <name>");
      if (o.closed && o.reopen) no("Give --closed or --reopen, not both.");
      const m = await milestone(
        given({
          name,
          project: o.project,
          rename: o.rename,
          body: body(),
          due: orNone(o.due),
          closed: o.closed ? true : o.reopen ? false : undefined,
        }),
      );
      out(
        `${m.created ? "Made" : "Now"}: the milestone "${m.name}" of ${m.project}${m.due ? `, due ${m.due}` : ""}${m.closed ? ", closed" : ""}.`,
        m,
      );
      return;
    }

    case "connect": {
      if (rest.length) usage("connect [--repo <owner/name>] [--project <name>] [--autolink] [--no-browser]");
      const r = await connectRepository(
        { repo: o.repo, project: o.project, autolink: o.autolink, browser: !o["no-browser"] },
        (line) => console.error(line),
      );
      out(formatConnected(r), r);
      return;
    }

    case "sync": {
      if (rest.length) usage("sync [--repo <owner/name>] [--limit n]");
      const r = await syncPulls(o.repo, numberOf(o.limit, "limit"));
      out(formatSync(r), r);
      return;
    }

    case "import": {
      if (rest.length !== 1 || rest[0] !== "linear" || !o.team)
        return usage("import linear --team <KEY> [--project <name>] [--waiting-label <l>] [--dry-run] [--force]");
      const r = await importLinear(
        { team: o.team, project: o.project, waitingLabel: o["waiting-label"], dryRun: o["dry-run"], force: o.force },
        (line) => console.error(line),
      );
      out(formatLinear(r), r);
      if (r.differs.length || r.taken.length) process.exitCode = 1;
      return;
    }
  }
}
