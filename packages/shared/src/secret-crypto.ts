/**
 * The cryptography of a secret on its way to somebody, as the recipient's browser does it; secret.ts tells what the
 * envelopes are. It is Web Crypto only, so the browser, Node and the Worker run the same code, and an entry of its own
 * (@artifact/shared/secret-crypto), because the rest of this package brings zod along.
 */
import type { SecretEnvelope, SecretPlaintext, SecretShareEnvelope } from "./secret.ts";

/** What a ciphertext is for goes into its key and is signed with it, so that it cannot be used for anything else. */
export const SECRET_INFO = "artifact-secret v1";
export const SECRET_SHARE_INFO = "artifact-secret share v1";
/** 32 random bytes in base64url: the part of a share link after #. */
export const SECRET_LINK_KEY = /^[A-Za-z0-9_-]{43}$/;

const P256 = { name: "ECDH", namedCurve: "P-256" };

/** Browsers, Node and Cloudflare each have a type of their own for a key. */
export type WebCryptoKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

/** The recipient's keys. The private one cannot be exported: it never leaves the browser that made it. */
export interface RecipientKeys {
  privateKey: WebCryptoKey;
  publicKey: string;
}

export async function makeKeys(): Promise<RecipientKeys> {
  // The casts are for Cloudflare's types, which do not tell from what is asked for what one gets.
  const pair = await crypto.subtle.generateKey(P256, false, ["deriveBits"]);
  const { privateKey, publicKey } = pair as { privateKey: WebCryptoKey; publicKey: WebCryptoKey };
  return { privateKey, publicKey: base64url((await crypto.subtle.exportKey("raw", publicKey)) as ArrayBuffer) };
}

/** Twelve digits for a public key, such as "0412 7781 3390", which two people can read to each other. */
export async function fingerprint(publicKey: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", fromBase64url(publicKey));
  const number = new DataView(hash).getBigUint64(0) % 1_000_000_000_000n;
  const digits = number.toString().padStart(12, "0");
  return digits.replace(/^(\d{4})(\d{4})/, "$1 $2 ");
}

/**
 * What is in the envelope that was made for these keys and this secret: the items, or for a share link the sender's own
 * envelope. It throws when the envelope is for another key or secret, or was changed on its way.
 */
export async function openEnvelope<Content extends SecretPlaintext | SecretShareEnvelope>(
  { privateKey, publicKey }: RecipientKeys,
  id: string,
  envelope: SecretEnvelope,
): Promise<Content> {
  const sender = fromBase64url(envelope.epk);
  const ecdh = { name: "ECDH", public: await crypto.subtle.importKey("raw", sender, P256, false, []) };
  const shared = await crypto.subtle.deriveBits(ecdh, privateKey, 256);
  const salt = new Uint8Array([...sender, ...fromBase64url(publicKey)]);
  const info = utf8(`${SECRET_INFO}\0${id}`);
  return decrypt(await aesKey(shared, salt, info), info, envelope);
}

/** The key of a share link, from the part after its "#". It cannot be exported either. */
export const linkKey = (linkSecret: string): Promise<WebCryptoKey> =>
  aesKey(fromBase64url(linkSecret), new Uint8Array(0), utf8(SECRET_SHARE_INFO));

/** What is in the envelope that the sender of a share link has made. */
export const openShare = (key: WebCryptoKey, envelope: SecretShareEnvelope): Promise<SecretPlaintext> =>
  decrypt(key, utf8(SECRET_SHARE_INFO), envelope);

type Bytes = Uint8Array<ArrayBuffer>;

async function aesKey(secret: ArrayBuffer | Bytes, salt: Bytes, info: Bytes): Promise<WebCryptoKey> {
  const material = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  const hkdf = { name: "HKDF", hash: "SHA-256", salt, info };
  return crypto.subtle.deriveKey(hkdf, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}

async function decrypt<Content>(key: WebCryptoKey, info: Bytes, { v, iv, ct }: SecretShareEnvelope): Promise<Content> {
  if (v !== 1) throw new Error("Unsupported envelope");
  const gcm = { name: "AES-GCM", iv: fromBase64url(iv), additionalData: info };
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(gcm, key, fromBase64url(ct))));
}

const utf8 = (text: string) => new TextEncoder().encode(text) as Bytes;

function base64url(bytes: ArrayBuffer): string {
  const binary = String.fromCharCode(...new Uint8Array(bytes));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(text: string): Bytes {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
