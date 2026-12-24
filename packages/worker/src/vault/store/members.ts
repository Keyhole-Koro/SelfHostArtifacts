import type { VaultMember, VaultSealed } from "@artifact/shared";
import { randomId } from "../../core/encoding.ts";
import { all, among, batch, first, run, type Sql, sql } from "../../core/sql.ts";

/** A computer that has a key. */
export type DeviceMember = VaultMember & { device_id: string };

/** A VaultMember, from `vault_members m` and ITS_DEVICE. */
export const MEMBER = sql`m.id, m.kind, m.device_id, d.name as device_name, m.public_key, m.created_at, m.revoked_at`;
export const ITS_DEVICE = sql`left join devices d on d.id = m.device_id`;
export const OWNER_FIRST = sql`m.kind desc, m.created_at`;

export const listMembers = (db: D1Database): Promise<VaultMember[]> =>
  all(db, sql`select ${MEMBER} from vault_members m ${ITS_DEVICE} order by ${OWNER_FIRST}`);

export const memberById = (db: D1Database, id: string): Promise<VaultMember | undefined> =>
  first(db, sql`select ${MEMBER} from vault_members m ${ITS_DEVICE} where m.id = ${id}`);

export const memberOfDevice = (db: D1Database, deviceId: string): Promise<DeviceMember | undefined> =>
  first(db, sql`select ${MEMBER} from vault_members m ${ITS_DEVICE} where m.device_id = ${deviceId}`);

export const ownerMember = (db: D1Database): Promise<VaultMember | undefined> =>
  first(db, sql`select ${MEMBER} from vault_members m ${ITS_DEVICE} where m.kind = 'owner' and m.revoked_at is null`);

/** Those of `ids` that are members now. */
export async function liveMemberIds(db: D1Database, ids: readonly string[]): Promise<string[]> {
  const rows = await all<{ id: string }>(
    db,
    sql`select id from vault_members where id in ${among(ids)} and revoked_at is null`,
  );
  return rows.map((row) => row.id);
}

export async function insertDeviceMember(
  db: D1Database,
  deviceId: string,
  publicKey: string,
  now: string,
): Promise<void> {
  await run(
    db,
    sql`insert into vault_members (id, kind, device_id, public_key, created_at)
      values (${randomId()}, 'device', ${deviceId}, ${publicKey}, ${now})`,
  );
}

/** Another key for a computer. It opens nothing that was wrapped for the one before, so those grants go. */
export async function replaceDeviceKey(
  db: D1Database,
  memberId: string,
  publicKey: string,
  now: string,
): Promise<void> {
  await batch(db, [
    sql`delete from vault_grants where member_id = ${memberId}`,
    sql`update vault_members set public_key = ${publicKey}, revoked_at = null, created_at = ${now} where id = ${memberId}`,
  ]);
}

/** For computers that lose their access to the site: they are members no more, and nothing new is wrapped for them. */
export const revokeDeviceMembers = (deviceIds: Sql, now: string): Sql =>
  sql`update vault_members set revoked_at = ${now} where device_id in (${deviceIds}) and revoked_at is null`;

/**
 * Keeps wraps of the private key to the owner's `publicKey`, and makes the owner a member if there is none. Undefined
 * when the owner has another key: there is one owner, and nothing was written.
 */
export async function setOwner(
  db: D1Database,
  publicKey: string,
  wraps: readonly { wrapped_by: string; envelope: VaultSealed }[],
  now: string,
): Promise<{ created: boolean } | undefined> {
  const [made = 0, kept = 0] = await batch(db, [
    sql`insert into vault_members (id, kind, public_key, created_at) select ${randomId()}, 'owner', ${publicKey}, ${now}
      where not exists (select 1 from vault_members where kind = 'owner' and revoked_at is null)`,
    ...wraps.map(
      (wrap) => sql`insert into vault_owner_key_wraps (member_id, wrapped_by, envelope, created_at)
        select id, ${wrap.wrapped_by}, ${JSON.stringify(wrap.envelope)}, ${now} from vault_members
        where kind = 'owner' and revoked_at is null and public_key = ${publicKey}
        on conflict (member_id, wrapped_by) do update set envelope = excluded.envelope, created_at = excluded.created_at`,
    ),
  ]);
  return kept > 0 ? { created: made > 0 } : undefined;
}

export const ownerWraps = (
  db: D1Database,
  ownerId: string,
): Promise<{ wrapped_by: string; envelope: string; created_at: string }[]> =>
  all(
    db,
    sql`select wrapped_by, envelope, created_at from vault_owner_key_wraps where member_id = ${ownerId} order by created_at`,
  );
