import { webcrypto } from "node:crypto";
import type { VaultEnvelope, VaultSealed } from "@artifact/shared";
import { fromUtf8, utf8 } from "./bytes.ts";
import { ArtifactError } from "./error.ts";

/**
 * The cryptography of the vault and of secrets handed over by a link, all of it in Node's Web Crypto. The site only
 * stores what comes out of here.
 *
 * What is wrapped or sealed is bound to a `context` that names its place (vaultContext and SECRET_INFO in
 * @artifact/shared), so it does not open anywhere else.
 */

const subtle = webcrypto.subtle;
const P256 = { name: "ECDH", namedCurve: "P-256" } as const;

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const unb64 = (text: string) => new Uint8Array(Buffer.from(text, "base64url"));

// ---- key pairs: of a computer, of the owner, of a collection ----

interface KeyPair {
  /** Raw uncompressed point, base64url: what the site stores and what others wrap to. */
  publicKey: string;
  /** It travels only as JSON, into the key store or wrapped for someone's public key. */
  privateJwk: webcrypto.JsonWebKey;
}

async function newPair(): Promise<{ privateKey: webcrypto.CryptoKey; raw: Uint8Array }> {
  const { privateKey, publicKey } = await subtle.generateKey(P256, true, ["deriveBits"]);
  return { privateKey, raw: new Uint8Array(await subtle.exportKey("raw", publicKey)) };
}

export async function generateKeyPair(): Promise<KeyPair> {
  const { privateKey, raw } = await newPair();
  return { publicKey: b64(raw), privateJwk: await subtle.exportKey("jwk", privateKey) };
}

/** The public key that a private JWK belongs to (0x04 || x || y). */
export function publicKeyOfJwk(jwk: webcrypto.JsonWebKey): string {
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.x || !jwk.y)
    throw new ArtifactError("The stored key is not a P-256 key.", "bad_key");
  return b64(Buffer.concat([Buffer.of(4), unb64(jwk.x), unb64(jwk.y)]));
}

export function importPrivateKey(jwk: webcrypto.JsonWebKey): Promise<webcrypto.CryptoKey> {
  return subtle.importKey("jwk", jwk, P256, false, ["deriveBits"]);
}

export function parsePrivateJwk(json: string): webcrypto.JsonWebKey {
  let jwk: webcrypto.JsonWebKey | null;
  try {
    jwk = JSON.parse(json) as webcrypto.JsonWebKey | null;
  } catch {
    throw new ArtifactError("The stored key is not valid JSON.", "bad_key");
  }
  if (jwk?.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.d !== "string")
    throw new ArtifactError("The stored key is not a P-256 private key.", "bad_key");
  return jwk;
}

/** Shows that a private key is here, as packPrivateKey gives it: signs a text with it (ECDSA, SHA-256). */
export async function signWith(packed: Uint8Array, text: string): Promise<string> {
  const { kty, crv, x, y, d } = parsePrivateJwk(fromUtf8(packed));
  const ecdsa = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
  const key = await subtle.importKey("jwk", { kty, crv, x, y, d }, ecdsa, false, ["sign"]);
  return b64(new Uint8Array(await subtle.sign(ecdsa, key, utf8(text))));
}

/** A private key as it is wrapped or sealed. */
export const packPrivateKey = (jwk: webcrypto.JsonWebKey) => utf8(JSON.stringify(jwk));
export const unpackPrivateKey = (packed: Uint8Array) => importPrivateKey(parsePrivateJwk(fromUtf8(packed)));

/** 12 digits from SHA-256 of the raw public key, the same as the recipient's page shows. */
export async function fingerprint(publicKey: string): Promise<string> {
  const digest = Buffer.from(await subtle.digest("SHA-256", unb64(publicKey)));
  const digits = (digest.readBigUInt64BE() % 1_000_000_000_000n).toString().padStart(12, "0");
  return digits.match(/.{4}/g)!.join(" ");
}

// ---- under a key of 32 bytes ----

/** 32 random bytes: a data key, or a secret from which one is derived. */
export const randomKey = () => webcrypto.getRandomValues(new Uint8Array(32));

/** The key for one context out of a secret: HKDF-SHA256. */
export async function deriveKey(
  secret: Uint8Array | ArrayBuffer,
  context: string,
  salt = new Uint8Array(0),
): Promise<Uint8Array> {
  const source = await subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: utf8(context) }, source, 256),
  );
}

async function aesKey(key: Uint8Array, usage: "encrypt" | "decrypt"): Promise<webcrypto.CryptoKey> {
  if (key.length !== 32) throw new ArtifactError("A data key is 32 bytes.", "bad_key");
  return subtle.importKey("raw", key, "AES-GCM", false, [usage]);
}

/** AES-256-GCM, with the context as additional data. */
export async function seal(key: Uint8Array, context: string, plaintext: Uint8Array): Promise<VaultSealed> {
  const aes = await aesKey(key, "encrypt");
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(context) }, aes, plaintext);
  return { v: 1, iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}

/** Another version may have other fields, so this is looked at before them. */
function checkVersion(sealed: { v: number }): void {
  if (sealed.v !== 1) throw new ArtifactError("Unsupported envelope.", "bad_envelope");
}

export async function open(
  key: Uint8Array,
  context: string,
  sealed: VaultSealed,
  failure = "The value could not be opened: wrong key, or the ciphertext was moved or damaged.",
): Promise<Uint8Array> {
  checkVersion(sealed);
  const aes = await aesKey(key, "decrypt");
  const how = { name: "AES-GCM", iv: unb64(sealed.iv), additionalData: utf8(context) };
  try {
    return new Uint8Array(await subtle.decrypt(how, aes, unb64(sealed.ct)));
  } catch {
    throw new ArtifactError(failure, "cannot_open");
  }
}

// ---- for a public key: envelope v1, a one-time key pair whose public half goes along ----

const importPublicKey = (raw: Uint8Array) => subtle.importKey("raw", raw, P256, false, []);

/** The key that both ends of an envelope come to, each from their own private key and the other's public one. */
async function envelopeKey(
  mine: webcrypto.CryptoKey,
  other: webcrypto.CryptoKey,
  publicKeys: Uint8Array[],
  context: string,
): Promise<Uint8Array> {
  const shared = await subtle.deriveBits({ name: "ECDH", public: other }, mine, 256);
  return deriveKey(shared, context, Buffer.concat(publicKeys));
}

export async function wrapTo(publicKey: string, context: string, plaintext: Uint8Array): Promise<VaultEnvelope> {
  const rpk = unb64(publicKey);
  const recipient = await importPublicKey(rpk);
  const { privateKey, raw: epk } = await newPair();
  const { iv, ct } = await seal(await envelopeKey(privateKey, recipient, [epk, rpk], context), context, plaintext);
  return { v: 1, epk: b64(epk), iv, ct };
}

/** Opens what wrapTo made for `publicKey`, with its private key. */
export async function unwrapWith(
  privateKey: webcrypto.CryptoKey,
  publicKey: string,
  context: string,
  envelope: VaultEnvelope,
): Promise<Uint8Array> {
  checkVersion(envelope);
  const epk = unb64(envelope.epk);
  const key = await envelopeKey(privateKey, await importPublicKey(epk), [epk, unb64(publicKey)], context);
  return open(key, context, envelope, "The wrapped key could not be opened with this device's key.");
}
