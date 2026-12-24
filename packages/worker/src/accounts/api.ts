import type { PairPollResponse, PairStartResponse } from "@artifact/shared";
import { Hono } from "hono";
import { z } from "zod";
import { apiError } from "../core/api-error.ts";
import type { AppEnv } from "../core/app.ts";
import { audit } from "../core/audit.ts";
import { pairingCode } from "../core/encoding.ts";
import { safeNext } from "../core/internal-path.ts";
import { readJson } from "../core/read-json.ts";
import { createLoginLink, createUser, firstRoot, getUser, LOGIN_LINK_SECONDS } from "./users.ts";

/** Pairing a computer. */
export const pairingApi = new Hono<AppEnv>();
export const accountsApi = new Hono<AppEnv>();

const PAIRING_MINUTES = 10;
const MAX_PENDING_PAIRINGS_PER_IP = 3;
const pairStartSchema = z.object({
  name: z.string().trim().min(1).max(64),
  public_key: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "public_key must be a raw Ed25519 key in base64url"),
});

pairingApi.post("/", async (c) => {
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  if (c.env.PAIR_LIMITER) {
    const { success } = await c.env.PAIR_LIMITER.limit({ key: ip });
    if (!success) return apiError(c, 429, "rate_limited", "Too many login attempts. Wait a minute and try again.");
  }
  const parsed = await readJson(c, pairStartSchema);
  if (!parsed.ok) return parsed.res;
  const now = new Date();
  const pending = await c.env.DB.prepare(
    "select count(*) as n from pairings where status = 'pending' and expires_at > ? and requested_ip = ?",
  )
    .bind(now.toISOString(), ip)
    .first<{ n: number }>();
  if ((pending?.n ?? 0) >= MAX_PENDING_PAIRINGS_PER_IP) {
    return apiError(
      c,
      429,
      "rate_limited",
      "Too many logins from this address are waiting for approval. Approve or let them expire first.",
    );
  }
  const code = pairingCode();
  const expires = new Date(now.getTime() + PAIRING_MINUTES * 60_000).toISOString();
  await c.env.DB.prepare(
    "insert into pairings (code, name, public_key, requested_ip, expires_at) values (?, ?, ?, ?, ?)",
  )
    .bind(code, parsed.value.name, parsed.value.public_key, ip, expires)
    .run();
  return c.json<PairStartResponse>(
    { code, approve_url: `${c.get("config").origin}/pair/${code}`, expires_at: expires },
    201,
  );
});

pairingApi.get("/:code", async (c) => {
  const row = await c.env.DB.prepare("select status, device_id, expires_at from pairings where code = ?")
    .bind(c.req.param("code"))
    .first<{ status: string; device_id: string | null; expires_at: string }>();
  if (!row) return c.json<PairPollResponse>({ status: "expired" });
  if (row.status === "approved" && row.device_id)
    return c.json<PairPollResponse>({ status: "approved", device_id: row.device_id });
  if (row.status === "denied") return c.json<PairPollResponse>({ status: "denied" });
  if (Date.parse(row.expires_at) <= Date.now()) return c.json<PairPollResponse>({ status: "expired" });
  return c.json<PairPollResponse>({ status: "pending" });
});

const loginLinkSchema = z.object({ next: z.string().max(2000).optional() });

/**
 * A single-use sign-in link for the browser, for `artifact open`. It signs in as the user who
 * approved this device, but only with permission to browse artifacts. An unowned device may
 * create the first owner during initial bootstrap; it is never transferred to an existing owner.
 */
accountsApi.post("/login-links", async (c) => {
  const parsed = await readJson(c, loginLinkSchema);
  if (!parsed.ok) return parsed.res;
  const device = c.get("device");
  let user = device.userId ? await getUser(c.env.DB, device.userId) : null;
  if (!user && device.userId) {
    // This should normally be handled by deleteUser. Fail closed if an inconsistent row remains.
    await c.env.DB.prepare("update devices set revoked_at = coalesce(revoked_at, ?) where id = ?")
      .bind(new Date().toISOString(), device.id)
      .run();
    return apiError(
      c,
      403,
      "device_owner_missing",
      "The person who approved this device no longer exists. Pair it again.",
    );
  }
  if (!user) {
    const root = await firstRoot(c.env.DB);
    if (root) {
      // Null ownership is reserved for first-owner bootstrap. Never transfer an orphaned key to
      // another owner, because it may belong to a user who was removed.
      await c.env.DB.prepare("update devices set revoked_at = coalesce(revoked_at, ?) where id = ?")
        .bind(new Date().toISOString(), device.id)
        .run();
      return apiError(c, 403, "device_owner_missing", "This device is not associated with an account. Pair it again.");
    }
    user = await createUser(c.env.DB, { name: "Owner", role: "root" });
    await c.env.DB.prepare("update devices set user_id = ? where id = ? and user_id is null")
      .bind(user.id, device.id)
      .run();
  }
  const next = safeNext(parsed.value.next, c.get("config").origin);
  const token = await createLoginLink(c.env.DB, user.id, next, "device");
  await audit(c.var.work, "auth.device_link_create", { type: "user", id: user.id });
  return c.json({ url: `${c.get("config").origin}/auth/link/${token}`, expires_in: LOGIN_LINK_SECONDS }, 201);
});
