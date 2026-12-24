/**
 * `artifact issue connect`: GitHub tells the site of a repository's pull requests by itself. The site is asked to listen,
 * the owner says yes to that in the browser, and gh gives GitHub the webhook.
 */
import type { HookSummary } from "@artifact/shared";
import { ArtifactError, type Session, session, signedJson } from "./client.ts";
import { gh, minute, noIssuesIn, same, trackers } from "./issues.ts";
import { detectProject } from "./project.ts";
import { openBrowser } from "./setup/browser.ts";

const API = "/api/v1/issues/hooks";
/** How long the owner has to say yes before the command ends. The request itself waits a day. */
const PATIENCE_MS = 10 * 60_000;
/** GitHub says hello as soon as it has a webhook. */
const HELLO_MS = 20_000;

export interface Connected {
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

interface GhHook {
  id: number;
  active: boolean;
  config?: { url?: string };
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const hooksOf = async (s: Session) => (await signedJson<{ hooks: HookSummary[] }>(s, "GET", API)).hooks;

/** Asks the site about a hook until it is as wanted, or for `ms`: what the site says of it then. Undefined: it is gone. */
async function until(
  s: Session,
  hook: HookSummary,
  wanted: (h: HookSummary) => boolean,
  ms: number,
  pollMs: number,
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

export async function connectRepository(o: ConnectOptions, say: (line: string) => void): Promise<Connected> {
  const pollMs = o.pollMs ?? 2000;
  const { nameWithOwner: repo, viewerPermission } = JSON.parse(
    gh(["repo", "view", ...(o.repo ? [o.repo] : []), "--json", "nameWithOwner,viewerPermission"]),
  ) as { nameWithOwner: string; viewerPermission: string };
  if (viewerPermission !== "ADMIN")
    throw new ArtifactError(
      `Only an admin of ${repo} can connect it, and gh is signed in as somebody who is not.`,
      "not_admin",
    );

  const s = session();
  const name = o.project ?? (o.repo ? undefined : detectProject()) ?? repo.split("/")[1]!;
  const all = await trackers();
  const tracker = all.find((t) => same(t.project, name));
  if (!tracker) throw new ArtifactError(`${noIssuesIn(name, all)} Name one with --project.`, "no_tracker");
  const { project } = tracker;

  const notes: string[] = [];
  const onGithub = (JSON.parse(gh(["api", `repos/${repo}/hooks?per_page=100`])) as GhHook[]).filter((h) =>
    h.config?.url?.startsWith(`${s.origin}/hooks/github/`),
  );
  const onSite = (await hooksOf(s)).filter((h) => !h.approve_url);
  let hook: HookSummary | undefined;
  for (const there of onGithub) {
    const here = onSite.find((h) => h.url === there.config!.url);
    if (!here)
      notes.push(
        `GitHub also has a webhook that this site no longer listens to; you can delete it: https://github.com/${repo}/settings/hooks/${there.id}`,
      );
    else if (here.project === null || same(here.project, project)) {
      hook = here;
      if (!there.active)
        notes.push(`It is switched off on GitHub: https://github.com/${repo}/settings/hooks/${there.id}`);
    }
  }
  const made = !hook;

  if (!hook) {
    hook = await signedJson<HookSummary>(s, "POST", API, { source: repo, project });
    if (hook.approve_url) {
      say(
        `${repo} is to be connected with the issues of ${project}. The owner says yes to that here:\n\n  ${hook.approve_url}\n\nWaiting… (Once that is done, the same command goes on from there, should this one be stopped.)`,
      );
      if (o.browser !== false) openBrowser(hook.approve_url, {});
      hook = await until(s, hook, (h) => !h.approve_url, o.patienceMs ?? PATIENCE_MS, pollMs);
      if (!hook) throw new ArtifactError("The owner said no.", "denied");
      if (hook.approve_url)
        throw new ArtifactError(
          `The owner has not said yes yet. Run the same command again once they have: ${hook.approve_url}`,
          "waiting",
        );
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
    hook = (await until(s, hook, (h) => h.last_at !== before, o.helloMs ?? HELLO_MS, pollMs)) ?? hook;
    if (hook.last_at === before)
      notes.push(
        `GitHub has the webhook, but nothing it sent has arrived yet. What it tried: https://github.com/${repo}/settings/hooks`,
      );
    notes.push(
      `Pull requests from before today: \`artifact issue sync${o.repo ? ` --repo ${repo}` : ""}\` takes them in.`,
    );
  }

  if (o.autolink) {
    const [prefix, to] = [`${tracker.key}-`, `${s.origin}/issues/${tracker.key}-<num>`];
    const there = (
      JSON.parse(gh(["api", `repos/${repo}/autolinks`])) as { key_prefix: string; url_template: string }[]
    ).find((l) => same(l.key_prefix, prefix));
    if (!there) {
      gh(
        ["api", `repos/${repo}/autolinks`, "--method", "POST", "--input", "-"],
        JSON.stringify({ key_prefix: prefix, url_template: to, is_alphanumeric: false }),
      );
      notes.push(`${prefix}12 is now a link on GitHub.`);
    } else if (there.url_template !== to)
      notes.push(
        `On GitHub ${prefix}12 leads to ${there.url_template}; change that here: https://github.com/${repo}/settings/key_links`,
      );
  }
  return { repo, project, made, last_at: hook.last_at, last_result: hook.last_result, notes };
}

export function formatConnected(r: Connected): string {
  return [
    `${r.made ? "Connected" : "Connected already"}: pull requests of ${r.repo} move the issues of ${r.project}.${r.last_at ? ` Last heard from GitHub ${minute(r.last_at)}: ${r.last_result}.` : ""}`,
    ...r.notes,
  ].join("\n");
}
