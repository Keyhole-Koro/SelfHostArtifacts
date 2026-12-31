import { CONTENT_HASH_HEADER, canonicalRequest, formatSignatureHeader, type Manifest } from "@codesk/shared";
import { tagOf } from "../../src/accounts/session.ts";
import { base64url, fromBase64url, randomId, randomToken, sha256Hex, utf8 } from "../../src/core/encoding.ts";
import { sign } from "../../src/core/signed.ts";
import { env, ORIGIN, SELF } from "./runtime.ts";

export { ORIGIN };
export const ROOT = "root" as const;

export interface TestDevice {
  id: string;
  privateKey: CryptoKey;
}

export async function createDevice(name = "test-laptop"): Promise<TestDevice> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const id = randomId();
  await env.DB.prepare("insert into devices (id, name, public_key, created_at) values (?, ?, ?, ?)")
    .bind(id, name, base64url(raw), new Date().toISOString())
    .run();
  return { id, privateKey: pair.privateKey };
}

export interface SignOptions {
  body?: Uint8Array<ArrayBuffer> | string;
  /** Hash to declare; defaults to the body's hash. */
  contentHash?: string;
  ts?: number;
  nonce?: string;
  headers?: Record<string, string>;
}

export async function signedRequest(
  device: TestDevice,
  method: string,
  path: string,
  opts: SignOptions = {},
): Promise<Request> {
  const body = typeof opts.body === "string" ? utf8(opts.body) : opts.body;
  const contentHash = opts.contentHash ?? (await sha256Hex(body ?? new Uint8Array()));
  const ts = opts.ts ?? Math.floor(Date.now() / 1000);
  const nonce = opts.nonce ?? randomToken();
  const message = canonicalRequest(method, path, ts, nonce, contentHash);
  const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", device.privateKey, utf8(message)));
  const headers = new Headers(opts.headers);
  headers.set("authorization", formatSignatureHeader({ key: device.id, ts, nonce, sig: base64url(sig) }));
  headers.set(CONTENT_HASH_HEADER, contentHash);
  if (body && !headers.has("content-type")) headers.set("content-type", "application/json");
  return new Request(`${ORIGIN}${path}`, { method, headers, body });
}

export async function signedFetch(
  device: TestDevice,
  method: string,
  path: string,
  opts: SignOptions = {},
): Promise<Response> {
  return SELF.fetch(await signedRequest(device, method, path, opts));
}

export async function signedJson(device: TestDevice, method: string, path: string, json: unknown): Promise<Response> {
  return signedFetch(device, method, path, { body: JSON.stringify(json) });
}

export async function uploadBlob(device: TestDevice, content: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const bytes = typeof content === "string" ? utf8(content) : content;
  const hash = await sha256Hex(bytes);
  const res = await signedFetch(device, "PUT", `/api/v1/blobs/${hash}`, {
    body: bytes,
    headers: { "content-type": "application/octet-stream", "content-length": String(bytes.length) },
  });
  if (res.status !== 201 && res.status !== 204) throw new Error(`upload failed: ${res.status} ${await res.text()}`);
  return hash;
}

/** Uploads the files and publishes them; returns the API response body. */
export async function publish(
  device: TestDevice,
  files: Record<string, string | Uint8Array<ArrayBuffer>>,
  extra: Partial<Manifest> & { id?: string; closed?: boolean } = {},
): Promise<{ status: number; body: any }> {
  const refs: Record<string, string> = {};
  for (const [path, content] of Object.entries(files)) refs[path] = `sha256:${await uploadBlob(device, content)}`;
  const { id, closed, ...rest } = extra;
  const manifest = { title: "Test page", entry: "index.html", files: refs, ...rest };
  const res = await signedJson(
    device,
    id ? "PUT" : "POST",
    id ? `/api/v1/artifacts/${id}` : `/api/v1/artifacts${closed ? "/closed" : ""}`,
    manifest,
  );
  return { status: res.status, body: await res.json() };
}

/** Creates a user. */
export async function createTestUser(
  role: "root" | "viewer" = "viewer",
  name = role === "root" ? "Owner" : "Viewer",
): Promise<string> {
  const id = randomId();
  await env.DB.prepare("insert into users (id, name, role, created_at) values (?, ?, ?, ?)")
    .bind(id, name, role, new Date().toISOString())
    .run();
  return id;
}

/** A signed-in browser session, for a new user with `role` or for an existing user id. */
export async function sessionCookie(
  who: "root" | "viewer" | { userId: string } = "root",
): Promise<{ cookie: string; csrf: string; tag: string; userId: string }> {
  const userId = typeof who === "string" ? await createTestUser(who) : who.userId;
  const id = randomToken();
  const csrf = randomToken();
  await env.DB.prepare("insert into sessions (id, user_id, csrf, expires_at, session_kind) values (?, ?, ?, ?, 'full')")
    .bind(id, userId, csrf, new Date(Date.now() + 864e5).toISOString())
    .run();
  return { cookie: `__Host-artifact_session=${id}`, csrf, tag: await tagOf(csrf), userId };
}

export function browserGet(path: string, cookie?: string, more: Record<string, string> = {}): Promise<Response> {
  return SELF.fetch(`${ORIGIN}${path}`, { headers: { ...(cookie ? { cookie } : {}), ...more }, redirect: "manual" });
}

/** Follows a link that signs somebody in, from a terminal or a QR code: from no other site, as the browser says. */
export const followLink = (url: string, cookie?: string): Promise<Response> =>
  browserGet(new URL(url, ORIGIN).pathname, cookie, { "sec-fetch-site": "none" });

export function browserPost(
  path: string,
  cookie: string,
  form: Record<string, string>,
  origin: string | null = ORIGIN,
  more: Record<string, string> = {},
): Promise<Response> {
  const headers: Record<string, string> = { cookie, "content-type": "application/x-www-form-urlencoded", ...more };
  if (origin !== null) headers["origin"] = origin;
  return SELF.fetch(`${ORIGIN}${path}`, {
    method: "POST",
    headers,
    body: new URLSearchParams(form).toString(),
    redirect: "manual",
  });
}

/** A /c/... URL of the page, without a lease (what the source editor is handed). */
export async function contentSrc(id: string, cookie: string, version?: number): Promise<string> {
  const res = await browserGet(`/a/${id}/token${version ? `?v=${version}` : ""}`, cookie);
  const body = (await res.json()) as { src: string };
  return body.src;
}

/** The /c/... URL of the frame in the screen of a page or in a public page. */
export async function frameSrcOf(res: Response): Promise<string> {
  const src = /<iframe [^>]*src="(\/c\/[^"]+)"/.exec(await res.text())?.[1];
  if (!src) throw new Error("The page has no frame.");
  return src.replaceAll("&amp;", "&");
}

/** The path of a page's public link, as the owner copies it beside the page. */
export async function publicLinkOf(id: string, owner: { cookie: string }): Promise<string> {
  const page = await (await browserGet(`/a/${id}?share=1`, owner.cookie)).text();
  const link = /data-copy="(http[^"]+\/s\/[^"]+)"/.exec(page)?.[1];
  if (!link) throw new Error("The page has no public link.");
  return new URL(link).pathname;
}

/** The bytes of a page itself: after them it gets our script. */
export function withoutNav(body: string): string {
  const [bytes, ...after] = body.split(/\n<script src="\/c\/[^"]+\/!artifact\/nav\.js"><\/script>\n$/);
  if (after.length !== 1) throw new Error(`Our script does not stand after it: ${body.slice(-200)}`);
  return bytes!;
}

/** The token of a /c/<token>/... URL. */
export function tokenOf(src: string): string {
  return src.split("/")[2]!;
}

export function claimsOf(src: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(fromBase64url(tokenOf(src).split(".")[0]!)));
}

/** The same URL with its token run out, as a frame holds it ten minutes after its page opened. */
export async function ranOut(src: string): Promise<string> {
  const token = await sign({ ...claimsOf(src), exp: Math.floor(Date.now() / 1000) - 1 }, env.CONTENT_TOKEN_SECRET);
  return src.replace(tokenOf(src), token);
}
