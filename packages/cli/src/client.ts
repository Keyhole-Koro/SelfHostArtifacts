import { createPrivateKey, type KeyObject, randomBytes, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import {
  type ApiError,
  type BlobCheckResponse,
  CONTENT_HASH_HEADER,
  canonicalRequest,
  formatSignatureHeader,
  pageIdAt,
} from "@rolltop/shared";
import { sha256Hex, utf8 } from "./bytes.ts";
import { CommandError } from "./error.ts";
import { follow, PATIENCE_SECONDS, STILL_PAIRED, siteOf } from "./moved.ts";
import { loadConfig, type ProfileConfig, paths } from "./profile.ts";

export interface Session {
  config: Required<Pick<ProfileConfig, "host" | "device_id">> & ProfileConfig;
  origin: string;
  /** Every origin that is or was the site's own, that one first. */
  origins: string[];
  key: KeyObject;
}

export function session(): Session {
  const config = loadConfig();
  if (!config?.device_id || !existsSync(paths.key())) {
    throw new CommandError(
      "Not logged in. Ask the user to run `rolltop login` (or `rolltop setup`) in a terminal.",
      "not_logged_in",
    );
  }
  const pem = readFileSync(paths.key());
  let key: KeyObject;
  try {
    key = createPrivateKey(pem);
  } catch {
    throw new CommandError(
      `${paths.key()} is damaged: it is no private key. Put it back from a backup, or run \`rolltop login\`, which pairs this computer again, as a new device.`,
      "damaged_key",
    );
  }
  return { ...siteOf(config as Session["config"]), key };
}

interface RequestOptions {
  json?: unknown;
  body?: Uint8Array;
  /** Declared body hash; for blob uploads it is the blob's own hash. */
  contentHash?: string;
  limit?: Limit | undefined;
}

/** How long a command waits for the site, in all that it asks of it. */
export interface Limit {
  signal: AbortSignal;
  seconds: number;
}

/** From now on. For a command that a program runs and waits for: without it a site that does not answer holds it up. */
export function within(seconds: number): Limit {
  const stop = new AbortController();
  setTimeout(() => stop.abort(), seconds * 1000).unref();
  return { signal: stop.signal, seconds };
}

const tooLate = (s: Session, { seconds }: Limit) =>
  new CommandError(`${s.origin} did not answer within ${seconds} seconds.`, "network");

/**
 * What the site answers. If it says that it has moved, the session goes on at its present host (moved.ts), but not that of a
 * command that has a limit: whoever waits for that one should not wait for two answers.
 */
export async function signedFetch(
  s: Session,
  method: string,
  pathWithQuery: string,
  opts: RequestOptions = {},
): Promise<Response> {
  const answer = await sendSigned(s, method, pathWithQuery, opts);
  if (!opts.limit) await follow(s, answer, asksForItself);
  return answer;
}

/** Whether a host takes this computer's key. */
export const asksForItself = (s: Session): Promise<Response> =>
  sendSigned(s, "GET", STILL_PAIRED, { limit: within(PATIENCE_SECONDS) });

async function sendSigned(s: Session, method: string, pathWithQuery: string, opts: RequestOptions): Promise<Response> {
  // fetch writes an address in its own way (' becomes %27, a/../b becomes b): what is signed is what it will send.
  const { origin, pathname, search } = new URL(`${s.origin}${pathWithQuery}`);
  const sent = `${pathname}${search}`;
  const body = opts.json !== undefined ? utf8(JSON.stringify(opts.json)) : opts.body;
  const contentHash = opts.contentHash ?? sha256Hex(body ?? new Uint8Array());
  const ts = Math.floor(Date.now() / 1000);
  const nonce = randomBytes(18).toString("base64url");
  const sig = sign(null, Buffer.from(canonicalRequest(method, sent, ts, nonce, contentHash)), s.key).toString(
    "base64url",
  );
  const headers: Record<string, string> = {
    authorization: formatSignatureHeader({ key: s.config.device_id, ts, nonce, sig }),
    [CONTENT_HASH_HEADER]: contentHash,
  };
  if (opts.json !== undefined) headers["content-type"] = "application/json";
  else if (body) headers["content-type"] = "application/octet-stream";
  const { limit } = opts;
  try {
    return await fetch(`${origin}${sent}`, { method, headers, body, ...(limit && { signal: limit.signal }) });
  } catch (e) {
    if (limit?.signal.aborted) throw tooLate(s, limit);
    throw new CommandError(`Could not reach ${s.origin}: ${(e as Error).message}`, "network");
  }
}

/** The answer when it is a good one. Otherwise what the site says is wrong is thrown. */
export async function expectOk(res: Response): Promise<Response> {
  if (res.ok) return res;
  let body: Partial<ApiError> & Record<string, unknown> = {};
  try {
    body = (await res.json()) as typeof body;
  } catch {
    // not JSON
  }
  const message = body.error?.message ?? `The server answered ${res.status} ${res.statusText}.`;
  throw new CommandError(message, body.error?.code ?? `http_${res.status}`, body);
}

export async function signedJson<T>(
  s: Session,
  method: string,
  path: string,
  json?: unknown,
  limit?: Limit,
): Promise<T> {
  try {
    const res = await expectOk(await signedFetch(s, method, path, { ...(json !== undefined && { json }), limit }));
    return (await res.json()) as T;
  } catch (e) {
    // The time may run out while the answer is on its way.
    if (limit?.signal.aborted && !(e instanceof CommandError)) throw tooLate(s, limit);
    throw e;
  }
}

/** Sends those of some files that the site does not have yet. Returns how many that were. */
export async function uploadMissing(s: Session, files: { sha256: string; bytes: Uint8Array }[]): Promise<number> {
  const unique = new Map(files.map((f) => [f.sha256, f]));
  const { missing } = await signedJson<BlobCheckResponse>(s, "POST", "/api/v1/blobs/check", {
    hashes: [...unique.keys()],
  });
  for (const hash of missing) {
    const file = unique.get(hash)!;
    await expectOk(await signedFetch(s, "PUT", `/api/v1/blobs/${hash}`, { body: file.bytes, contentHash: hash }));
  }
  return missing.length;
}

/**
 * The address `url`, when it is one of the site. Its host may be where the site is since today: when this computer has not
 * heard of that yet, it asks the site. Any other is refused: `not` says what it is not.
 */
export async function ourAddress(s: Session, url: URL, not: string, written = url.href): Promise<URL> {
  const isKnown = () => s.origins.some((origin) => new URL(origin).host === url.host);
  const refused = (why = "") => new CommandError(`${not} ${s.origin}: ${written}${why}`, "bad_url");
  if (!isKnown()) {
    const answer = await signedFetch(s, "GET", STILL_PAIRED).catch((e: Error) => {
      throw refused(`\nWhether that is another address of the site could not be asked. ${e.message}`);
    });
    await expectOk(answer);
  }
  if (!isKnown()) throw refused();
  return url;
}

/** The id of the page at an address (…/a/<id>), which has to be on this profile's site. */
export async function pageIdFrom(s: Session, url: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    if (/^[0-9a-z]{16}$/.test(url)) return url;
    throw new CommandError(`Not the address of a page: ${url}`, "bad_url");
  }
  const not = "Not the address of a page of";
  const id = pageIdAt(parsed.pathname);
  if (!id) throw new CommandError(`${not} ${s.origin}: ${url}`, "bad_url");
  await ourAddress(s, parsed, not, url);
  return id;
}
