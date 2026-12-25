import type { HookSummary } from "@artifact/shared";
import { type Session, session, signedJson } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { command } from "../operation.ts";
import { flag, value } from "../options.ts";
import { detectProject } from "../project.ts";
import { openBrowser } from "../setup/browser.ts";
import { minute } from "./format.ts";
import { gh } from "./github.ts";
import { usage } from "./line.ts";
import { noIssuesIn, same, trackers } from "./projects.ts";

/**
 * `artifact issue connect`: GitHub tells the site of a repository's pull requests by itself. The site is asked to listen,
 * the owner says yes to that in the browser, and gh gives GitHub the webhook.
 */

const API = "/api/v1/issues/hooks";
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
  notes: string[];
}

export interface ConnectOptions {
  /** "my-org/app"; the repository this runs in, if not given. */
  repo?: string;
  /** Whose issues its pull requests move; the project named like the repository, if not given. */
  project?: string;
  /** HAR-12 becomes a link in what is written on GitHub. */
  autolink?: boolean;
  /** Open the page where the owner says yes. */
  browser?: boolean;
  pollMs?: number;
  patienceMs?: number;
  helloMs?: number;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const hooksOf = async (s: Session) => (await signedJson<{ hooks: HookSummary[] }>(s, "GET", API)).hooks;

/** Asks the site about a hook until it is as wanted, or for `ms`: what the site says of it then. Undefined: it is gone. */
async function until(
  s: Session,
  hook: HookSummary,
  wanted: (h: HookSummary) => boolean,
  ms: number,
  pollMs = 2000,
): Promise<HookSummary | undefined> {
  let last = hook;
  for (const end = Date.now() + ms; !wanted(last) && Date.now() < end; ) {
    await pause(pollMs);
    const all = await hooksOf(s).catch((e: unknown) => {
      if (e instanceof ArtifactError && e.code === "network") return undefined; // It is asked again anyway.
      throw e;
    });
    if (!all) continue;
    const now = all.find((h) => h.id === hook.id);
    if (!now) return undefined;
    last = now;
  }
  return last;
}

/** The repository's name with its owner, as gh knows it. */
function repositoryOf(repo: string | undefined): string {
  const { nameWithOwner, viewerPermission } = JSON.parse(
    gh(["repo", "view", ...(repo ? [repo] : []), "--json", "nameWithOwner,viewerPermission"]),
  ) as { nameWithOwner: string; viewerPermission: string };
  if (viewerPermission !== "ADMIN")
    throw new ArtifactError(
      `Only an admin of ${nameWithOwner} can connect it, and gh is signed in as somebody who is not.`,
      "not_admin",
    );
  return nameWithOwner;
}

/** The hook that connects them already, if there is one. `notes` gets what else GitHub has. */
async function hookBetween(
  s: Session,
  repo: string,
  project: string,
  notes: string[],
): Promise<HookSummary | undefined> {
  const onGithub = JSON.parse(gh(["api", `repos/${repo}/hooks?per_page=100`])) as {
    id: number;
    active: boolean;
    config?: { url?: string };
  }[];
  const ours = onGithub.filter((h) => h.config?.url?.startsWith(`${s.origin}/hooks/github/`));
  const onSite = (await hooksOf(s)).filter((h) => !h.approve_url);
  let hook: HookSummary | undefined;
  for (const { id, active, config } of ours) {
    const here = onSite.find((h) => h.url === config!.url);
    if (!here)
      notes.push(
        `GitHub also has a webhook that this site no longer listens to; you can delete it: https://github.com/${repo}/settings/hooks/${id}`,
      );
    else if (here.project === null || same(here.project, project)) {
      hook = here;
      if (!active) notes.push(`It is switched off on GitHub: https://github.com/${repo}/settings/hooks/${id}`);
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
  let hook = await signedJson<HookSummary>(s, "POST", API, { source: repo, project });
  if (hook.approve_url) {
    say(
      `${repo} is to be connected with the issues of ${project}. The owner says yes to that here:\n\n  ${hook.approve_url}\n\nWaiting… (Once that is done, the same command goes on from there, should this one be stopped.)`,
    );
    openBrowser(hook.approve_url, { "no-browser": o.browser === false });
    const answered = await until(s, hook, (h) => !h.approve_url, o.patienceMs ?? PATIENCE_MS, o.pollMs);
    if (!answered) throw new ArtifactError("The owner said no.", "denied");
    if (answered.approve_url)
      throw new ArtifactError(
        `The owner has not said yes yet. Run the same command again once they have: ${answered.approve_url}`,
        "waiting",
      );
    hook = answered;
  }
  const { url, secret, last_at: before } = hook;
  gh(
    ["api", `repos/${repo}/hooks`, "--method", "POST", "--input", "-"],
    JSON.stringify({
      name: "web",
      active: true,
      events: ["pull_request", "push"],
      config: { url, content_type: "json", insecure_ssl: "0", secret },
    }),
  );
  hook = (await until(s, hook, (h) => h.last_at !== before, o.helloMs ?? HELLO_MS, o.pollMs)) ?? hook;
  if (hook.last_at === before)
    notes.push(
      `GitHub has the webhook, but nothing it sent has arrived yet. What it tried: https://github.com/${repo}/settings/hooks`,
    );
  notes.push(
    `Pull requests from before today: \`artifact issue sync${o.repo ? ` --repo ${repo}` : ""}\` takes them in.`,
  );
  return hook;
}

/** Makes HAR-12 a link on GitHub, unless it is one already. Returns what there is to say about it. */
function makeAutolink(s: Session, repo: string, key: string): string | undefined {
  const [prefix, to] = [`${key}-`, `${s.origin}/issues/${key}-<num>`];
  const all = JSON.parse(gh(["api", `repos/${repo}/autolinks`])) as { key_prefix: string; url_template: string }[];
  const there = all.find((l) => same(l.key_prefix, prefix));
  if (!there) {
    gh(
      ["api", `repos/${repo}/autolinks`, "--method", "POST", "--input", "-"],
      JSON.stringify({ key_prefix: prefix, url_template: to, is_alphanumeric: false }),
    );
    return `${prefix}12 is now a link on GitHub.`;
  }
  if (there.url_template !== to)
    return `On GitHub ${prefix}12 leads to ${there.url_template}; change that here: https://github.com/${repo}/settings/key_links`;
  return undefined;
}

export async function connectRepository(o: ConnectOptions, say: (line: string) => void): Promise<Connected> {
  const repo = repositoryOf(o.repo);
  const s = session();
  const name = o.project ?? (o.repo ? undefined : detectProject()) ?? repo.split("/")[1]!;
  const all = await trackers();
  const tracker = all.find((t) => same(t.project, name));
  if (!tracker) throw new ArtifactError(`${noIssuesIn(name, all)} Name one with --project.`, "no_tracker");
  const { project, key } = tracker;

  const notes: string[] = [];
  const before = await hookBetween(s, repo, project, notes);
  const { last_at, last_result } = before ?? (await makeHook(s, repo, project, notes, o, say));
  const linked = o.autolink && makeAutolink(s, repo, key);
  if (linked) notes.push(linked);
  return { repo, project, made: !before, last_at, last_result, notes };
}

export function formatConnected(r: Connected): string {
  return [
    `${r.made ? "Connected" : "Connected already"}: pull requests of ${r.repo} move the issues of ${r.project}.${r.last_at ? ` Last heard from GitHub ${minute(r.last_at)}: ${r.last_result}.` : ""}`,
    ...r.notes,
  ].join("\n");
}

export const connect = command({
  name: "issue connect",
  help: `  artifact issue connect [--repo <owner/name>] [--project <name>] [--autolink] [--no-browser]
                                    From now on GitHub tells the site of a repository's pull requests by itself, and they move the
                                    issues they name. You say yes to it in the browser. --autolink: HAR-12 becomes a link on GitHub`,
  words: [0, Infinity],
  options: { repo: value, project: value, autolink: flag, "no-browser": flag },
  run: async ({ words, options: { "no-browser": closed, ...o } }) => {
    if (words.length) throw usage("connect [--repo <owner/name>] [--project <name>] [--autolink] [--no-browser]");
    return connectRepository({ ...o, browser: !closed }, (line) => console.error(line));
  },
  text: formatConnected,
});
