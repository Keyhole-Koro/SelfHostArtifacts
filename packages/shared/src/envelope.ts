import { z } from "zod";

/**
 * Something encrypted, as the site keeps it for the vault and for secrets that are handed over. The site has no key to
 * any of it, so these check its form alone. How it is encrypted is in secret.ts and vault.ts.
 */

/** Uncompressed P-256 point (65 bytes) in base64url. */
const P256_PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/;
const IV = z.string().regex(/^[A-Za-z0-9_-]{16}$/, "iv must be 12 bytes");

/** AES-GCM adds a 16-byte tag; base64url grows by 4/3. */
const ciphertext = (mostBytes: number, tooLarge: string) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/)
    .max(Math.ceil(((mostBytes + 16) * 4) / 3), tooLarge);

export const publicKeySchema = z.string().regex(P256_PUBLIC_KEY, "public_key must be a P-256 public key");

/** Encrypted for whoever has the private key to a P-256 public key: envelope v1. `mostBytes` counts the plaintext. */
export const envelopeSchema = (mostBytes: number, tooLarge: string) =>
  z.object({
    v: z.literal(1),
    epk: z.string().regex(P256_PUBLIC_KEY, "epk must be a P-256 public key"),
    iv: IV,
    ct: ciphertext(mostBytes, tooLarge),
  });
export type Envelope = z.infer<ReturnType<typeof envelopeSchema>>;

/** Encrypted with a key that both sides have (AES-256-GCM). */
export const sealedSchema = (mostBytes: number, tooLarge: string) =>
  z.object({ v: z.literal(1), iv: IV, ct: ciphertext(mostBytes, tooLarge) });
export type Sealed = z.infer<ReturnType<typeof sealedSchema>>;
