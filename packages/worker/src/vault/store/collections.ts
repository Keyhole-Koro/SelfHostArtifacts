import type {
  VaultCollectionSummary,
  VaultEnvelope,
  VaultGrantInput,
  VaultMember,
  VaultReader,
} from "@artifact/shared";
import { randomId } from "../../core/encoding.ts";
import { all, among, batch, batchUnless, first, run, type Sql, sql } from "../../core/sql.ts";
import { ITS_DEVICE, MEMBER, OWNER_FIRST } from "./members.ts";

export interface CollectionRow {
  id: string;
  name: string;
  public_key: string;
  /** Grows when the key is replaced. */
  key_version: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

/** Who can open a collection: the members `m` with a grant `g` for its present key. */
const holders = (collectionId: string | Sql, keyVersion: number | Sql): Sql =>
  sql`vault_grants g join vault_members m on m.id = g.member_id and m.revoked_at is null
    and g.collection_id = ${collectionId} and g.key_version = ${keyVersion}`;

export const collectionByName = (db: D1Database, name: string): Promise<CollectionRow | undefined> =>
  first(db, sql`select * from vault_collections where name = ${name}`);

/** All collections. Those that this member can open are `readable`. */
export async function listCollections(db: D1Database, memberId: string | undefined): Promise<VaultCollectionSummary[]> {
  const itsHolders = holders(sql`c.id`, sql`c.key_version`);
  const readers = sql`select m.id, m.kind, d.name as device_name from ${itsHolders} ${ITS_DEVICE} order by ${OWNER_FIRST}`;
  const rows = await all<Omit<VaultCollectionSummary, "readable" | "readers"> & { readable: number; readers: string }>(
    db,
    sql`select c.name, c.key_version, (select count(*) from ${itsHolders}) as members,
        (select json_group_array(json_object('id', id, 'kind', kind, 'device_name', device_name)) from (${readers})) as readers,
        (select count(*) from vault_secrets s where s.collection_id = c.id) as secrets,
        exists (select 1 from ${itsHolders} where m.id = ${memberId ?? null}) as readable, c.created_at, c.updated_at
      from vault_collections c order by c.name`,
  );
  return rows.map((row) => ({
    ...row,
    readers: JSON.parse(row.readers) as VaultReader[],
    readable: row.readable === 1,
  }));
}

export const membersWhoOpen = (db: D1Database, c: CollectionRow): Promise<VaultMember[]> =>
  all(db, sql`select ${MEMBER} from ${holders(c.id, c.key_version)} ${ITS_DEVICE} order by ${OWNER_FIRST}`);

/** The present key of the collection, wrapped for this member. */
export async function grantOf(db: D1Database, c: CollectionRow, memberId: string): Promise<VaultEnvelope | undefined> {
  const grant = await first<{ envelope: string }>(
    db,
    sql`select envelope from vault_grants
      where collection_id = ${c.id} and member_id = ${memberId} and key_version = ${c.key_version}`,
  );
  return grant && (JSON.parse(grant.envelope) as VaultEnvelope);
}

/** Gives a member the key of a collection, if the collection has this key. */
const insertGrant = (
  collectionId: string,
  keyVersion: number,
  { member_id, envelope }: VaultGrantInput,
  by: string,
  now: string,
): Sql =>
  sql`insert into vault_grants (collection_id, member_id, key_version, envelope, granted_by, created_at)
    select id, ${member_id}, key_version, ${JSON.stringify(envelope)}, ${by}, ${now} from vault_collections
    where id = ${collectionId} and key_version = ${keyVersion}
    on conflict (collection_id, member_id, key_version) do update
    set envelope = excluded.envelope, granted_by = excluded.granted_by, created_at = excluded.created_at`;

/** False when the key was replaced since the collection was read. */
export async function addGrant(
  db: D1Database,
  c: CollectionRow,
  grant: VaultGrantInput,
  by: string,
  now: string,
): Promise<boolean> {
  return (await run(db, insertGrant(c.id, c.key_version, grant, by, now))) > 0;
}

export async function removeGrants(db: D1Database, c: CollectionRow, memberId: string): Promise<boolean> {
  return (await run(db, sql`delete from vault_grants where collection_id = ${c.id} and member_id = ${memberId}`)) > 0;
}

/** The key that a computer made for a collection, wrapped for those who get it. */
export interface NewKey {
  public_key: string;
  grants: readonly VaultGrantInput[];
  /** Who had the key before and gets the new one no more. */
  without?: readonly string[];
}

/** False when there is a collection of this name. */
export async function insertCollection(
  db: D1Database,
  name: string,
  key: NewKey,
  by: string,
  now: string,
): Promise<boolean> {
  const id = randomId();
  const [made = 0] = await batch(db, [
    sql`insert into vault_collections (id, name, public_key, key_version, created_by, created_at, updated_at)
      values (${id}, ${name}, ${key.public_key}, 1, ${by}, ${now}, ${now}) on conflict (name) do nothing`,
    ...key.grants.map((grant) => insertGrant(id, 1, grant, by, now)),
  ]);
  return made > 0;
}

/** Whether these members, and no others but those `without`, can open the collection. The owner may be new to it. */
const openedBy = (c: CollectionRow, memberIds: readonly string[], without: readonly string[]): Sql => {
  const present = sql`select g.member_id from ${holders(c.id, c.key_version)} where g.member_id not in ${among(without)}`;
  const owners = sql`select id from vault_members where kind = 'owner'`;
  return sql`not exists (select 1 from (${present}) where member_id not in ${among(memberIds)})
    and not exists (select 1 from json_each(${JSON.stringify(memberIds)})
      where value not in (${present}) and value not in (${owners}))`;
};

export async function isOpenedBy(
  db: D1Database,
  c: CollectionRow,
  memberIds: readonly string[],
  without: readonly string[],
): Promise<boolean> {
  return (await first(db, sql`select 1 where ${openedBy(c, memberIds, without)}`)) !== undefined;
}

/** The data key of a version, wrapped for a new key of its collection. */
export interface Rewrapped {
  secret_id: string;
  version: number;
  wrapped_dek: VaultEnvelope;
}

/**
 * Replaces the key of a collection, all the grants for it and the wraps of the data keys. False, and nothing is written,
 * when the new key was made for what is no longer so: the key was replaced already, others can open the collection now,
 * or there is a value that `versions` leaves out, which nobody could open again.
 *
 * All of this is one transaction, but a statement that changes nothing does not stop the ones after it. So `key_version`,
 * which takes no null, gets one in these cases: that fails, and takes back the whole batch.
 */
export async function replaceKey(
  db: D1Database,
  c: CollectionRow,
  key: NewKey,
  versions: readonly Rewrapped[],
  by: string,
  now: string,
): Promise<boolean> {
  const next = c.key_version + 1;
  const memberIds = key.grants.map((grant) => grant.member_id);
  const leftOut = sql`select 1 from vault_versions v join vault_secrets s on s.id = v.secret_id
    where s.collection_id = ${c.id} and v.destroyed_at is null and v.key_version <> ${next}`;
  const still = sql`key_version = ${c.key_version} and ${openedBy(c, memberIds, key.without ?? [])} and not exists (${leftOut})`;
  const done = await batchUnless(db, "NOT NULL constraint failed: vault_collections.key_version", [
    ...versions.map(
      (v) => sql`update vault_versions set key_version = ${next}, wrapped_dek = ${JSON.stringify(v.wrapped_dek)}
        where secret_id = ${v.secret_id} and version = ${v.version} and destroyed_at is null`,
    ),
    sql`update vault_collections set public_key = ${key.public_key}, updated_at = ${now},
      key_version = case when ${still} then ${next} end where id = ${c.id}`,
    sql`delete from vault_grants where collection_id = ${c.id}`,
    ...key.grants.map((grant) => insertGrant(c.id, next, grant, by, now)),
  ]);
  return done !== undefined;
}
