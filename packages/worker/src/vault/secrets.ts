import type {
  VaultEnvelope,
  VaultSealed,
  VaultSecretPatch,
  VaultSecretPut,
  VaultSecretSummary,
  VaultVersionInfo,
  VaultVersionResponse,
} from "@artifact/shared";
import { type AuditAction, type AuditMetadata, audit } from "../core/audit.ts";
import { Refusal } from "../core/refusal.ts";
import type { Reader, Work } from "../core/work.ts";
import { collectionNamed, keyRotated, type Opened } from "./collections.ts";
import type { CollectionRow } from "./store/collections.ts";
import {
  deleteSecret,
  destroyVersion,
  insertVersion,
  listVersions,
  type SecretRow,
  secretByName,
  secretSummary,
  updateLedger,
  versionOf,
} from "./store/secrets.ts";

/**
 * A secret is a name with versions, each a value under a data key of its own, which is wrapped for the key of the
 * collection. The ledger says what it is and what uses it, for all who can open the collection.
 */

const notThere = ({ collection }: Opened, name: string): Refusal =>
  new Refusal(404, "not_found", `"${name}" is not in "${collection.name}".`);

export async function secretNamed({ db }: Reader, opened: Opened, name: string): Promise<SecretRow> {
  const secret = await secretByName(db, opened.collection.id, name);
  if (!secret) throw notThere(opened, name);
  return secret;
}

/** The next version of a value. Every computer may put one, for it takes only the public key of the collection. */
export async function putValue(
  work: Work,
  collection: CollectionRow,
  deviceId: string,
  name: string,
  value: VaultSecretPut,
): Promise<{ collection: string; name: string; version: number; created_at: string }> {
  const { version } = value;
  if (value.key_version !== collection.key_version) throw keyRotated(collection, "the data key for its current key");
  const now = new Date().toISOString();
  const put = await insertVersion(work.db, collection.id, name, value, deviceId, now);
  const secret = await secretByName(work.db, collection.id, name);
  if (!put) {
    const current_version = secret?.current_version ?? 0;
    if (version === current_version + 1)
      throw keyRotated(await collectionNamed(work, collection.name), "the data key for its current key");
    throw new Refusal(
      409,
      "version_conflict",
      `"${name}" is at version ${current_version}; encrypt for version ${current_version + 1} and put again.`,
      { current_version },
    );
  }
  await auditSecret(work, "vault.put", collection, secret!, { version });
  return { collection: collection.name, name, version, created_at: now };
}

export async function noteSecret(
  work: Work,
  opened: Opened,
  name: string,
  patch: VaultSecretPatch,
): Promise<VaultSecretSummary> {
  const secret = await secretNamed(work, opened, name);
  const noted = await updateLedger(work.db, secret.id, patch, new Date().toISOString());
  if (!noted) throw notThere(opened, name);
  await auditSecret(work, "vault.ledger", opened.collection, secret);
  return noted;
}

export async function describeSecret(
  work: Reader,
  opened: Opened,
  name: string,
): Promise<VaultSecretSummary & { collection: string; versions: VaultVersionInfo[] }> {
  const { id } = await secretNamed(work, opened, name);
  const [summary, versions] = await Promise.all([secretSummary(work.db, id), listVersions(work.db, id)]);
  if (!summary) throw notThere(opened, name);
  return { ...summary, collection: opened.collection.name, versions };
}

/** Gives out a version with all that the caller needs to open it. `wanted` is a number, or `latest`. */
export async function readVersion(
  work: Work,
  opened: Opened,
  name: string,
  wanted: string,
): Promise<VaultVersionResponse> {
  const { collection, grant } = opened;
  const secret = await secretNamed(work, opened, name);
  const version = wanted === "latest" ? secret.current_version : versionNumber(wanted, "from 1, or `latest`");
  const row = await versionOf(work.db, secret.id, version);
  if (!row)
    throw new Refusal(
      404,
      "not_found",
      `"${name}" has no version ${version}; the latest is ${secret.current_version}.`,
    );
  if (row.destroyed_at)
    throw new Refusal(410, "destroyed", `Version ${version} of "${name}" was destroyed on ${row.destroyed_at}.`);
  if (row.key_version !== collection.key_version)
    throw new Refusal(
      409,
      "key_rotated",
      `Version ${version} is still wrapped for key version ${row.key_version}; finish the rotation (\`artifact vault rotate ${collection.name}\`).`,
    );
  await auditSecret(work, "vault.read", collection, secret, { version });
  return {
    collection: collection.name,
    secret: name,
    version,
    key_version: row.key_version,
    wrapped_dek: JSON.parse(row.wrapped_dek) as VaultEnvelope,
    ciphertext: JSON.parse(row.ciphertext) as VaultSealed,
    grant,
    collection_public_key: collection.public_key,
  };
}

/** Drops the value of one version for good. */
export async function destroyValue(
  work: Work,
  opened: Opened,
  name: string,
  wanted: string,
): Promise<{ destroyed: boolean; version: number }> {
  const secret = await secretNamed(work, opened, name);
  const version = versionNumber(wanted, "from 1");
  const destroyed = await destroyVersion(work.db, secret.id, version, new Date().toISOString());
  if (destroyed) await auditSecret(work, "vault.destroy", opened.collection, secret, { version });
  return { destroyed, version };
}

function versionNumber(wanted: string, range: string): number {
  const version = Number(wanted);
  if (Number.isInteger(version) && version >= 1) return version;
  throw new Refusal(400, "bad_request", `The version is a number ${range}.`);
}

export async function dropSecret(work: Work, opened: Opened, name: string): Promise<void> {
  const secret = await secretNamed(work, opened, name);
  await deleteSecret(work.db, secret.id);
  await auditSecret(work, "vault.secret_delete", opened.collection, secret, { versions: secret.current_version });
}

export const auditSecret = (
  work: Work,
  action: AuditAction,
  collection: CollectionRow,
  { id, name }: Pick<SecretRow, "id" | "name">,
  metadata: AuditMetadata = {},
): Promise<void> =>
  audit(work, action, { type: "vault_secret", id }, { metadata: { collection: collection.name, name, ...metadata } });
