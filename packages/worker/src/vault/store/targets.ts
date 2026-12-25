import type { VaultTargetKind } from "@artifact/shared";
import { randomId } from "../../core/encoding.ts";
import { all, first, run, type Sql, sql } from "../../core/sql.ts";

export interface TargetRow {
  id: string;
  secret_id: string;
  secret_name: string;
  kind: VaultTargetKind;
  address: string;
  plaintext_ok: number;
  added_by: string;
  added_at: string;
  removed_at: string | null;
  /** The newest delivery, and the newest one that arrived: a VaultDelivery each, in JSON. */
  latest: string | null;
  delivered: string | null;
}

const newestDelivery = (which: Sql): Sql =>
  sql`(select json_object('id', d.id, 'version', d.version, 'result', d.result, 'remote_ref', d.remote_ref,
      'verified_at', d.verified_at, 'delivered_at', d.delivered_at, 'delivered_by', d.delivered_by, 'note', d.note)
    from vault_deliveries d where d.target_id = t.id and ${which} order by d.delivered_at desc, d.id desc limit 1)`;

/** TargetRows, from `vault_targets t` and their secrets `s`. */
const TARGETS = sql`select t.*, s.name as secret_name, ${newestDelivery(sql`true`)} as latest,
    ${newestDelivery(sql`d.result = 'delivered'`)} as delivered
  from vault_targets t join vault_secrets s on s.id = t.secret_id`;

export const targetById = (db: D1Database, id: string): Promise<TargetRow | undefined> =>
  first(db, sql`${TARGETS} where t.id = ${id}`);

export const targetByAddress = (db: D1Database, secretId: string, address: string): Promise<TargetRow | undefined> =>
  first(db, sql`${TARGETS} where t.secret_id = ${secretId} and t.address = ${address} and t.removed_at is null`);

export const targetsOfSecret = (db: D1Database, secretId: string): Promise<TargetRow[]> =>
  all(db, sql`${TARGETS} where t.secret_id = ${secretId} and t.removed_at is null order by t.added_at`);

export const targetsOfCollection = (db: D1Database, collectionId: string): Promise<TargetRow[]> =>
  all(db, sql`${TARGETS} where s.collection_id = ${collectionId} and t.removed_at is null order by s.name, t.added_at`);

export type NewTarget = Pick<TargetRow, "secret_id" | "kind" | "address" | "plaintext_ok" | "added_by" | "added_at">;

/** False when the secret has a target with this address, or is not there any more. */
export async function insertTarget(db: D1Database, t: NewTarget): Promise<boolean> {
  const changed = await run(
    db,
    sql`insert into vault_targets (id, secret_id, kind, address, plaintext_ok, added_by, added_at)
      select ${randomId()}, id, ${t.kind}, ${t.address}, ${t.plaintext_ok}, ${t.added_by}, ${t.added_at}
      from vault_secrets where id = ${t.secret_id}
      on conflict (secret_id, address) where removed_at is null do nothing`,
  );
  return changed > 0;
}

/** What was delivered to it stays on record. */
export async function removeTarget(db: D1Database, id: string, now: string): Promise<boolean> {
  return (await run(db, sql`update vault_targets set removed_at = ${now} where id = ${id} and removed_at is null`)) > 0;
}

export interface NewDelivery {
  version: number;
  result: "delivered" | "failed";
  remote_ref: string | null;
  verified_at: string | null;
  delivered_at: string;
  delivered_by: string;
  note: string | null;
}

/** False when the target's secret has no such version. */
export async function insertDelivery(db: D1Database, target: TargetRow, d: NewDelivery): Promise<boolean> {
  const changed = await run(
    db,
    sql`insert into vault_deliveries
        (id, target_id, version, result, remote_ref, verified_at, delivered_at, delivered_by, note)
      select ${randomId()}, ${target.id}, version, ${d.result}, ${d.remote_ref}, ${d.verified_at}, ${d.delivered_at},
        ${d.delivered_by}, ${d.note}
      from vault_versions where secret_id = ${target.secret_id} and version = ${d.version}`,
  );
  return changed > 0;
}
