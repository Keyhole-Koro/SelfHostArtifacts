import type { HookSummary } from "@rolltop/shared";
import { expectOk, type Session, session, signedFetch, signedJson } from "../client.ts";
import { CommandError } from "../error.ts";
import { localMinute } from "../format.ts";
import { hostsNamed } from "../moved.ts";
import { command } from "../operation.ts";
import { flag, value } from "../options.ts";
import { pause } from "../pause.ts";
import { originFor } from "../profile.ts";
import { detectProject } from "../project.ts";
import { openBrowser } from "../setup/browser.ts";
import { gh } from "./github.ts";
import { usage } from "./line.ts";
import { noIssuesIn, same, trackers } from "./projects.ts";

/**
 * `rolltop issue connect`: GitHub tells the site of a repository's pull requests by itself. The site is asked to listen,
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

const hooksOf = async (s: Session) => (await signedJson<{ hooks: HookSummary[] }>(s, "GET", API)).hooks;

/** Every origin that the site has today. This computer also knows some that it has given up, which may be anybody's by now. */
async function originsToday(s: Session): Promise<string[]> {
  const { origin } = s;
  const hosts = hostsNamed(await expectOk(await signedFetch(s, "GET", API)), origin);
  return hosts.length ? hosts.map(originFor) : [origin];
}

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
      if (e instanceof CommandError && e.code === "network") return undefined; // It is asked again anyway.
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
): Promise<HookSummary | undefined> {
  const onGithub = JSON.parse(gh(["api", `repos/${repo}/hooks?per_page=100`])) as {
    id: number;
    active: boolean;
    config?: { url?: string };
  }[];
  const ours = onGithub.flatMap(({ config, ...h }) => {
    const to = config?.url && URL.canParse(config.url) ? new URL(config.url) : undefined;
    const isOurs = to && s.origins.includes(to.origin) && to.pathname.startsWith("/hooks/github/");
    return isOurs ? [{ ...h, to }] : [];
  });
  const onSite = (await hooksOf(s)).filter((h) => !h.approve_url);
  let hook: HookSummary | undefined;
  for (const { id, active, to } of ours) {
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
    if (!answered) throw new CommandError("The owner said no.", "denied");
    if (answered.approve_url)
      throw new CommandError(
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
    `Pull requests from before today: \`rolltop issue sync${o.repo ? ` --repo ${repo}` : ""}\` takes them in.`,
  );
  return hook;
}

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
  const before = await hookBetween(s, repo, project, today, notes);
  const { last_at, last_result } = before ?? (await makeHook(s, repo, project, notes, o, say));
  const linked = o.autolink && makeAutolink([s.origin, ...today.filter((origin) => origin !== s.origin)], repo, key);
  if (linked) notes.push(linked);
  return { repo, project, made: !before, last_at, last_result, notes };
}

export function formatConnected(r: Connected): string {
  return [
    `${r.made ? "Connected" : "Connected already"}: pull requests of ${r.repo} move the issues of ${r.project}.${r.last_at ? ` Last heard from GitHub ${localMinute(r.last_at)}: ${r.last_result}.` : ""}`,
    ...r.notes,
  ].join("\n");
}

export const connect = command({
  name: "issue connect",
  help: `  rolltop issue connect [--repo <owner/name>] [--project <name>] [--autolink] [--no-browser]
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
