/**
 * Web Push: a browser is told something while no page of ours is open in it. The message goes by way of the push service of
 * whoever makes the browser. It is encrypted for that browser alone (RFC 8291, aes128gcm), so the service learns when
 * something was sent, and not what. The site shows who it is with a key of its own (VAPID, RFC 8292).
 */
import { base64url, fromBase64url, utf8 } from "../core/encoding.ts";

/** Where a browser takes messages, as it says itself. */
export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** What it is told. The service worker shows it (sw.browser.ts). */
export interface Notice {
  title: string;
  body: string;
  /** The address that a tap opens. */
  url: string;
  /** The next one with the same tag takes its place. */
  tag: string;
}

/** The push services of Chrome, Safari, Firefox and Edge: a subscription can name no other place to which we would send. */
const SERVICES =
  /^(?:fcm\.googleapis\.com|jmt17\.google\.com|(?:[\w-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)$/;

export function isPushService(endpoint: string): boolean {
  const { protocol, host } = URL.parse(endpoint) ?? {};
  return protocol === "https:" && SERVICES.test(host ?? "");
}

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const SIGNS = { name: "ECDSA", namedCurve: "P-256" } as const;

const rawOf = async (key: CryptoKey): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array((await crypto.subtle.exportKey("raw", key)) as ArrayBuffer);

function joined(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

async function derived(
  from: BufferSource,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", from, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

const newPair = (): Promise<CryptoKeyPair> =>
  crypto.subtle.generateKey(CURVE, true, ["deriveBits"]) as Promise<CryptoKeyPair>;

/** What says how to read it (RFC 8188), and then all of it in one record. */
export async function encrypted(
  text: string,
  { p256dh, auth }: Pick<Subscription, "p256dh" | "auth">,
  salt: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(16)),
  pair?: CryptoKeyPair,
): Promise<Uint8Array<ArrayBuffer>> {
  const { publicKey, privateKey } = pair ?? (await newPair());
  const [theirs, ours] = [fromBase64url(p256dh), await rawOf(publicKey)];
  const their = await crypto.subtle.importKey("raw", theirs, CURVE, false, []);
  // Workers' own types call the field $public.
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: their } as never, privateKey, 256);
  const from = await derived(shared, fromBase64url(auth), joined(utf8("WebPush: info\0"), theirs, ours), 32);
  const key = await derived(from, salt, utf8("Content-Encoding: aes128gcm\0"), 16);
  const iv = await derived(from, salt, utf8("Content-Encoding: nonce\0"), 12);
  const box = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]),
    joined(utf8(text), Uint8Array.of(2)), // the mark of the last record
  );
  const size = Uint8Array.of(0, 0, 16, 0); // of a record: 4096
  return joined(salt, size, Uint8Array.of(ours.length), ours, new Uint8Array(box));
}

/** By which push services know this site. */
export interface SiteKey {
  /** As a browser wants it when it subscribes. */
  publicKey: string;
  /** JSON Web Key. */
  privateKey: string;
}

export async function newSiteKey(): Promise<SiteKey> {
  const pair = (await crypto.subtle.generateKey(SIGNS, true, ["sign", "verify"])) as CryptoKeyPair;
  return {
    publicKey: base64url(await rawOf(pair.publicKey)),
    privateKey: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)),
  };
}

/** Whom a push service may turn to: it wants an address. That of the program does, which says nothing of whose site it is. */
const ABOUT = "https://github.com/Keyhole-Koro/codesk";
const HALF_A_DAY = 12 * 3600;

export async function authorization(
  endpoint: string,
  { publicKey, privateKey }: SiteKey,
  now: number,
): Promise<string> {
  const part = (value: object) => base64url(utf8(JSON.stringify(value)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + HALF_A_DAY, sub: ABOUT };
  const says = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`;
  const key = await crypto.subtle.importKey("jwk", JSON.parse(privateKey) as JsonWebKey, SIGNS, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(says));
  return `vapid t=${says}.${base64url(new Uint8Array(signature))}, k=${publicKey}`;
}

/** So long a push service keeps it for a phone that is off. */
const KEPT = 24 * 3600;
const PATIENCE_MS = 10_000;

/** "gone": the browser takes none any more, and never will. "failed": perhaps another time. */
export type Sent = "sent" | "gone" | "failed";

export async function send(to: Subscription, notice: Notice, key: SiteKey, now = Date.now()): Promise<Sent> {
  try {
    const { status } = await fetch(to.endpoint, {
      method: "POST",
      redirect: "manual",
      headers: {
        authorization: await authorization(to.endpoint, key, now),
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        ttl: String(KEPT),
        urgency: "high",
      },
      body: await encrypted(JSON.stringify(notice), to),
      signal: AbortSignal.timeout(PATIENCE_MS),
    });
    if (status === 404 || status === 410) return "gone";
    if (status >= 200 && status < 300) return "sent";
    console.error("push", new URL(to.endpoint).host, status);
  } catch (error) {
    console.error("push", new URL(to.endpoint).host, String(error));
  }
  return "failed";
}
