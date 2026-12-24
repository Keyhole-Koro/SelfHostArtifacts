import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  MAX_VAULT_VALUE_BYTES,
  VAULT_GENERATE_BYTES,
  type VaultSecretSummary,
  type VaultVersionInfo,
  type VaultVersionResponse,
  vaultContext,
} from "@artifact/shared";
import { textOf, utf8 } from "./bytes.ts";
import { ArtifactError, type Session, session, signedJson } from "./client.ts";
import { open, randomKey, seal, unpackPrivateKey, unwrapWith, wrapTo } from "./crypto.ts";
import { writePrivateFile } from "./profile.ts";
import { openGrant, readCollection } from "./vault/collections.ts";
import { deviceKey } from "./vault/device-key.ts";
import { checkName, collectionPath, secretPath } from "./vault/names.ts";
import { valueAsText } from "./vault/value.ts";
import { checkCommand, pipeValue } from "./vault-command.ts";

export { vaultCollections, vaultCreate, vaultGrant } from "./vault/collections.ts";
export { vaultKey } from "./vault/device-key.ts";
export { vaultDevices } from "./vault/members.ts";
export { vaultInit, vaultRecover } from "./vault/owner.ts";
export { vaultRevoke, vaultRotate } from "./vault/rotation.ts";

export async function vaultSecrets(
  collectionName: string,
): Promise<{ collection: string; secrets: VaultSecretSummary[] }> {
  return signedJson(session(), "GET", `${collectionPath(checkName("collection", collectionName))}/secrets`);
}

export interface VaultSecretDetail extends VaultSecretSummary {
  collection: string;
  versions: VaultVersionInfo[];
}

export async function vaultSecret(collectionName: string, secretName: string): Promise<VaultSecretDetail> {
  return signedJson(
    session(),
    "GET",
    secretPath(checkName("collection", collectionName), checkName("secret", secretName)),
  );
}

// ---- values ----

export type ValueSource = { file: string } | { generate: number } | { value: string } | { bytes: Uint8Array };

/** The value without a newline at its end, which is almost always the editor's or echo's, not the secret's. In bytes that are no text it belongs to them. */
export function withoutNewline(bytes: Uint8Array): Uint8Array {
  if (bytes.at(-1) !== 10 || textOf(bytes) === undefined) return bytes;
  return bytes.subarray(0, bytes.at(-2) === 13 ? -2 : -1);
}

function readValue(source: ValueSource): Uint8Array {
  let bytes: Uint8Array;
  if ("file" in source) {
    const path = resolve(source.file);
    try {
      bytes = withoutNewline(new Uint8Array(readFileSync(path)));
    } catch {
      throw new ArtifactError(`${path} cannot be read.`, "file_not_found");
    }
  } else if ("bytes" in source) {
    bytes = source.bytes;
  } else if ("generate" in source) {
    const n = source.generate || VAULT_GENERATE_BYTES;
    if (!Number.isInteger(n) || n < 16 || n > 128)
      throw new ArtifactError("Generate between 16 and 128 random bytes.", "bad_args");
    bytes = utf8(randomBytes(n).toString("base64url"));
  } else {
    bytes = utf8(source.value);
  }
  if (bytes.length === 0) throw new ArtifactError("The value is empty.", "empty");
  if (bytes.length > MAX_VAULT_VALUE_BYTES)
    throw new ArtifactError(
      `The value is ${bytes.length} bytes; a vault value is at most ${MAX_VAULT_VALUE_BYTES}.`,
      "too_large",
    );
  return bytes;
}

export interface PutResult {
  collection: string;
  name: string;
  version: number;
  bytes: number;
  generated: boolean;
}

/**
 * Encrypts a value under a fresh data key, wraps the data key for the collection's current key,
 * and puts it as the next version. Needs no grant: anyone with a device may drop a value in.
 */
export async function vaultPut(
  collectionName: string,
  secretName: string,
  source: ValueSource,
  ledger: { description?: string; usedBy?: string } = {},
): Promise<PutResult> {
  const s = session();
  const cname = checkName("collection", collectionName);
  const sname = checkName("secret", secretName);
  const bytes = readValue(source);
  let answered: number | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const detail = await readCollection(s, cname);
    const version = (answered ?? (await currentVersion(s, cname, sname))) + 1;
    const dek = randomKey();
    const ciphertext = await seal(dek, vaultContext.value(cname, sname, version), bytes);
    const wrappedDek = await wrapTo(detail.public_key, vaultContext.dataKey(cname, sname, version), dek);
    try {
      const r = await signedJson<{ version: number }>(s, "PUT", secretPath(cname, sname), {
        ...(ledger.description !== undefined ? { description: ledger.description } : {}),
        ...(ledger.usedBy !== undefined ? { used_by: ledger.usedBy } : {}),
        version,
        key_version: detail.key_version,
        wrapped_dek: wrappedDek,
        ciphertext,
      });
      return {
        collection: cname,
        name: sname,
        version: r.version,
        bytes: bytes.length,
        generated: "generate" in source,
      };
    } catch (e) {
      if (!(e instanceof ArtifactError) || (e.code !== "version_conflict" && e.code !== "key_rotated") || attempt === 2)
        throw e;
      // Someone put a version or rotated the key in between, or this device may not read which version there is:
      // encrypt again for the new state, which a version conflict names.
      const now = e.details["current_version"];
      answered = typeof now === "number" ? now : undefined;
    }
  }
  throw new ArtifactError("The secret kept changing while putting it. Try again.", "conflict");
}

async function currentVersion(s: Session, cname: string, sname: string): Promise<number> {
  try {
    const detail = await signedJson<VaultSecretDetail>(s, "GET", secretPath(cname, sname));
    return detail.current_version;
  } catch (e) {
    if (e instanceof ArtifactError && e.code === "not_found") return 0;
    // Putting needs no grant; reading the version does. When there is one already, the server's answer to the put names it.
    if (e instanceof ArtifactError && e.code === "no_grant") return 0;
    throw e;
  }
}

/**
 * Opens one version (the latest unless given) with this device's key: grant → collection key →
 * data key → value. The value lives in memory only; callers deliver it and drop it.
 */
export async function openSecret(
  s: Session,
  collection: string,
  secret: string,
  version?: number,
): Promise<{ version: number; value: Uint8Array }> {
  const cname = checkName("collection", collection);
  const sname = checkName("secret", secret);
  const key = await deviceKey(s, { create: false });
  const r = await signedJson<VaultVersionResponse>(
    s,
    "GET",
    `${secretPath(cname, sname)}/versions/${version ?? "latest"}`,
  );
  const grant = await openGrant({ name: cname, key_version: r.key_version }, r.grant, key);
  const collectionKey = await unpackPrivateKey(grant);
  const dek = await unwrapWith(
    collectionKey,
    r.collection_public_key,
    vaultContext.dataKey(cname, sname, r.version),
    r.wrapped_dek,
  );
  return { version: r.version, value: await open(dek, vaultContext.value(cname, sname, r.version), r.ciphertext) };
}

/** Where a value goes. Only a person at a terminal gets `reveal`. */
export type ValueSink = { file: string } | { command: string[] } | { reveal: true };

/** Commands a value may be piped into, and only for the uses listed in vault-command.ts. The value goes to their standard input, never to an argument. */
export { ALLOWED_COMMANDS } from "./vault-command.ts";

export interface UseResult {
  collection: string;
  name: string;
  version: number;
  bytes: number;
  /** Where it went: the file path, the command, or the value itself for `reveal`. */
  delivered:
    | { file: string }
    | { command: string; exit_code: number; stdout: string; stderr: string }
    | { value: Uint8Array };
}

/** Opens a version (the latest unless given) with this device's key and delivers it without showing it. */
export async function vaultUse(
  collectionName: string,
  secretName: string,
  sink: ValueSink,
  version?: number,
): Promise<UseResult> {
  // Checked before anything is opened; what runs is rebuilt from the checked parts.
  const plan = "command" in sink ? checkCommand(sink.command) : undefined;
  const s = session();
  const cname = checkName("collection", collectionName);
  const sname = checkName("secret", secretName);
  const opened = await openSecret(s, cname, sname, version);
  const value = opened.value;
  const base = { collection: cname, name: sname, version: opened.version, bytes: value.length };
  if ("file" in sink) {
    const path = resolve(sink.file);
    writePrivateFile(path, value);
    return { ...base, delivered: { file: path } };
  }
  if (plan) {
    if (plan.tool === "wrangler" || plan.tool === "circleci") valueAsText(value, plan.tool);
    // Its output comes back with anything that contains the value withheld.
    const result = await pipeValue(plan, value);
    if (result.exit_code !== 0)
      throw new ArtifactError(
        `${plan.display} exited with ${result.exit_code}: ${(result.stderr || result.stdout).slice(0, 500) || "(no output)"}`,
        "command_failed",
        { ...result },
      );
    return { ...base, delivered: { command: plan.display, ...result } };
  }
  return { ...base, delivered: { value } };
}

export async function vaultLedger(
  collectionName: string,
  secretName: string,
  patch: { description?: string | null; usedBy?: string | null },
): Promise<VaultSecretSummary> {
  const body: Record<string, unknown> = {};
  if (patch.description !== undefined) body["description"] = patch.description;
  if (patch.usedBy !== undefined) body["used_by"] = patch.usedBy;
  return signedJson(
    session(),
    "PATCH",
    secretPath(checkName("collection", collectionName), checkName("secret", secretName)),
    body,
  );
}

export async function vaultDestroy(
  collectionName: string,
  secretName: string,
  version?: number,
): Promise<{ destroyed?: boolean; deleted?: boolean; version?: number }> {
  const s = session();
  const path = secretPath(checkName("collection", collectionName), checkName("secret", secretName));
  if (version === undefined) return signedJson(s, "DELETE", path);
  if (!Number.isInteger(version) || version < 1) throw new ArtifactError("The version is a number from 1.", "bad_args");
  return signedJson(s, "DELETE", `${path}/versions/${version}`);
}
