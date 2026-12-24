import { first, run, sql, statement } from "../core/sql.ts";

// Leases of content tokens: see render/content.ts, and migrations/0018_content_leases.sql.

/** Keeps a leased content token serving until `exp` (unix seconds). */
export async function renewLease(db: D1Database, lease: string, exp: number): Promise<void> {
  await run(
    db,
    sql`insert into content_leases (id, expires_at) values (${lease}, ${new Date(exp * 1000).toISOString()})
      on conflict (id) do update set expires_at = excluded.expires_at`,
  );
}

export async function leaseLive(db: D1Database, lease: string, now = Date.now()): Promise<boolean> {
  const live = await first(
    db,
    sql`select 1 from content_leases where id = ${lease} and expires_at > ${new Date(now).toISOString()}`,
  );
  return live !== undefined;
}

export const leaseCleanup = (db: D1Database, now: Date): D1PreparedStatement =>
  statement(db, sql`delete from content_leases where expires_at <= ${now.toISOString()}`);
