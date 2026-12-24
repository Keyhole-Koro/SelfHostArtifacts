import type { SecretCreateResponse, SecretListResponse, SecretSummary } from "@artifact/shared";
import { ArtifactError, session, signedJson } from "./client.ts";
import { encryptForLink, encryptForRecipient, fingerprint, type KeySelection, readSecretItems } from "./secret.ts";

/**
 * A single-use link that creates a view-only browser session as the person who approved this
 * computer, then shows `url` or the list of artifacts.
 */
export async function loginLink(url?: string): Promise<string> {
  const s = session();
  let next = "/";
  if (url) {
    const target = new URL(url, s.origin);
    if (target.host !== new URL(s.origin).host) throw new ArtifactError(`Not a page of ${s.origin}: ${url}`, "bad_url");
    next = target.pathname + target.search;
  }
  const { url: link } = await signedJson<{ url: string }>(s, "POST", "/api/v1/login-links", { next });
  return link;
}

// --- Secret handoff ---

const SECRET_ID = /^[0-9a-z]{16}$/;

function secretId(id: string): string {
  const trimmed = id.trim();
  if (!SECRET_ID.test(trimmed)) {
    throw new ArtifactError(
      `"${id}" is not a secret request id. Use the id that secret_request returned ("artifact secret status" lists them), not the recipient's link.`,
      "bad_id",
    );
  }
  return trimmed;
}

export interface SecretState extends SecretSummary {
  /** Computed here from the public key, so a server that swapped the key cannot fake it. */
  fingerprint: string | null;
}

async function withFingerprint(summary: SecretSummary): Promise<SecretState> {
  return { ...summary, fingerprint: summary.public_key ? await fingerprint(summary.public_key) : null };
}

export async function secretRequest(label: string, hours?: number): Promise<SecretCreateResponse> {
  const body: Record<string, unknown> = { label };
  if (hours !== undefined) body["expires_in_hours"] = hours;
  return signedJson<SecretCreateResponse>(session(), "POST", "/api/v1/secrets", body);
}

export interface SecretShareResult extends SecretCreateResponse {
  /** Names only, never values. */
  names: string[];
}

/**
 * Share mode: encrypts the values here under a fresh link secret, stores only the ciphertext, and
 * returns the recipient's link with the link secret after #. The first browser that opens the
 * link and presses Show reads it; no further step is needed.
 */
export async function secretShare(
  label: string,
  filePath: string,
  keys?: KeySelection,
  hours?: number,
): Promise<SecretShareResult> {
  const items = readSecretItems(filePath, keys);
  const { linkSecret, envelope } = await encryptForLink({ items });
  const body: Record<string, unknown> = { label, share: envelope };
  if (hours !== undefined) body["expires_in_hours"] = hours;
  const s = session();
  const r = await signedJson<SecretCreateResponse>(s, "POST", "/api/v1/secrets", body);
  if (r.mode !== "share") {
    // A Worker from before share links ignores `share` and makes an ordinary request: undo it.
    await signedJson(s, "DELETE", `/api/v1/secrets/${r.id}`).catch(() => undefined);
    throw new ArtifactError(
      "This deployment does not support share links yet. Update the Worker (pnpm run deploy), then try again.",
      "unsupported",
    );
  }
  return { ...r, url: `${r.url}#${linkSecret}`, names: items.map((i) => i.name) };
}

export async function secretStatus(id: string): Promise<SecretState> {
  return withFingerprint(await signedJson<SecretSummary>(session(), "GET", `/api/v1/secrets/${secretId(id)}`));
}

export async function secretList(limit = 25): Promise<SecretListResponse> {
  return signedJson<SecretListResponse>(session(), "GET", `/api/v1/secrets?limit=${limit}`);
}

export interface SecretSendResult {
  id: string;
  /** Names only, never values. */
  names: string[];
  fingerprint: string;
}

const NOT_READY: Record<string, string> = {
  waiting: "Nobody has opened the link yet. Send it to the recipient and wait until the status is claimed.",
  sealed: "This request already holds a secret. Delete it and make a new request to send something else.",
  received: "The recipient already received and deleted this request. Make a new request.",
  deleted: "This request was deleted. Make a new request.",
  expired: "This request has expired. Make a new request.",
};

export async function secretSend(id: string, filePath: string, keys?: KeySelection): Promise<SecretSendResult> {
  const s = session();
  const sid = secretId(id);
  const items = readSecretItems(filePath, keys);
  const state = await signedJson<SecretSummary>(s, "GET", `/api/v1/secrets/${sid}`);
  if (state.mode === "share") {
    throw new ArtifactError(
      "This is a share link: its values were put when it was made. Make a new one with secret_share to send something else.",
      "share_mode",
    );
  }
  if (state.status !== "claimed" || !state.public_key) {
    throw new ArtifactError(NOT_READY[state.status] ?? `The request is ${state.status}.`, `secret_${state.status}`);
  }
  const envelope = await encryptForRecipient(sid, state.public_key, { items });
  await signedJson(s, "PUT", `/api/v1/secrets/${sid}/sealed`, { envelope });
  return { id: sid, names: items.map((i) => i.name), fingerprint: await fingerprint(state.public_key) };
}

export async function secretDelete(id: string): Promise<{ status: string }> {
  return signedJson<{ status: string }>(session(), "DELETE", `/api/v1/secrets/${secretId(id)}`);
}
