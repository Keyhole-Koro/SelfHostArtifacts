import type { VaultSecretPatch, VaultSecretPut, VaultSecretSummary, VaultVersionInfo } from "@artifact/shared";
import { randomId } from "../../core/encoding.ts";
import { all, batch, first, run, type Sql, sql } from "../../core/sql.ts";

export interface SecretRow {
  id: string;
  collection_id: string;
  name: string;
  description: string | null;
  used_by: string | null;
  current_version: number;
  created_at: string;
  updated_at: string;
}

export const secretByName = (db: D1Database, collectionId: string, name: string): Promise<SecretRow | undefined> =>
  first(db, sql`select * from vault_secrets where collection_id = ${collectionId} and name = ${name}`);

export async function countSecrets(db: D1Database, collectionId: string): Promise<number> {
  const query = sql`select count(*) as n from vault_secrets where collection_id = ${collectionId}`;
  return (await first<{ n: number }>(db, query))!.n;
}

/** A VaultSecretSummary, from `vault_secrets`, which has no shorter name here: `returning` would not know it. */
const SUMMARY = sql`name, description, used_by, current_version,
  (select count(*) from vault_versions v where v.secret_id = vault_secrets.id and v.destroyed_at is null) as live_versions,
  created_at, updated_at`;

export const listSecrets = (db: D1Database, collectionId: string): Promise<VaultSecretSummary[]> =>
  all(db, sql`select ${SUMMARY} from vault_secrets where collection_id = ${collectionId} order by name`);

export const secretSummary = (db: D1Database, id: string): Promise<VaultSecretSummary | undefined> =>
  first(db, sql`select ${SUMMARY} from vault_secrets where id = ${id}`);

/** What the ledger is to say of a secret. What is undefined stays as it is. */
const ledger = ({ description, used_by }: VaultSecretPatch): Sql =>
  sql`description = ${description === undefined ? sql`description` : description},
    used_by = ${used_by === undefined ? sql`used_by` : used_by}`;

export const updateLedger = (
  db: D1Database,
  secretId: string,
  patch: VaultSecretPatch,
  now: string,
): Promise<VaultSecretSummary | undefined> =>
  first(
    db,
    sql`update vault_secrets set ${ledger(patch)}, updated_at = ${now} where id = ${secretId} returning ${SUMMARY}`,
  );

/**
 * Puts a value as a version of a secret; version 1 makes the secret. False when that is not the next version, or the
 * collection has another key by now: the value was encrypted for both, and could not be opened.
 */
export async function insertVersion(
  db: D1Database,
  collectionId: string,
  name: string,
  value: VaultSecretPut,
  by: string,
  now: string,
): Promise<boolean> {
  const { version, key_version, wrapped_dek, ciphertext } = value;
  const itsCollection = sql`from vault_collections where id = ${collectionId} and key_version = ${key_version}`;
  const [changed = 0] = await batch(db, [
    version === 1
      ? sql`insert into vault_secrets
            (id, collection_id, name, description, used_by, current_version, created_at, updated_at)
          select ${randomId()}, id, ${name}, ${value.description ?? null}, ${value.used_by ?? null}, 1, ${now}, ${now}
          ${itsCollection} on conflict (collection_id, name) do nothing`
      : sql`update vault_secrets set current_version = ${version}, ${ledger(value)}, updated_at = ${now}
          where collection_id = ${collectionId} and name = ${name} and current_version = ${version - 1}
            and exists (select 1 ${itsCollection})`,
    // When somebody else came first with this version, its row is there already, and stays.
    sql`insert into vault_versions (secret_id, version, key_version, wrapped_dek, ciphertext, created_by, created_at)
      select id, ${version}, ${key_version}, ${JSON.stringify(wrapped_dek)}, ${JSON.stringify(ciphertext)}, ${by}, ${now}
      from vault_secrets where collection_id = ${collectionId} and name = ${name} and current_version = ${version}
      on conflict (secret_id, version) do nothing`,
  ]);
  return changed > 0;
}

export interface VersionRow {
  secret_id: string;
  version: number;
  key_version: number;
  wrapped_dek: string;
  ciphertext: string;
  created_by: string;
  created_at: string;
  destroyed_at: string | null;
}

export const versionOf = (db: D1Database, secretId: string, version: number): Promise<VersionRow | undefined> =>
  first(db, sql`select * from vault_versions where secret_id = ${secretId} and version = ${version}`);

export const listVersions = (db: D1Database, secretId: string): Promise<VaultVersionInfo[]> =>
  all(
    db,
    sql`select version, key_version, created_by, created_at, destroyed_at from vault_versions
      where secret_id = ${secretId} order by version desc`,
  );

export interface LiveVersion {
  /** The name of the secret. */
  secret: string;
  secret_id: string;
  version: number;
  key_version: number;
  wrapped_dek: string;
}

/** All versions in a collection that have a value. */
export const liveVersions = (db: D1Database, collectionId: string): Promise<LiveVersion[]> =>
  all(
    db,
    sql`select s.name as secret, v.secret_id, v.version, v.key_version, v.wrapped_dek
      from vault_versions v join vault_secrets s on s.id = v.secret_id
      where s.collection_id = ${collectionId} and v.destroyed_at is null order by s.name, v.version`,
  );

/** Drops the value of a version for good. Its row stays. */
export async function destroyVersion(db: D1Database, secretId: string, version: number, now: string): Promise<boolean> {
  const changed = await run(
    db,
    sql`update vault_versions set wrapped_dek = '', ciphertext = '', destroyed_at = ${now}
      where secret_id = ${secretId} and version = ${version} and destroyed_at is null`,
  );
  return changed > 0;
}

/** Deletes a secret with its versions, its targets and what was delivered to them. */
export async function deleteSecret(db: D1Database, id: string): Promise<void> {
  await batch(db, [
    sql`delete from vault_deliveries where target_id in (select id from vault_targets where secret_id = ${id})`,
    sql`delete from vault_targets where secret_id = ${id}`,
    sql`delete from vault_versions where secret_id = ${id}`,
    sql`delete from vault_secrets where id = ${id}`,
  ]);
}
