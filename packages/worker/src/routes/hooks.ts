/**
 * What GitHub tells the site: pull requests and pushes, to POST /hooks/github/<id>. Only what is signed with
 * the hook's secret counts. The secret is derived from SESSION_SECRET and the hook's id, so the database does
 * not hold it. Pull requests from forks are left out: anybody can open one, and it could name any issue.
 */
import { pullSchema } from "@artifact/shared";
import { Hono } from "hono";
import type { AppEnv } from "../app-env.ts";
import { applyCommits, applyPull } from "../db/issue-pulls.ts";
import { apiError } from "../lib/api-error.ts";
import { base64url, utf8 } from "../lib/encoding.ts";

const MAX_BODY_BYTES = 5 * 1024 * 1024;

const hmacKey = (secret: string) => crypto.subtle.importKey("raw", utf8(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** The secret to give GitHub with a hook's address. Domain-separated from the other things SESSION_SECRET signs. */
export async function hookSecret(sessionSecret: string, id: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(sessionSecret), utf8(`github-hook\0${id}`))));
}

async function signed(secret: string, header: string | undefined, body: ArrayBuffer): Promise<boolean> {
  const mac = /^sha256=([0-9a-f]{64})$/.exec(header ?? "")?.[1];
  if (!mac) return false;
  return crypto.subtle.verify("HMAC", await hmacKey(secret), Uint8Array.from(mac.match(/../g)!, (h) => parseInt(h, 16)), body);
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

const who = (login: string | undefined) => ({ userId: null, deviceId: null, name: (login ?? "GitHub").slice(0, 100) });

async function onPull(db: D1Database, e: PullEvent): Promise<string> {
  const p = e.pull_request;
  if (!p?.head?.repo?.full_name || p.head.repo.full_name !== p.base?.repo?.full_name) return "a pull request from a fork: left out";
  const pull = pullSchema.safeParse({
    url: p.html_url,
    title: p.title,
    body: p.body,
    branch: p.head.ref,
    state: p.merged ? "merged" : p.state === "closed" ? "closed" : p.draft ? "draft" : "open",
    at: p.updated_at,
    into_default: p.base.ref === (e.repository?.default_branch ?? p.base.ref),
  });
  if (!pull.success) return "a pull request that says too little";
  const issues = await applyPull(db, pull.data, who(e.sender?.login));
  return `${pull.data.url.replace(/^https:\/\/[^/]+\//, "").replace("/pull/", "#")} (${pull.data.state}): ${issues.map((i) => i.key).join(", ") || "names no issue"}`;
}

async function onPush(db: D1Database, e: PushEvent): Promise<string> {
  if (e.deleted || e.ref !== `refs/heads/${e.repository?.default_branch}`) return "a push to another branch: left out";
  const commits = (e.commits ?? []).flatMap((c) => (typeof c.url === "string" && /^https:\/\/\S+$/.test(c.url) && typeof c.message === "string" ? [{ url: c.url, message: c.message }] : []));
  const issues = await applyCommits(db, commits, who(e.sender?.login));
  return `a push to ${e.repository!.default_branch}: ${[...new Set(issues)].join(", ") || "names no issue"}`;
}

export const hooks = new Hono<AppEnv>();

hooks.post("/github/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^[0-9a-z]{16}$/.test(id) || !(await c.env.DB.prepare("select 1 from issue_hooks where id = ?").bind(id).first())) return apiError(c, 404, "not_found", "There is no such hook.");
  if (Number(c.req.header("content-length") ?? 0) > MAX_BODY_BYTES) return apiError(c, 413, "too_large", "That is more than a hook takes.");
  const body = await c.req.arrayBuffer();
  if (body.byteLength > MAX_BODY_BYTES) return apiError(c, 413, "too_large", "That is more than a hook takes.");
  if (!(await signed(await hookSecret(c.env.SESSION_SECRET, id), c.req.header("x-hub-signature-256"), body))) return apiError(c, 401, "bad_signature", "The signature does not fit the hook's secret.");
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return apiError(c, 400, "bad_request", "Set the hook's content type to application/json.");
  }
  const event = c.req.header("x-github-event");
  const result = event === "pull_request" ? await onPull(c.env.DB, payload as PullEvent) : event === "push" ? await onPush(c.env.DB, payload as PushEvent) : event === "ping" ? "connected" : `${(event ?? "nothing").slice(0, 40)}: left out`;
  await c.env.DB.prepare("update issue_hooks set last_at = ?, last_result = ? where id = ?").bind(new Date().toISOString(), result.slice(0, 500), id).run();
  return c.json({ ok: true, result });
});

hooks.all("*", (c) => apiError(c, 404, "not_found", "GitHub posts here; there is nothing to open."));
