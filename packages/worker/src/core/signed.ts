import { base64url, fromBase64url, utf8 } from "./encoding.ts";

const hmacKey = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", utf8(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** What only somebody with the secret can make for this message (HMAC with SHA-256). */
export async function signatureOf(message: string, secret: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), utf8(message))));
}

/** Whether the signature was made for this message with this secret. Compares in constant time. */
export async function isSignatureOf(
  signature: Uint8Array<ArrayBuffer>,
  message: Uint8Array<ArrayBuffer> | ArrayBuffer,
  secret: string,
): Promise<boolean> {
  return crypto.subtle.verify("HMAC", await hmacKey(secret), signature, message);
}

/** The bytes that a text of base64url stands for, or undefined where it is none. */
export function bytesOf(text: string): Uint8Array<ArrayBuffer> | undefined {
  try {
    return fromBase64url(text);
  } catch {
    return undefined;
  }
}

// Small signed payloads, base64url(json) "." base64url(signature): the content token in /c/:token/, and the cookie with
// the challenge for a passkey.

export async function sign(payload: object, secret: string): Promise<string> {
  const body = base64url(utf8(JSON.stringify(payload)));
  return `${body}.${await signatureOf(body, secret)}`;
}

/** The payload when the signature is valid and `exp` (unix seconds) has not passed. */
export async function verify<T extends { exp: number }>(
  token: string,
  secret: string,
  now = Date.now(),
): Promise<T | undefined> {
  const dot = token.indexOf(".");
  if (dot <= 0) return undefined;
  const body = token.slice(0, dot);
  const signature = bytesOf(token.slice(dot + 1));
  if (!signature || !(await isSignatureOf(signature, utf8(body), secret))) return undefined;
  let payload: T;
  try {
    payload = JSON.parse(new TextDecoder().decode(fromBase64url(body))) as T;
  } catch {
    return undefined;
  }
  if (typeof payload.exp !== "number" || payload.exp * 1000 <= now) return undefined;
  return payload;
}
