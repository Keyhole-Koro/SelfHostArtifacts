import {
  type VaultSecretPatch,
  type VaultSecretPut,
  type VaultSecretSummary,
  type VaultVersionInfo,
  type VaultVersionResponse,
  vaultContext,
} from "@artifact/shared";
import { type Session, session, signedJson } from "../client.ts";
import { open, randomKey, seal, unpackPrivateKey, unwrapWith, wrapTo } from "../crypto.ts";
import { ArtifactError, badArgs } from "../error.ts";
import { openMyGrant, readCollection } from "./collections.ts";
import { deviceKey } from "./device-key.ts";
import { checkName, collectionPath, secretPath } from "./names.ts";
import { readValue, type ValueSource } from "./value.ts";

/**
 * The secrets of a collection. Each version has a data key of its own, wrapped for the collection's key, and the value
 * is sealed under it. What the site has and shows without a key is the ledger: names, versions, descriptions.
 */

export async function vaultSecrets(
  collectionName: string,
): Promise<{ collection: string; secrets: VaultSecretSummary[] }> {
  return signedJson(session(), "GET", `${collectionPath(checkName("collection", collectionName))}/secrets`);
}

const checkedPath = (collectionName: string, secretName: string) =>
  secretPath(checkName("collection", collectionName), checkName("secret", secretName));

interface VaultSecretDetail extends VaultSecretSummary {
  collection: string;
  versions: VaultVersionInfo[];
}

export async function vaultSecret(collectionName: string, secretName: string): Promise<VaultSecretDetail> {
  return signedJson(session(), "GET", checkedPath(collectionName, secretName));
}

export interface PutResult {
  collection: string;
  name: string;
  version: number;
  bytes: number;
  generated: boolean;
}

/** Puts a value as the next version of a secret. It needs no grant: any paired computer may drop a value in. */
export async function vaultPut(
  collectionName: string,
  secretName: string,
  source: ValueSource,
  ledger: { description?: string; usedBy?: string } = {},
): Promise<PutResult> {
  const s = session();
  const collection = checkName("collection", collectionName);
  const name = checkName("secret", secretName);
  const bytes = readValue(source);
  let current: number | undefined;
  for (let attempt = 1; ; attempt++) {
    const { public_key, key_version } = await readCollection(s, collection);
    const version = (current ?? (await currentVersion(s, collection, name))) + 1;
    const dataKey = randomKey();
    const ciphertext = await seal(dataKey, vaultContext.value(collection, name, version), bytes);
    const wrapped_dek = await wrapTo(public_key, vaultContext.dataKey(collection, name, version), dataKey);
    const { description, usedBy: used_by } = ledger;
    const next: VaultSecretPut = { description, used_by, version, key_version, wrapped_dek, ciphertext };
    try {
      const put = await signedJson<{ version: number }>(s, "PUT", secretPath(collection, name), next);
      return { collection, name, version: put.version, bytes: bytes.length, generated: "generate" in source };
    } catch (e) {
      const changed = e instanceof ArtifactError && (e.code === "version_conflict" || e.code === "key_rotated");
      if (!changed || attempt === 3) throw e;
      // Someone put a version or rotated the key in between, or this device may not read which version there is:
      // encrypt again for the new state, which a version conflict names.
      const now = e.details["current_version"];
      current = typeof now === "number" ? now : undefined;
    }
  }
}

async function currentVersion(s: Session, collection: string, name: string): Promise<number> {
  try {
    return (await signedJson<VaultSecretDetail>(s, "GET", secretPath(collection, name))).current_version;
  } catch (e) {
    // Putting needs no grant; reading the version does. When there is one already, the site's answer to the put names it.
    if (e instanceof ArtifactError && (e.code === "not_found" || e.code === "no_grant")) return 0;
    throw e;
  }
}

export interface OpenedSecret {
  version: number;
  value: Uint8Array;
}

/** Opens a version, the latest unless given, with this computer's key. Whoever gets the value hands it on and drops it. */
export async function openSecret(
  s: Session,
  collection: string,
  name: string,
  version?: number,
): Promise<OpenedSecret> {
  const key = await deviceKey(s, { create: false });
  const path = `${secretPath(collection, name)}/versions/${version ?? "latest"}`;
  const sealed = await signedJson<VaultVersionResponse>(s, "GET", path);
  const grant = await openMyGrant({ name: collection, key_version: sealed.key_version }, sealed.grant, key);
  const dataKey = await unwrapWith(
    await unpackPrivateKey(grant),
    sealed.collection_public_key,
    vaultContext.dataKey(collection, name, sealed.version),
    sealed.wrapped_dek,
  );
  const value = await open(dataKey, vaultContext.value(collection, name, sealed.version), sealed.ciphertext);
  return { version: sealed.version, value };
}

/** Changes what the ledger says of a secret; null empties it. */
export async function vaultLedger(
  collectionName: string,
  secretName: string,
  { description, usedBy: used_by }: { description?: string | null; usedBy?: string | null },
): Promise<VaultSecretSummary> {
  const change: VaultSecretPatch = { description, used_by };
  return signedJson(session(), "PATCH", checkedPath(collectionName, secretName), change);
}

/** Destroys the value of one version, or the secret with all of them. */
export async function vaultDestroy(
  collectionName: string,
  secretName: string,
  version?: number,
): Promise<{ destroyed?: boolean; deleted?: boolean; version?: number }> {
  const s = session();
  const path = checkedPath(collectionName, secretName);
  if (version === undefined) return signedJson(s, "DELETE", path);
  if (!Number.isInteger(version) || version < 1) throw badArgs("The version is a number from 1.");
  return signedJson(s, "DELETE", `${path}/versions/${version}`);
}
