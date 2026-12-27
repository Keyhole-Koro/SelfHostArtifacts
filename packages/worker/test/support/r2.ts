import { createHash } from "node:crypto";
import { Allowance, unlimited } from "./allowance.ts";

/**
 * R2 for the tests, in memory. It has what the Worker uses, and refuses with R2's words what R2 refuses. What it
 * promises is in contract.ts, which the real R2 has to keep too.
 */

/**
 * How many keys `list` gives and `delete` takes at once: "up to 1000", both of them, as of 2026-12-25 in
 * https://developers.cloudflare.com/r2/api/workers/workers-api-reference/
 */
const MAX_KEYS = 1000;

type Stored = Map<string, { bytes: Uint8Array<ArrayBuffer>; etag: string; uploaded: Date }>;

export class R2 {
  readonly #stored: Stored;
  readonly #allowance: Allowance;

  constructor(stored: Stored = new Map(), allowance = unlimited) {
    this.#stored = stored;
    this.#allowance = allowance;
  }

  /** The same bucket for one request, which may not ask it without end. */
  forOneRequest(allowance = new Allowance()): R2 {
    return new R2(this.#stored, allowance);
  }

  async put(key: string, value: BodyInit | null, options: { sha256?: string } = {}) {
    this.#allowance.spend();
    const bytes = new Uint8Array(await new Response(value).arrayBuffer());
    const hash = (kind: string) => createHash(kind).update(bytes).digest("hex");
    if (options.sha256 !== undefined && options.sha256 !== hash("sha256")) {
      throw new Error(
        `put: The SHA-256 checksum you specified did not match what we received.\nYou provided a SHA-256 checksum with value: ${options.sha256}\nActual SHA-256 was: ${hash("sha256")} (10037)`,
      );
    }
    this.#stored.set(key, { bytes, etag: hash("md5"), uploaded: new Date() });
    return this.#about(key);
  }

  async head(key: string) {
    this.#allowance.spend();
    return this.#about(key);
  }

  #about(key: string) {
    const object = this.#stored.get(key);
    if (!object) return null;
    const { bytes, etag, uploaded } = object;
    return { key, size: bytes.length, etag, httpEtag: `"${etag}"`, uploaded };
  }

  async get(key: string, options: { range?: { offset?: number; length?: number } } = {}) {
    this.#allowance.spend();
    const head = this.#about(key);
    if (!head) return null;
    const { offset = 0, length = head.size } = options.range ?? {};
    if (options.range && offset >= head.size) throw new Error("get: The requested range is not satisfiable (10039)");
    const part = new Response(this.#stored.get(key)!.bytes.slice(offset, offset + length));
    return { ...head, body: part.body, text: () => part.text(), arrayBuffer: () => part.arrayBuffer() };
  }

  /** In the order of the keys, at most `limit` at a time. */
  async list(options: { prefix?: string; cursor?: string; limit?: number } = {}) {
    const { prefix = "", cursor = "", limit = MAX_KEYS } = options;
    this.#allowance.spend();
    if (limit > MAX_KEYS) throw new Error("list: MaxKeys params must be positive integer <= 1000. (10022)");
    const keys = [...this.#stored.keys()].filter((key) => key.startsWith(prefix) && key > cursor).sort();
    const objects = keys.slice(0, limit).map((key) => this.#about(key));
    return keys.length > limit ? { objects, truncated: true, cursor: keys[limit - 1] } : { objects, truncated: false };
  }

  async delete(keys: string | string[]) {
    this.#allowance.spend();
    const all = [keys].flat();
    if (all.length > MAX_KEYS) throw new Error(`delete: at most ${MAX_KEYS} keys at once`);
    for (const key of all) this.#stored.delete(key);
  }
}
