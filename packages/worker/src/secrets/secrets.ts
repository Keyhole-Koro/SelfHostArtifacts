import {
  SECRET_DEFAULT_HOURS,
  type SecretCreate,
  type SecretCreateResponse,
  type SecretEnvelope,
  type SecretStatus,
  type SecretSummary,
} from "@artifact/shared";
import { audit } from "../core/audit.ts";
import { fromBase64url, randomId, randomToken, sha256Hex, utf8 } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import type { Reader, Work } from "../core/work.ts";
import { sealForRecipient } from "./seal.ts";
import {
  type Claimant,
  claimRequest,
  claimShare,
  finishSecret,
  insertSecret,
  markOpened,
  newestSecrets,
  type SecretRow,
  sealRequest,
  secretById,
  secretByTokenHash,
} from "./store.ts";

/**
 * Handing over a secret with a link. The browser that opens the link first makes a key pair, and only that browser can
 * read the secret. The site passes on what it cannot read, and drops it when the secret is received, deleted or expired.
 *
 *     request   waiting → claimed (by a browser's public key) → sealed (the sender encrypted for it) → received
 *     share     waiting (encrypted already, under the key in the link's #) → sealed (for the first browser) → received
 */

export function statusOf(row: SecretRow, now = Date.now()): SecretStatus {
  if (row.finished_by === "recipient") return "received";
  if (row.finished_by === "owner" || row.finished_by === "device") return "deleted";
  if (row.finished_by === "expiry" || Date.parse(row.expires_at) <= now) return "expired";
  if (row.sealed_at) return "sealed";
  return row.claimed_at ? "claimed" : "waiting";
}

/** Whether its link still works. */
export const inLife = (row: SecretRow, now = Date.now()): boolean =>
  row.finished_at === null && Date.parse(row.expires_at) > now;

const summary = (row: SecretRow): SecretSummary => ({
  id: row.id,
  mode: row.mode,
  label: row.label,
  status: statusOf(row),
  created_at: row.created_at,
  expires_at: row.expires_at,
  claimed_at: row.claimed_at,
  claim_ip: row.claim_ip,
  claim_user_agent: row.claim_user_agent,
  public_key: row.public_key,
  sealed_at: row.sealed_at,
  opened_at: row.opened_at,
  finished_at: row.finished_at,
});

const target = (row: Pick<SecretRow, "id">) => ({ type: "secret", id: row.id });

// --- The sender ---

/** Makes the link. Only the answer has it: the site keeps a hash of its token. */
export async function createSecret(work: Work, deviceId: string, asked: SecretCreate): Promise<SecretCreateResponse> {
  const hours = asked.expires_in_hours ?? SECRET_DEFAULT_HOURS;
  const token = randomToken();
  const row = {
    id: randomId(),
    mode: asked.share ? ("share" as const) : ("request" as const),
    token_hash: await sha256Hex(token),
    label: asked.label,
    created_by: deviceId,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + hours * 3600e3).toISOString(),
    ciphertext: asked.share ? JSON.stringify(asked.share) : null,
  };
  await insertSecret(work.db, row);
  await audit(work, "secret.create", target(row), { metadata: { hours, mode: row.mode } });
  const { id, mode, label, expires_at } = row;
  return { id, mode, url: `${work.config.origin}/secret/${token}`, label, expires_at };
}

export const listSecrets = async ({ db }: Reader, limit: number): Promise<SecretSummary[]> =>
  (await newestSecrets(db, limit)).map(summary);

export async function secretNamed({ db }: Reader, id: string): Promise<SecretRow> {
  const row = await secretById(db, id);
  if (!row) throw new Refusal(404, "not_found", "No secret request has this id.");
  return row;
}

export const describeSecret = async (reader: Reader, id: string): Promise<SecretSummary> =>
  summary(await secretNamed(reader, id));

/** The request to send a secret to: a browser has opened its link, and nothing was sent yet. */
export async function claimedRequest(reader: Reader, id: string): Promise<SecretRow> {
  const row = await secretNamed(reader, id);
  if (row.mode === "share")
    throw new Refusal(
      409,
      "share_mode",
      "This is a share link: its ciphertext was put when it was made, and the first browser that opens it reads it.",
    );
  const status = statusOf(row);
  if (status === "claimed") return row;
  if (status === "waiting")
    throw new Refusal(
      409,
      "not_claimed",
      "Nobody has opened the link yet. Send it to the recipient, then wait until the status is claimed.",
    );
  if (status === "sealed")
    throw new Refusal(
      409,
      "already_sealed",
      "This request already holds a secret. Delete it and make a new request to send another.",
    );
  throw new Refusal(410, "gone", `This request has ended (${status}). Make a new request.`);
}

export async function sendSecret(work: Work, row: SecretRow, envelope: SecretEnvelope): Promise<void> {
  if (!(await sealRequest(work.db, row.id, JSON.stringify(envelope), new Date().toISOString())))
    throw new Refusal(409, "not_sealed", "The request changed while sending. Check its status and try again.");
  await audit(work, "secret.seal", target(row));
}

/** Ends it from the sender's side. False when it had ended before. */
export async function deleteSecret(work: Work, id: string, by: "owner" | "device"): Promise<boolean> {
  const ended = await finishSecret(work.db, id, by, new Date().toISOString());
  if (ended) await audit(work, "secret.delete", target({ id }));
  return ended;
}

// --- The recipient ---

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const NOT_A_KEY = "public_key must be a P-256 public key.";

/** What a link leads to, while it works. */
export async function secretBehind({ db }: Reader, token: string): Promise<SecretRow | undefined> {
  const row = TOKEN.test(token) ? await secretByTokenHash(db, await sha256Hex(token)) : undefined;
  return row && inLife(row) ? row : undefined;
}

/** Hands the link to the browser with this public key, if it is the first. Says where the secret stands then. */
export async function claimSecret(
  work: Work,
  row: SecretRow,
  publicKey: string,
): Promise<{ won: boolean; status: SecretStatus }> {
  await checkPoint(publicKey);
  const by: Claimant = { publicKey, ip: work.request.ip, userAgent: work.request.userAgent };
  const now = new Date().toISOString();
  if (row.mode === "request") {
    if (!(await claimRequest(work.db, row.id, by, now))) return { won: false, status: statusOf(row) };
  } else {
    if (row.claimed_at || !row.ciphertext) return { won: false, status: statusOf(row) };
    // The site cannot read what it wraps: its key is in the part of the link after #, which browsers do not send.
    const wrapped = await sealForRecipient(row.id, publicKey, utf8(row.ciphertext));
    const envelopes = { inner: row.ciphertext, wrapped: JSON.stringify(wrapped) };
    if (!(await claimShare(work.db, row.id, by, envelopes, now))) return { won: false, status: "sealed" };
  }
  await audit(work, "secret.claim", target(row));
  return { won: true, status: row.mode === "request" ? "claimed" : "sealed" };
}

/** Refuses bytes that are no point on the curve. */
async function checkPoint(publicKey: string): Promise<void> {
  try {
    await crypto.subtle.importKey("raw", fromBase64url(publicKey), { name: "ECDH", namedCurve: "P-256" }, true, []);
  } catch {
    throw new Refusal(400, "bad_request", NOT_A_KEY);
  }
}

/** The envelope for the browser that claimed the link, once there is one. */
export async function openSecret(work: Work, row: SecretRow): Promise<SecretEnvelope | undefined> {
  // A share that nobody claimed has an envelope too, but not one to hand out: it is not for a single browser yet.
  if (!row.sealed_at || !row.ciphertext) return undefined;
  if (await markOpened(work.db, row.id, new Date().toISOString())) await audit(work, "secret.open", target(row));
  return JSON.parse(row.ciphertext) as SecretEnvelope;
}

export async function receiveSecret(work: Work, row: SecretRow): Promise<void> {
  if (!(await finishSecret(work.db, row.id, "recipient", new Date().toISOString())))
    throw new Refusal(409, "not_opened", "Nobody has opened this secret yet.");
  await audit(work, "secret.receive", target(row));
}
