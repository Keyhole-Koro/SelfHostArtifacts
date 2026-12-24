import { createHash } from "node:crypto";

/**
 * R2 for the tests, in memory. It has what the Worker uses, refuses bytes that do not have the sha256 they were sent
 * with, and fails with R2's words. What it promises is in contract.ts, which the real R2 has to keep too.
 */
export class R2 {
  readonly #stored = new Map<string, { bytes: Uint8Array<ArrayBuffer>; uploaded: Date }>();

  async put(key: string, value: BodyInit | null, options: { sha256?: string } = {}) {
    const bytes = new Uint8Array(await new Response(value).arrayBuffer());
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (options.sha256 !== undefined && options.sha256 !== actual) {
      throw new Error(
        `put: The SHA-256 checksum you specified did not match what we received.\nYou provided a SHA-256 checksum with value: ${options.sha256}\nActual SHA-256 was: ${actual} (10037)`,
      );
    }
    this.#stored.set(key, { bytes, uploaded: new Date() });
    return this.head(key);
  }

  async head(key: string) {
    const object = this.#stored.get(key);
    return object ? { key, size: object.bytes.length, uploaded: object.uploaded } : null;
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
    const { prefix = "", cursor = "", limit = 1000 } = options;
    const keys = [...this.#stored.keys()].filter((key) => key.startsWith(prefix) && key > cursor).sort();
    const objects = await Promise.all(keys.slice(0, limit).map((key) => this.head(key)));
    return keys.length > limit ? { objects, truncated: true, cursor: keys[limit - 1] } : { objects, truncated: false };
  }

  async delete(keys: string | string[]) {
    for (const key of [keys].flat()) this.#stored.delete(key);
  }
}
