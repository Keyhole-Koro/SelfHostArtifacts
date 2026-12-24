import { createHash } from "node:crypto";

/**
 * R2 for the tests, in memory. It has what the Worker uses, and refuses with R2's words what R2 refuses. What it
 * promises is in contract.ts, which the real R2 has to keep too.
 */

/**
 * How many keys `list` gives and `delete` takes at once: "up to 1000", both of them, as of 2026-12-25 in
 * https://developers.cloudflare.com/r2/api/workers/workers-api-reference/
 */
const MAX_KEYS = 1000;

export class R2 {
  readonly #stored = new Map<string, { bytes: Uint8Array<ArrayBuffer>; etag: string; uploaded: Date }>();

  async put(key: string, value: BodyInit | null, options: { sha256?: string } = {}) {
    const bytes = new Uint8Array(await new Response(value).arrayBuffer());
    const hash = (kind: string) => createHash(kind).update(bytes).digest("hex");
    if (options.sha256 !== undefined && options.sha256 !== hash("sha256")) {
      throw new Error(
        `put: The SHA-256 checksum you specified did not match what we received.\nYou provided a SHA-256 checksum with value: ${options.sha256}\nActual SHA-256 was: ${hash("sha256")} (10037)`,
      );
    }
    this.#stored.set(key, { bytes, etag: hash("md5"), uploaded: new Date() });
    return this.head(key);
  }

  async head(key: string) {
    const object = this.#stored.get(key);
    if (!object) return null;
    const { bytes, etag, uploaded } = object;
    return { key, size: bytes.length, etag, httpEtag: `"${etag}"`, uploaded };
  }

  async get(key: string, options: { range?: { offset?: number; length?: number } } = {}) {
    const head = await this.head(key);
    if (!head) return null;
    const { offset = 0, length = head.size } = options.range ?? {};
    if (options.range && offset >= head.size) throw new Error("get: The requested range is not satisfiable (10039)");
    const part = new Response(this.#stored.get(key)!.bytes.slice(offset, offset + length));
    return { ...head, body: part.body, text: () => part.text(), arrayBuffer: () => part.arrayBuffer() };
  }

  /** In the order of the keys, at most `limit` at a time. */
  async list(options: { prefix?: string; cursor?: string; limit?: number } = {}) {
    const { prefix = "", cursor = "", limit = MAX_KEYS } = options;
    if (limit > MAX_KEYS) throw new Error("list: MaxKeys params must be positive integer <= 1000. (10022)");
    const keys = [...this.#stored.keys()].filter((key) => key.startsWith(prefix) && key > cursor).sort();
    const objects = await Promise.all(keys.slice(0, limit).map((key) => this.head(key)));
    return keys.length > limit ? { objects, truncated: true, cursor: keys[limit - 1] } : { objects, truncated: false };
  }

  async delete(keys: string | string[]) {
    const all = [keys].flat();
    if (all.length > MAX_KEYS) throw new Error(`delete: at most ${MAX_KEYS} keys at once`);
    for (const key of all) this.#stored.delete(key);
  }
}
