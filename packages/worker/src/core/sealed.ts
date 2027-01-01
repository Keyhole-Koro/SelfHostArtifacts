import { base64url, utf8 } from "./encoding.ts";
import { bytesOf } from "./signed.ts";

// A few words in a box that only this site opens again, and only for what the box was made for: AES-256-GCM, with a key
// that HKDF makes of one of the site's secrets and that purpose. So an address can stand for something that the site does
// not keep, and tells nothing to whoever has only the address.

const IV_BYTES = 12;
const TAG_BYTES = 16;

async function keyFor(secret: string, purpose: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const from = await crypto.subtle.importKey("raw", utf8(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: purpose },
    from,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** The box with `text` in it, as it stands in an address. No two boxes are alike, also of the same text. */
export async function seal(text: string, secret: string, purpose: string): Promise<string> {
  const about = utf8(purpose);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: about },
    await keyFor(secret, about),
    utf8(text),
  );
  const box = new Uint8Array(IV_BYTES + sealed.byteLength);
  box.set(iv);
  box.set(new Uint8Array(sealed), IV_BYTES);
  return base64url(box);
}

/** What is in a box. Undefined when it is none, was made with another secret or for another purpose, or was changed. */
export async function unseal(box: string, secret: string, purpose: string): Promise<string | undefined> {
  const bytes = bytesOf(box);
  if (!bytes || bytes.length <= IV_BYTES + TAG_BYTES) return undefined;
  const about = utf8(purpose);
  try {
    const text = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.subarray(0, IV_BYTES), additionalData: about },
      await keyFor(secret, about),
      bytes.subarray(IV_BYTES),
    );
    return new TextDecoder().decode(text);
  } catch {
    return undefined;
  }
}
