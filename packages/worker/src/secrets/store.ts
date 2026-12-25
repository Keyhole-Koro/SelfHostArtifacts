import type { SecretMode } from "@artifact/shared";
import { daysBefore } from "../core/days.ts";
import { all, first, run, type Sql, sql } from "../core/sql.ts";

/** A row of `secrets`. The link's token is not in it, only its hash. */
export interface SecretRow {
  id: string;
  mode: SecretMode;
  token_hash: string;
  label: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  claimed_at: string | null;
  claim_ip: string | null;
  claim_user_agent: string | null;
  public_key: string | null;
  sealed_at: string | null;
  /** In share mode, until a browser claims it: the envelope that only the link's own key opens. */
  ciphertext: string | null;
  opened_at: string | null;
  finished_at: string | null;
  finished_by: "recipient" | "owner" | "device" | "expiry" | null;
}

export type NewSecret = Pick<
  SecretRow,
  "id" | "mode" | "token_hash" | "label" | "created_by" | "created_at" | "expires_at" | "ciphertext"
>;

/** The browser that opened the link first. */
export interface Claimant {
  publicKey: string;
  ip: string | null;
  userAgent: string | null;
}

export async function insertSecret(db: D1Database, s: NewSecret): Promise<void> {
  await run(
    db,
    sql`insert into secrets (id, mode, token_hash, label, created_by, created_at, expires_at, ciphertext)
      values (${s.id}, ${s.mode}, ${s.token_hash}, ${s.label}, ${s.created_by}, ${s.created_at}, ${s.expires_at}, ${s.ciphertext})`,
  );
}

export const secretById = (db: D1Database, id: string): Promise<SecretRow | undefined> =>
  first(db, sql`select * from secrets where id = ${id}`);

export const secretByTokenHash = (db: D1Database, hash: string): Promise<SecretRow | undefined> =>
  first(db, sql`select * from secrets where token_hash = ${hash}`);

export const newestSecrets = (db: D1Database, limit: number): Promise<SecretRow[]> =>
  all(db, sql`select * from secrets order by created_at desc limit ${limit}`);

// Each step of a secret's life changes its row only from the step before, so that of two at once one wins. They answer
// whether this one did.

const inLife = (now: string): Sql => sql`finished_at is null and expires_at > ${now}`;

const claimedBy = (by: Claimant, now: string): Sql =>
  sql`claimed_at = ${now}, public_key = ${by.publicKey}, claim_ip = ${by.ip},
    claim_user_agent = ${by.userAgent?.slice(0, 256) ?? null}`;

export async function claimRequest(db: D1Database, id: string, by: Claimant, now: string): Promise<boolean> {
  const changed = await run(
    db,
    sql`update secrets set ${claimedBy(by, now)}
      where id = ${id} and mode = 'request' and claimed_at is null and ${inLife(now)}`,
  );
  return changed > 0;
}

/** `inner` is the envelope the row holds, and `wrapped` the same one encrypted for the claimant, which replaces it. */
export async function claimShare(
  db: D1Database,
  id: string,
  by: Claimant,
  { inner, wrapped }: { inner: string; wrapped: string },
  now: string,
): Promise<boolean> {
  const changed = await run(
    db,
    sql`update secrets set ${claimedBy(by, now)}, sealed_at = ${now}, ciphertext = ${wrapped}
      where id = ${id} and mode = 'share' and claimed_at is null and ciphertext = ${inner} and ${inLife(now)}`,
  );
  return changed > 0;
}

export async function sealRequest(db: D1Database, id: string, ciphertext: string, now: string): Promise<boolean> {
  const changed = await run(
    db,
    sql`update secrets set sealed_at = ${now}, ciphertext = ${ciphertext}
      where id = ${id} and mode = 'request' and claimed_at is not null and sealed_at is null and ${inLife(now)}`,
  );
  return changed > 0;
}

export async function markOpened(db: D1Database, id: string, now: string): Promise<boolean> {
  return (await run(db, sql`update secrets set opened_at = ${now} where id = ${id} and opened_at is null`)) > 0;
}

/** Ends it, and drops the ciphertext. */
export async function finishSecret(
  db: D1Database,
  id: string,
  by: "recipient" | "owner" | "device",
  now: string,
): Promise<boolean> {
  const changed = await run(
    db,
    // A recipient has received only what they have opened: until then nobody but the sender ends it.
    sql`update secrets set ciphertext = null, finished_at = ${now}, finished_by = ${by}
      where id = ${id} and finished_at is null and ${by === "recipient" ? sql`opened_at is not null` : sql`true`}`,
  );
  return changed > 0;
}

/** Ended ones stay listed for this long, without the ciphertext. */
const HISTORY_DAYS = 30;

/** For the daily cleanup: drops the ciphertext of what has expired, and forgets what ended long ago. */
export const expireSecrets = (now: Date): Sql[] => [
  sql`update secrets set ciphertext = null, finished_at = ${now.toISOString()}, finished_by = 'expiry'
    where finished_at is null and expires_at <= ${now.toISOString()}`,
  sql`delete from secrets where finished_at <= ${daysBefore(now, HISTORY_DAYS)}`,
];
