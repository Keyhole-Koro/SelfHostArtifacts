import { createHash } from "node:crypto";

/** Text as bytes, bytes as text, and what bytes are known by. */

export const utf8 = (text: string) => new TextEncoder().encode(text);

/** For text made here. It drops a byte order mark and puts U+FFFD where the bytes are not UTF-8, so a value goes through textOf. */
export const fromUtf8 = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** Exactly the text that the bytes are, a byte order mark included; undefined when they are not UTF-8. */
export function textOf(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

export const sha256Hex = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
