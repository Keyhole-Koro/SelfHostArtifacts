/**
 * What GitHub tells the site: pull requests and pushes, to POST /hooks/github/<id>. Only what is signed with
 * the hook's secret counts. The secret is derived from SESSION_SECRET and the hook's id, so the database does
 * not hold it.
 *
 * A hook listens to one repository, or to all of an owner's, and may be for the issues of one project only: whoever
 * can write there could name any issue. Pull requests from forks are left out, as anybody can open one of those.
 * Between branches of the repository itself, only somebody who may write to it can.
 */

import { pullSchema } from "@artifact/shared";
import { Hono } from "hono";
import type { AppEnv } from "../core/app.ts";
import { base64url, utf8 } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { approvedHook, type HookRow, heard } from "./hooks.ts";
import { applyCommits, applyPulls } from "./pulls.ts";

const MAX_BODY_BYTES = 5 * 1024 * 1024;

const hmacKey = (secret: string) =>
  crypto.subtle.importKey("raw", utf8(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** What GitHub is given for a hook: where to write to, and the secret to sign it with. */
export const hookUrl = (origin: string, id: string): string => `${origin}/hooks/github/${id}`;
/** Domain-separated from the other things SESSION_SECRET signs. */
export async function hookSecret(sessionSecret: string, id: string): Promise<string> {
  return base64url(
    new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(sessionSecret), utf8(`github-hook\0${id}`))),
  );
}

async function signed(secret: string, header: string | undefined, body: ArrayBuffer): Promise<boolean> {
  const mac = /^sha256=([0-9a-f]{64})$/.exec(header ?? "")?.[1];
  if (!mac) return false;
  return crypto.subtle.verify(
    "HMAC",
    await hmacKey(secret),
    Uint8Array.from(mac.match(/../g)!, (h) => parseInt(h, 16)),
    body,
  );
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
    head?: { ref?: string; repo?: Repo | null };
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
  payload: PullEvent & PushEvent,
): Promise<string> {
  if (event === "ping") return "connected";
  if (event !== "pull_request" && event !== "push") return `${(event ?? "nothing").slice(0, 40)}: left out`;
  if (!hears(hook, payload.repository?.full_name))
    return `from ${(payload.repository?.full_name ?? "nowhere").slice(0, 200)}, not ${hook.source}: left out`;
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
