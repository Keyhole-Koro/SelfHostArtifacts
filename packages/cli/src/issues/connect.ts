import type { HookSummary, RunRuleSummary } from "@codesk/shared";
import { expectOk, type Session, session, signedFetch, signedJson } from "../client.ts";
import { CommandError } from "../error.ts";
import { localMinute } from "../format.ts";
import { hostsNamed } from "../moved.ts";
import { command } from "../operation.ts";
import { flag, orEmpty, value, values } from "../options.ts";
import { pause } from "../pause.ts";
import { originFor } from "../profile.ts";
import { detectProject } from "../project.ts";
import { openBrowser } from "../setup/browser.ts";
import { gh } from "./github.ts";
import { each, usage } from "./line.ts";
import { noIssuesIn, same, trackers } from "./projects.ts";

/**
 * `codesk issue connect`: GitHub tells the site of a repository's pull requests by itself. The site is asked to listen,
 * the owner says yes to that in the browser, and gh gives GitHub the webhook. With --workflow, the runs of a workflow make
 * issues too, which the owner is asked about in the same way.
 */

const API = "/api/v1/issues/hooks";
const RUNS_API = "/api/v1/issues/runs";
/** What GitHub calls the news of runs. */
const RUNS_EVENT = "workflow_run";
/** How long the owner has to say yes before the command ends. The request itself waits a day. */
const PATIENCE_MS = 10 * 60_000;
/** GitHub says hello as soon as it has a webhook. */
const HELLO_MS = 20_000;

interface Connected {
  repo: string;
  project: string;
  /** False: it was connected before, and nothing was changed. */
  made: boolean;
  /** What GitHub sent last, and what came of it. Null: nothing has arrived yet. */
  last_at: string | null;
  last_result: string | null;
  /** The runs that make issues, if that was asked for. */
  runs: RunRuleSummary | null;
  notes: string[];
}

/** Which runs make issues, and what the owner is asked about each. */
export interface RunsAsked {
  /** The file of the workflow. */
  workflow: string;
  /** How the names of its runs are read: "alert-check {env} {id} | {title}". */
  run_name: string;
  /** What a run is called that says that an earlier one is over: "alert-over {env} {id} | {title}". */
  over_name?: string;
  /** What one is called that says how far it is with an earlier one: "alert-step {is} {env} {id} {pull} | {title}". */
  step_name?: string;
  /** Of its issues, by name. "urgent": they are alarms. */
  priority?: string;
  labels?: string[];
  question: string;
  choices?: string[];
  /** The page that a run of `workflow` may write about each. */
  page?: { title: string; workflow: string; hosts?: string[] };
}

export interface ConnectOptions {
  /** "my-org/app"; the repository this runs in, if not given. */
  repo?: string;
  /** Whose issues its pull requests move; the project named like the repository, if not given. */
  project?: string;
  /** HAR-12 becomes a link in what is written on GitHub. */
  autolink?: boolean;
  runs?: RunsAsked;
  /** Open the page where the owner says yes. */
  browser?: boolean;
  pollMs?: number;
  patienceMs?: number;
  helloMs?: number;
}

const hooksOf = async (s: Session) => (await signedJson<{ hooks: HookSummary[] }>(s, "GET", API)).hooks;
const runsOf = async (s: Session) => (await signedJson<{ runs: RunRuleSummary[] }>(s, "GET", RUNS_API)).runs;

/** Every origin that the site has today. This computer also knows some that it has given up, which may be anybody's by now. */
async function originsToday(s: Session): Promise<string[]> {
  const { origin } = s;
  const hosts = hostsNamed(await expectOk(await signedFetch(s, "GET", API)), origin);
  return hosts.length ? hosts.map(originFor) : [origin];
}

/** What the owner is asked to say yes to. */
interface Asked {
  id: string;
  /** Where they do. Null: they have. */
  approve_url: string | null;
}

/** Asks the site about one of `those` until it is as wanted, or for `ms`: what the site says of it then. Undefined: it is gone. */
async function until<It extends Asked>(
  those: () => Promise<It[]>,
  one: It,
  wanted: (it: It) => boolean,
  ms: number,
  pollMs = 2000,
): Promise<It | undefined> {
  let last = one;
  for (const end = Date.now() + ms; !wanted(last) && Date.now() < end; ) {
    await pause(pollMs);
    const all = await those().catch((e: unknown) => {
      if (e instanceof CommandError && e.code === "network") return undefined; // It is asked again anyway.
      throw e;
    });
    if (!all) continue;
    const now = all.find(({ id }) => id === one.id);
    if (!now) return undefined;
    last = now;
  }
  return last;
}

/** Waits until the owner has said yes to one of `those`. `what`: what they say yes to. */
async function allowed<It extends Asked>(
  those: () => Promise<It[]>,
  one: It,
  what: string,
  o: ConnectOptions,
  say: (line: string) => void,
): Promise<It> {
  if (!one.approve_url) return one;
  say(
    `${what} The owner says yes to that here:\n\n  ${one.approve_url}\n\nWaiting… (Once that is done, the same command goes on from there, should this one be stopped.)`,
  );
  openBrowser(one.approve_url, { "no-browser": o.browser === false });
  const answered = await until(those, one, (it) => !it.approve_url, o.patienceMs ?? PATIENCE_MS, o.pollMs);
  if (!answered) throw new CommandError("The owner said no.", "denied");
  if (answered.approve_url)
    throw new CommandError(
      `The owner has not said yes yet. Run the same command again once they have: ${answered.approve_url}`,
      "waiting",
    );
  return answered;
}

/** The repository's name with its owner, as gh knows it. */
function repositoryOf(repo: string | undefined): string {
  const { nameWithOwner, viewerPermission } = JSON.parse(
    gh(["repo", "view", ...(repo ? [repo] : []), "--json", "nameWithOwner,viewerPermission"]),
  ) as { nameWithOwner: string; viewerPermission: string };
  if (viewerPermission !== "ADMIN")
    throw new CommandError(
      `Only an admin of ${nameWithOwner} can connect it, and gh is signed in as somebody who is not.`,
      "not_admin",
    );
  return nameWithOwner;
}

/** What still names another address of the site, such as the one that it had before (moved.ts), goes on working there. */
const goesOn = (at: string) => `That works as long as that address leads here. To change it: ${at}`;

/** The hook that connects them already, if there is one. `notes` gets what else GitHub has. */
async function hookBetween(
  s: Session,
  repo: string,
  project: string,
  today: string[],
  notes: string[],
  withRuns: boolean,
): Promise<HookSummary | undefined> {
  const onGithub = JSON.parse(gh(["api", `repos/${repo}/hooks?per_page=100`])) as {
    id: number;
    active: boolean;
    events?: string[];
    config?: { url?: string };
  }[];
  const ours = onGithub.flatMap(({ config, ...h }) => {
    const to = config?.url && URL.canParse(config.url) ? new URL(config.url) : undefined;
    const isOurs = to && s.origins.includes(to.origin) && to.pathname.startsWith("/hooks/github/");
    return isOurs ? [{ ...h, to }] : [];
  });
  const onSite = (await hooksOf(s)).filter((h) => !h.approve_url);
  let hook: HookSummary | undefined;
  for (const { id, active, events = [], to } of ours) {
    const here = onSite.find((h) => new URL(h.url).pathname === to.pathname);
    const at = `https://github.com/${repo}/settings/hooks/${id}`;
    if (!today.includes(to.origin))
      notes.push(
        `GitHub also sends to ${to.origin}, which is no address of this site any more. Whoever has that name gets it: delete that webhook, ${at}`,
      );
    else if (!here)
      notes.push(`GitHub also has a webhook that this site no longer listens to; you can delete it: ${at}`);
    else if (here.project === null || same(here.project, project)) {
      hook = here;
      if (!active) notes.push(`It is switched off on GitHub: ${at}`);
      if (to.origin !== s.origin) notes.push(`GitHub sends to ${to.origin}. ${goesOn(at)}`);
      if (withRuns && !events.includes(RUNS_EVENT) && !events.includes("*"))
        notes.push(
          `GitHub does not tell of runs yet, so none makes an issue. Tick "Workflow runs" at ${at}, or run: gh api repos/${repo}/hooks/${id} --method PATCH -f "add_events[]=${RUNS_EVENT}"`,
        );
    }
  }
  return hook;
}

/** Has the site listen, once the owner said yes, and gives GitHub the webhook. */
async function makeHook(
  s: Session,
  repo: string,
  project: string,
  notes: string[],
  o: ConnectOptions,
  say: (line: string) => void,
): Promise<HookSummary> {
  const those = () => hooksOf(s);
  let hook = await allowed(
    those,
    await signedJson<HookSummary>(s, "POST", API, { source: repo, project }),
    `${repo} is to be connected with the issues of ${project}.`,
    o,
    say,
  );
  const { url, secret, last_at: before } = hook;
  gh(
    ["api", `repos/${repo}/hooks`, "--method", "POST", "--input", "-"],
    JSON.stringify({
      name: "web",
      active: true,
      events: ["pull_request", "push", ...(o.runs ? [RUNS_EVENT] : [])],
      config: { url, content_type: "json", insecure_ssl: "0", secret },
    }),
  );
  hook = (await until(those, hook, (h) => h.last_at !== before, o.helloMs ?? HELLO_MS, o.pollMs)) ?? hook;
  if (hook.last_at === before)
    notes.push(
      `GitHub has the webhook, but nothing it sent has arrived yet. What it tried: https://github.com/${repo}/settings/hooks`,
    );
  notes.push(`Pull requests from before today: \`codesk issue sync${o.repo ? ` --repo ${repo}` : ""}\` takes them in.`);
  return hook;
}

/** Has the runs of a workflow make issues, once the owner said yes. */
const askForRuns = async (
  s: Session,
  repo: string,
  project: string,
  runs: RunsAsked,
  o: ConnectOptions,
  say: (line: string) => void,
): Promise<RunRuleSummary> => {
  const asked = await signedJson<RunRuleSummary>(s, "POST", RUNS_API, { source: repo, project, ...runs });
  if (runs.page && !asked.page)
    throw new CommandError(
      "The site is older than this command, and takes no pages from runs. Update the site, or leave out --page. What it asks the owner now is without the page.",
      "old_site",
    );
  return allowed(() => runsOf(s), asked, `Runs of ${asked.workflow} are to make issues of ${project}.`, o, say);
};

/** Makes HAR-12 a link on GitHub, unless it is one already. Returns what there is to say about it. */
function makeAutolink(today: string[], repo: string, key: string): string | undefined {
  const prefix = `${key}-`;
  const [to, ...others] = today.map((origin) => `${origin}/issues/${prefix}<num>`);
  const all = JSON.parse(gh(["api", `repos/${repo}/autolinks`])) as { key_prefix: string; url_template: string }[];
  const there = all.find((l) => same(l.key_prefix, prefix));
  if (!there) {
    gh(
      ["api", `repos/${repo}/autolinks`, "--method", "POST", "--input", "-"],
      JSON.stringify({ key_prefix: prefix, url_template: to, is_alphanumeric: false }),
    );
    return `${prefix}12 is now a link on GitHub.`;
  }
  if (there.url_template === to) return undefined;
  const at = `https://github.com/${repo}/settings/key_links`;
  const leads = `On GitHub ${prefix}12 leads to ${there.url_template}`;
  return others.includes(there.url_template) ? `${leads}. ${goesOn(at)}` : `${leads}; change that here: ${at}`;
}

export async function connectRepository(o: ConnectOptions, say: (line: string) => void): Promise<Connected> {
  const repo = repositoryOf(o.repo);
  const name = o.project ?? (o.repo ? undefined : detectProject()) ?? repo.split("/")[1]!;
  const all = await trackers();
  // From here on: the answer may have told where the site is now.
  const s = session();
  const tracker = all.find((t) => same(t.project, name));
  if (!tracker) throw new CommandError(`${noIssuesIn(name, all)} Name one with --project.`, "no_tracker");
  const { project, key } = tracker;

  const notes: string[] = [];
  const today = await originsToday(s);
  const runs = o.runs ? await askForRuns(s, repo, project, o.runs, o, say) : null;
  const before = await hookBetween(s, repo, project, today, notes, runs !== null);
  const { last_at, last_result } = before ?? (await makeHook(s, repo, project, notes, o, say));
  const linked = o.autolink && makeAutolink([s.origin, ...today.filter((origin) => origin !== s.origin)], repo, key);
  if (linked) notes.push(linked);
  return { repo, project, made: !before, last_at, last_result, runs, notes };
}

export function formatConnected(r: Connected): string {
  return [
    `${r.made ? "Connected" : "Connected already"}: pull requests of ${r.repo} move the issues of ${r.project}.${r.last_at ? ` Last heard from GitHub ${localMinute(r.last_at)}: ${r.last_result}.` : ""}`,
    ...(r.runs ? [`Runs of ${r.runs.workflow} make issues of ${r.runs.project}.`] : []),
    ...(r.runs?.page ? [`Runs of ${r.runs.page.workflow} may write a page for each of them.`] : []),
    ...r.notes,
  ].join("\n");
}

const USAGE =
  "connect [--repo <owner/name>] [--project <name>] [--autolink] [--no-browser] [--workflow <file> --run-name <form> [--over <form>] [--step <form>] --ask <question> [--choice <c>]… [--labels <a,b>] [--priority <p>] [--page <title> [--page-by <file>] [--page-hosts <a,b>]]]";

/** What the options say about runs. One of them alone means nothing. */
function runsFrom(o: {
  workflow?: string;
  "run-name"?: string;
  over?: string;
  step?: string;
  ask?: string;
  choice?: string[];
  labels?: string[];
  priority?: string;
  page?: string;
  "page-by"?: string;
  "page-hosts"?: string[];
}): RunsAsked | undefined {
  const { workflow, "run-name": run_name, over: over_name, step: step_name, ask: question, choice: choices } = o;
  const { labels, priority, page: title, "page-by": by, "page-hosts": hosts } = o;
  const all = [workflow, run_name, over_name, step_name, question, choices, labels, priority, title, by, hosts];
  if (all.every((it) => it === undefined)) return undefined;
  if (!workflow || !run_name || !question || (!title && (by || hosts))) throw usage(USAGE);
  const page = title ? { title, workflow: by ?? workflow, hosts: each(hosts) } : undefined;
  return { workflow, run_name, over_name, step_name, question, choices, labels: each(labels), priority, page };
}

export const connect = command({
  name: "issue connect",
  help: `  codesk issue connect [--repo <owner/name>] [--project <name>] [--autolink] [--no-browser]
                                    From now on GitHub tells the site of a repository's pull requests by itself, and they move the
                                    issues they name. You say yes to it in the browser. --autolink: HAR-12 becomes a link on GitHub
  codesk issue connect --workflow <file> --run-name <form> [--over <form>] [--step <form>] --ask <question>
                       [--choice <c>]… [--labels <a,b>] [--priority <p>]
                       [--page <title> [--page-by <file>] [--page-hosts <a,b>]] […]
                                    The runs of a workflow make issues too, such as one that looks into an alert; when one has ended,
                                    you are asked. --run-name: what they are called, as in "alert-check {env} {id} | {title}".
                                    --over: what one is called that says that an earlier one is over, which closes the issue.
                                    --step: what one is called that says how far it is, as in "alert-step {is} {id} {pull} | {title}":
                                    {is} is "on", "turn" (yours) or "stuck", and only then you are asked
                                    --priority urgent: the issues stand at the top of every screen until then
                                    --page: a run may write one page for each issue, called so, as in "{title}: explained".
                                    --page-by: the workflow that does, if it is another one. --page-hosts: where its links may lead`,
  words: [0, Infinity],
  options: {
    repo: value,
    project: value,
    autolink: flag,
    "no-browser": flag,
    workflow: value,
    "run-name": value,
    over: value,
    step: value,
    ask: value,
    choice: values,
    labels: orEmpty(values),
    priority: value,
    page: value,
    "page-by": value,
    "page-hosts": values,
  },
  run: async ({ words, options: { repo, project, autolink, "no-browser": closed, ...o } }) => {
    if (words.length) throw usage(USAGE);
    return connectRepository({ repo, project, autolink, browser: !closed, runs: runsFrom(o) }, (line) =>
      console.error(line),
    );
  },
  text: formatConnected,
});
