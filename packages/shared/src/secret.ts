import { z } from "zod";

/**
 * Secret handoff: the recipient's browser makes an ECDH P-256 key pair and keeps the private key;
 * the sender encrypts to its public key on their own computer; the Worker only relays the public
 * key and the ciphertext. See docs/design.md, "秘密の受け渡し".
 *
 * Envelope v1: the sender makes a one-time P-256 key pair, derives 256 bits with ECDH, runs
 * HKDF-SHA256 (salt = sender public key || recipient public key, info = SECRET_INFO "\0" id) to an
 * AES-256-GCM key, and encrypts the JSON plaintext with a random 12-byte IV and SECRET_INFO "\0" id
 * as additional data, so a ciphertext cannot be moved to another request.
 *
 * Share mode (a link made ahead of time): the sender makes a random 32-byte link secret, puts it
 * after the # of the link (browsers never send that part), and encrypts the JSON plaintext with
 * AES-256-GCM under HKDF-SHA256(link secret, salt empty, info SECRET_SHARE_INFO); the additional
 * data is SECRET_SHARE_INFO too. The Worker stores that inner envelope. When the first browser
 * registers its public key, the Worker wraps the inner envelope in an envelope v1 for that key and
 * keeps only the result, so reading it needs both the link and that browser's private key.
 */
export { SECRET_INFO, SECRET_LINK_KEY, SECRET_SHARE_INFO } from "./secret-crypto.ts";

export const SECRET_DEFAULT_HOURS = 72;
/** Safari deletes a site's storage (and so the recipient's key) after 7 days without a visit. */
export const SECRET_MAX_HOURS = 168;
export const MAX_SECRET_LABEL = 100;
export const MAX_SECRET_ITEMS = 50;
export const MAX_SECRET_NAME = 100;
export const MAX_SECRET_VALUE = 4096;
export const MAX_SECRET_PLAINTEXT_BYTES = 16 * 1024;

const B64URL = /^[A-Za-z0-9_-]+$/;
/** Uncompressed P-256 point (65 bytes) in base64url. */
export const P256_PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/;

/** AES-GCM adds a 16-byte tag; base64url grows by 4/3. */
const MAX_CT = Math.ceil(((MAX_SECRET_PLAINTEXT_BYTES + 16) * 4) / 3);

/** The inner envelope of share mode, encrypted under the key from the link secret. */
export const secretShareEnvelopeSchema = z.object({
  v: z.literal(1),
  iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/, "iv must be 12 bytes"),
  ct: z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/)
    .max(MAX_CT, "the secret is too large"),
});
export type SecretShareEnvelope = z.infer<typeof secretShareEnvelopeSchema>;

export const secretCreateSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "label is empty")
    .max(MAX_SECRET_LABEL, `label is longer than ${MAX_SECRET_LABEL} characters`),
  expires_in_hours: z
    .number()
    .int()
    .min(1)
    .max(SECRET_MAX_HOURS, `a request lasts at most ${SECRET_MAX_HOURS} hours`)
    .optional(),
  /** Present for share mode: the ciphertext is put now, and the first browser that opens the link reads it. */
  share: secretShareEnvelopeSchema.optional(),
});
export type SecretCreate = z.infer<typeof secretCreateSchema>;

/** request: the recipient opens the link, then the sender encrypts for their key. share: the sender put the ciphertext first. */
export type SecretMode = "request" | "share";

export const secretEnvelopeSchema = z.object({
  v: z.literal(1),
  epk: z.string().regex(P256_PUBLIC_KEY, "epk must be a P-256 public key"),
  iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/, "iv must be 12 bytes"),
  ct: z.string().regex(B64URL).max(MAX_CT, "the secret is too large"),
});
export type SecretEnvelope = z.infer<typeof secretEnvelopeSchema>;

export const secretSealSchema = z.object({ envelope: secretEnvelopeSchema });

export const secretClaimSchema = z.object({
  public_key: z.string().regex(P256_PUBLIC_KEY, "public_key must be a P-256 public key"),
});

export interface SecretItem {
  name: string;
  value: string;
}

/** What is encrypted. */
export interface SecretPlaintext {
  items: SecretItem[];
}

/**
 * waiting: nobody opened the link yet. claimed: a browser opened it and sent its public key.
 * sealed: the ciphertext is there for that browser (in share mode, from the moment it opened).
 * received: the recipient deleted it after reading.
 * deleted: the owner or an agent deleted it. expired: the time ran out.
 */
export type SecretStatus = "waiting" | "claimed" | "sealed" | "received" | "deleted" | "expired";

export interface SecretCreateResponse {
  id: string;
  mode: SecretMode;
  /** The link for the recipient. It is shown only here: the server keeps a hash of its token. In share mode the sender appends #<link secret>. */
  url: string;
  label: string;
  expires_at: string;
}

export interface SecretSummary {
  id: string;
  mode: SecretMode;
  label: string;
  status: SecretStatus;
  created_at: string;
  expires_at: string;
  claimed_at: string | null;
  claim_ip: string | null;
  claim_user_agent: string | null;
  /** The recipient's public key, once claimed. Compute the fingerprint locally; do not trust a server-made one. */
  public_key: string | null;
  sealed_at: string | null;
  opened_at: string | null;
  finished_at: string | null;
}

export interface SecretListResponse {
  secrets: SecretSummary[];
}
