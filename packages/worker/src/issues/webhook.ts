/**
 * What GitHub tells the site: pull requests, pushes and runs of workflows (runs.ts), to POST /hooks/github/<id>. Only
 * what is signed with the hook's secret counts. The secret is derived from SESSION_SECRET and the hook's id, so the
 * database does not hold it.
 *
 * A hook listens to one repository, or to all of an owner's, and may be for the issues of one project only: whoever
 * can write there could name any issue. Pull requests from forks are left out, as anybody can open one of those.
 * Between branches of the repository itself, only somebody who may write to it can.
 */

import { pullSchema } from "@codesk/shared";
import { Hono } from "hono";
import type { AppEnv } from "../core/app.ts";
import { Refusal } from "../core/refusal.ts";
import { isSignatureOf, signatureOf } from "../core/signed.ts";
import type { Work } from "../core/work.ts";
import { approvedHook, type HookRow, heard } from "./hooks.ts";
import { applyCommits, applyPulls } from "./pulls.ts";
import { onRun, type RunEvent } from "./runs.ts";

const MAX_BODY_BYTES = 5 * 1024 * 1024;

/** What GitHub is given for a hook: where to write to, and the secret to sign it with. */
export const hookUrl = (origin: string, id: string): string => `${origin}/hooks/github/${id}`;
/** Domain-separated from the other things SESSION_SECRET signs. */
export const hookSecret = (sessionSecret: string, id: string): Promise<string> =>
  signatureOf(`github-hook\0${id}`, sessionSecret);

async function signed(secret: string, header: string | undefined, body: ArrayBuffer): Promise<boolean> {
  const hex = /^sha256=([0-9a-f]{64})$/.exec(header ?? "")?.[1];
  if (!hex) return false;
  const signature = Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));
  return isSignatureOf(signature, body, secret);
}

interface Repo {
  full_name?: string;
  html_url?: string;
  default_branch?: string;
}

interface PullEvent {
  pull_request?: {
    html_url?: string;
    title?: string;
    body?: string | null;
    state?: string;
    merged?: boolean;
    draft?: boolean;
    updated_at?: string;
    merged_at?: string | null;
    closed_at?: string | null;
    changed_files?: number;
    additions?: number;
    deletions?: number;
    head?: { ref?: string; sha?: string; repo?: Repo | null };
    base?: { ref?: string; repo?: Repo };
  };
  repository?: Repo;
  sender?: { login?: string };
}

interface PushEvent {
  ref?: string;
  deleted?: boolean;
  repository?: Repo;
  commits?: { url?: string; message?: string }[];
  sender?: { login?: string };
}

/** The hook listens to this repository: it is "my-org/app" itself, or one of "my-org". */
const hears = (hook: HookRow, repo: string | undefined): boolean => {
  const [is, wants] = [(repo ?? "").toLowerCase(), hook.source.toLowerCase()];
  return wants.includes("/") ? is === wants : is.startsWith(`${wants}/`);
};

async function onPull(work: Work, hook: HookRow, e: PullEvent): Promise<string> {
  const p = e.pull_request;
  if (!p?.head?.repo?.full_name || p.head.repo.full_name !== p.base?.repo?.full_name)
    return "a pull request from a fork: left out";
  const pull = pullSchema.safeParse({
    url: p.html_url,
    title: p.title,
    body: p.body,
    branch: p.head.ref,
    state: p.merged ? "merged" : p.state === "closed" ? "closed" : p.draft ? "draft" : "open",
    at: p.updated_at,
    since: p.merged_at ?? p.closed_at ?? undefined,
    into_default: p.base.ref === (e.repository?.default_branch ?? p.base.ref),
    by: e.sender?.login?.slice(0, 100),
    head: p.head.sha,
    files: p.changed_files,
    additions: p.additions,
    deletions: p.deletions,
  });
  if (!pull.success) return "a pull request that says too little";
  const [issues] = await applyPulls(work, [pull.data], hook.project);
  const name = pull.data.url.replace(/^https:\/\/[^/]+\//, "").replace("/pull/", "#");
  return `${name} (${pull.data.state}): ${issues!.map((issue) => issue.key).join(", ") || "names no issue"}`;
}

async function onPush(work: Work, hook: HookRow, e: PushEvent): Promise<string> {
  if (e.deleted || e.ref !== `refs/heads/${e.repository?.default_branch}`) return "a push to another branch: left out";
  const commits = (e.commits ?? []).flatMap((c) =>
    typeof c.url === "string" && /^https:\/\/\S+$/.test(c.url) && typeof c.message === "string"
      ? [{ url: c.url, message: c.message }]
      : [],
  );
  const issues = await applyCommits(work, commits, e.sender?.login, hook.project);
  return `a push to ${e.repository!.default_branch}: ${issues.join(", ") || "names no issue"}`;
}

/** Takes in what GitHub tells, and says what came of it. */
async function onEvent(
  work: Work,
  hook: HookRow,
  event: string | undefined,
  payload: PullEvent & PushEvent & RunEvent,
): Promise<string> {
  if (event === "ping") return "connected";
  if (event !== "pull_request" && event !== "push" && event !== "workflow_run")
    return `${(event ?? "nothing").slice(0, 40)}: left out`;
  if (!hears(hook, payload.repository?.full_name))
    return `from ${(payload.repository?.full_name ?? "nowhere").slice(0, 200)}, not ${hook.source}: left out`;
  if (event === "workflow_run") return onRun(work, hook, payload);
  return event === "push" ? onPush(work, hook, payload) : onPull(work, hook, payload);
}

export const hooks = new Hono<AppEnv>();

hooks.post("/github/:id", async (c) => {
  const { work } = c.var;
  const hook = await approvedHook(work.db, c.req.param("id"));
  if (!hook) throw new Refusal(404, "not_found", "There is no such hook.");
  const tooLarge = () => new Refusal(413, "too_large", "That is more than a hook takes.");
  if (Number(c.req.header("content-length") ?? 0) > MAX_BODY_BYTES) throw tooLarge();
  const body = await c.req.arrayBuffer();
  if (body.byteLength > MAX_BODY_BYTES) throw tooLarge();
  if (!(await signed(await hookSecret(c.env.SESSION_SECRET, hook.id), c.req.header("x-hub-signature-256"), body)))
    throw new Refusal(401, "bad_signature", "The signature does not fit the hook's secret.");
  const result = await onEvent(work, hook, c.req.header("x-github-event"), payloadOf(body));
  await heard(work.db, hook.id, result);
  return c.json({ ok: true, result });
});

function payloadOf(body: ArrayBuffer): object {
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new Refusal(400, "bad_request", "Set the hook's content type to application/json.");
  }
  if (payload && typeof payload === "object") return payload;
  throw new Refusal(400, "bad_request", "That is no event of GitHub's.");
}

hooks.all("*", () => {
  throw new Refusal(404, "not_found", "GitHub posts here; there is nothing to open.");
});
