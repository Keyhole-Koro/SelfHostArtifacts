import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MAX_VAULT_VALUE_BYTES, VAULT_GENERATE_BYTES } from "@artifact/shared";
import { textOf, utf8 } from "../bytes.ts";
import { ArtifactError } from "../error.ts";

/** A value is bytes of any kind. Most often they are text, and some of its takers know nothing else. */

/** Where a value comes from. `generate`: how many random bytes, 0 for as many as usual. */
export type ValueSource = { file: string } | { generate: number } | { value: string } | { bytes: Uint8Array };

export function readValue(source: ValueSource): Uint8Array {
  const bytes = bytesOf(source);
  if (bytes.length === 0) throw new ArtifactError("The value is empty.", "empty");
  if (bytes.length > MAX_VAULT_VALUE_BYTES)
    throw new ArtifactError(
      `The value is ${bytes.length} bytes; a vault value is at most ${MAX_VAULT_VALUE_BYTES}.`,
      "too_large",
    );
  return bytes;
}

function bytesOf(source: ValueSource): Uint8Array {
  if ("bytes" in source) return source.bytes;
  if ("value" in source) return utf8(source.value);
  if ("generate" in source) {
    const n = source.generate || VAULT_GENERATE_BYTES;
    if (!Number.isInteger(n) || n < 16 || n > 128)
      throw new ArtifactError("Generate between 16 and 128 random bytes.", "bad_args");
    return utf8(randomBytes(n).toString("base64url"));
  }
  const path = resolve(source.file);
  try {
    return withoutNewline(readFileSync(path));
  } catch {
    throw new ArtifactError(`${path} cannot be read.`, "file_not_found");
  }
}

/**
 * The value without a newline at its end, which is almost always the editor's or echo's, not the secret's.
 * In bytes that are no text it belongs to them.
 */
export function withoutNewline(bytes: Uint8Array): Uint8Array {
  if (bytes.at(-1) !== 10 || textOf(bytes) === undefined) return bytes;
  return bytes.subarray(0, bytes.at(-2) === 13 ? -2 : -1);
}

/** A value for something that takes only text, where other bytes would arrive changed. */
export function valueAsText(value: Uint8Array, taker: string): string {
  const text = textOf(value);
  if (text === undefined)
    throw new ArtifactError(
      `This value is not UTF-8 text, and ${taker} takes only text. \`artifact vault use <collection> <name> --out <file>\` writes it as it is.`,
      "not_text",
    );
  return text;
}
