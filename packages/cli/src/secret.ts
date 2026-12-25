import { readFileSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import {
  MAX_SECRET_ITEMS,
  MAX_SECRET_NAME,
  MAX_SECRET_PLAINTEXT_BYTES,
  MAX_SECRET_VALUE,
  SECRET_INFO,
  SECRET_SHARE_INFO,
  type SecretEnvelope,
  type SecretItem,
  type SecretPlaintext,
  type SecretShareEnvelope,
} from "@artifact/shared";
import { textOf, utf8 } from "./bytes.ts";
import { deriveKey, randomKey, seal, wrapTo } from "./crypto.ts";
import { ArtifactError } from "./error.ts";

export { fingerprint } from "./crypto.ts";

/**
 * The sender's side of a secret handoff. Values are read from a local file and encrypted here, so
 * they never pass through the agent's conversation or the site in plain text. Error messages may
 * name keys but never include a value.
 */

function encodePlaintext(plaintext: SecretPlaintext): Uint8Array {
  const data = utf8(JSON.stringify(plaintext));
  if (data.length > MAX_SECRET_PLAINTEXT_BYTES) {
    throw new ArtifactError(
      `The secret is ${data.length} bytes; at most ${MAX_SECRET_PLAINTEXT_BYTES} can be sent.`,
      "too_large",
    );
  }
  return data;
}

/** Request mode (see @artifact/shared secret.ts): only the browser that opened the link can read it, and only as this request. */
export async function encryptForRecipient(
  id: string,
  recipientPublicKey: string,
  plaintext: SecretPlaintext,
): Promise<SecretEnvelope> {
  return wrapTo(recipientPublicKey, `${SECRET_INFO}\0${id}`, encodePlaintext(plaintext));
}

/** Share mode: the link secret goes after the # of the recipient's link and never to the site. */
export async function encryptForLink(
  plaintext: SecretPlaintext,
): Promise<{ linkSecret: string; envelope: SecretShareEnvelope }> {
  const data = encodePlaintext(plaintext);
  const secret = randomKey();
  const envelope = await seal(await deriveKey(secret, SECRET_SHARE_INFO), SECRET_SHARE_INFO, data);
  return { linkSecret: Buffer.from(secret).toString("base64url"), envelope };
}

/**
 * What a line gives after its "=": the text in quotes, or all of it, without a comment after it.
 * Undefined when quotes do not end there.
 */
function unquote(rest: string): string | undefined {
  const v = rest.trim();
  // Quotes around others of their kind, such as "{"a":1}", go from the first to the last.
  const inner = /^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(v) ?? /^"((?:(?!"\s+#).)*)"$/.exec(v);
  if (inner) return inner[1]!.replace(/\\([n"\\])/g, (_, c: string) => (c === "n" ? "\n" : c));
  const plain = /^'([^']*)'\s*(?:#.*)?$/.exec(v) ?? /^'((?:(?!'\s+#).)*)'$/.exec(v);
  if (plain) return plain[1]!;
  return /^["']/.test(v) ? undefined : rest.replace(/\s+#.*$/, "").trim();
}

/** KEY=VALUE lines; blank lines, comments and `export ` are ignored. With `only`, a value of another key does not have to be readable. */
export function parseEnv(text: string, only?: string[]): SecretItem[] {
  const items: SecretItem[] = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=(.*)$/.exec(trimmed);
    if (!m) throw new ArtifactError(`Line ${i + 1} is not KEY=VALUE.`, "bad_secret_file");
    const value = unquote(m[2]!);
    if (value === undefined) {
      if (only && !only.includes(m[1]!)) continue;
      throw new ArtifactError(
        `Line ${i + 1}: the quotes around the value of ${m[1]} do not end on that line, or something other than a comment follows them.`,
        "bad_secret_file",
      );
    }
    items.push({ name: m[1]!, value });
  }
  return items;
}

/** { "NAME": "value" } or { "items": [{ "name": …, "value": … }] }. */
export function parseJson(text: string): SecretItem[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ArtifactError("The file is not valid JSON.", "bad_secret_file");
  }
  if (data && typeof data === "object" && Array.isArray((data as { items?: unknown }).items)) {
    return (data as { items: unknown[] }).items.map((item, i) => {
      const { name, value } = (item ?? {}) as { name?: unknown; value?: unknown };
      if (typeof name !== "string" || typeof value !== "string")
        throw new ArtifactError(`items[${i}] needs a string name and value.`, "bad_secret_file");
      return { name, value };
    });
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new ArtifactError(
      'Use { "NAME": "value", … } or { "items": [{ "name": …, "value": … }] }.',
      "bad_secret_file",
    );
  }
  const written = numbersAsWritten(text) as Record<string, unknown>;
  return Object.entries(data as Record<string, unknown>).map(([name, value]) => {
    if (typeof value !== "string" && typeof value !== "number")
      throw new ArtifactError(`${name} is not a string.`, "bad_secret_file");
    return { name, value: String(written[name]) };
  });
}

/** What JSON says, with its numbers as text: as numbers, long ones would lose digits. Node 20 does not say how one was written. */
const numbersAsWritten = (json: string): unknown =>
  JSON.parse(json, (_key, value: unknown, context?: { source?: string }) =>
    typeof value === "number" ? (context?.source ?? value) : value,
  );

/**
 * Which items to send, and the name to show for each: an array keeps the names, an object
 * renames ({ "SMTP_PASSWORD": "notify@example.com" }). Undefined sends everything.
 */
export type KeySelection = string[] | Record<string, string>;

const selectedNames = (keys: KeySelection | undefined): string[] | undefined => {
  const names = Array.isArray(keys) ? keys : Object.keys(keys ?? {});
  return names.length ? names : undefined;
};

export function selectItems(items: SecretItem[], keys?: KeySelection): SecretItem[] {
  if (!keys || !selectedNames(keys)) return items;
  const pairs: [string, string][] = Array.isArray(keys) ? keys.map((k) => [k, k]) : Object.entries(keys);
  const byName = new Map(items.map((i) => [i.name, i.value]));
  const missing = pairs.map(([k]) => k).filter((k) => !byName.has(k));
  if (missing.length) {
    throw new ArtifactError(
      `The file has no ${missing.join(", ")}. It has: ${[...byName.keys()].join(", ") || "(nothing)"}.`,
      "missing_key",
    );
  }
  return pairs.map(([k, label]) => ({ name: label, value: byName.get(k)! }));
}

export function validateItems(items: SecretItem[]): void {
  if (items.length === 0) throw new ArtifactError("There is nothing to send.", "empty");
  if (items.length > MAX_SECRET_ITEMS)
    throw new ArtifactError(`At most ${MAX_SECRET_ITEMS} items can be sent at once.`, "too_many");
  for (const item of items) {
    if (!item.name.trim() || item.name.length > MAX_SECRET_NAME)
      throw new ArtifactError(`Each name must be 1 to ${MAX_SECRET_NAME} characters.`, "bad_name");
    if (item.value === "") throw new ArtifactError(`${item.name} is empty.`, "empty_value");
    if (item.value.length > MAX_SECRET_VALUE)
      throw new ArtifactError(`${item.name} is longer than ${MAX_SECRET_VALUE} characters.`, "too_large");
  }
}

/** Reads the items to send from a .env file, a JSON file, or any other text file (one item named after the file). */
export function readSecretItems(filePath: string, keys?: KeySelection): SecretItem[] {
  const path = resolve(filePath);
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch {
    throw new ArtifactError(`${path} cannot be read.`, "file_not_found");
  }
  const text = textOf(bytes);
  if (text === undefined)
    throw new ArtifactError(
      `${path} is not UTF-8 text, and only text can be sent. Save it as UTF-8, or send it in base64.`,
      "not_text",
    );
  const name = basename(path);
  const ext = extname(name).toLowerCase();
  const items =
    ext === ".json"
      ? parseJson(text.replace(/^\uFEFF/, "")) // a byte order mark is the editor's
      : ext === ".env" || name === ".env" || name.startsWith(".env.")
        ? parseEnv(text, selectedNames(keys))
        : [{ name, value: text.replace(/\r?\n$/, "") }];
  const selected = selectItems(items, keys);
  validateItems(selected);
  return selected;
}
