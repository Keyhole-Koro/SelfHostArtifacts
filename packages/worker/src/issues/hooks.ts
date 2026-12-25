/**
 * Whom the site listens to about pull requests (webhook.ts). The owner makes a hook in the settings, or a computer asks for
 * one with `artifact issue connect` and the owner says yes: until then nothing that is sent there counts.
 */
import { audit } from "../core/audit.ts";
import { daysBefore } from "../core/days.ts";
import { randomId } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { all, first, run, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { authorOf } from "./history.ts";

export interface HookRow {
  id: string;
  /** A repository (my-org/app), or whose repositories (my-org). */
  source: string;
  /** Whose issues it may move; null: every project's. */
  project: string | null;
  created_at: string;
  /** The computer that asked for it; null: it was made in the settings. */
  device_id: string | null;
  device_name: string | null;
  /** That computer may do nothing here any more, but it knows the secret. */
  device_revoked_at: string | null;
  approved_at: string | null;
  last_at: string | null;
  last_result: string | null;
}

const HOOKS = sql`select h.*, d.name as device_name, d.revoked_at as device_revoked_at from issue_hooks h left join devices d on d.id = h.device_id`;

/** What waits for the owner first. */
export const listHooks = (db: D1Database): Promise<HookRow[]> =>
  all(db, sql`${HOOKS} order by h.approved_at is not null, h.created_at`);

/** The one that GitHub writes to, if the owner has said yes to it. */
export const approvedHook = (db: D1Database, id: string): Promise<HookRow | undefined> =>
  first(db, sql`${HOOKS} where h.id = ${id} and h.approved_at is not null`);

/** The owner makes one: it counts at once. */
export async function makeHook(work: Work, source: string, project: string | null): Promise<void> {
  const [id, now] = [randomId(), new Date().toISOString()];
  await run(
    work.db,
    sql`insert into issue_hooks (id, source, project, created_at, approved_at)
      values (${id}, ${source}, ${project}, ${now}, ${now})`,
  );
  await audit(work, "issue.hook_create", { type: "hook", id }, { metadata: { source, project } });
}

/** A computer asks for one. Asked again, it is the same request, or the hook that the owner has said yes to. */
export async function askForHook(
  work: Work,
  source: string,
  project: string,
): Promise<{ hook: HookRow; asked: boolean }> {
  const { db } = work;
  const { deviceId } = authorOf(work);
  const before = await first<HookRow>(
    db,
    sql`${HOOKS} where h.device_id = ${deviceId} and lower(h.source) = lower(${source}) and h.project = ${project}
      order by h.approved_at is null, h.created_at limit 1`,
  );
  if (before) return { hook: before, asked: false };
  const [id, now] = [randomId(), new Date().toISOString()];
  await run(
    db,
    sql`insert into issue_hooks (id, source, project, created_at, device_id)
      values (${id}, ${source}, ${project}, ${now}, ${deviceId})`,
  );
  await audit(work, "issue.hook_ask", { type: "hook", id }, { metadata: { source, project } });
  return { hook: (await first<HookRow>(db, sql`${HOOKS} where h.id = ${id}`))!, asked: true };
}

/** The owner says yes. To what. */
export async function approveHook(work: Work, id: string): Promise<string> {
  const hook = await first<Pick<HookRow, "source" | "project">>(
    work.db,
    sql`update issue_hooks set approved_at = ${new Date().toISOString()} where id = ${id} and approved_at is null
      returning source, project`,
  );
  if (!hook) throw new Refusal(404, "no_hook", "Nobody asks for that any more.");
  await audit(work, "issue.hook_create", { type: "hook", id }, { metadata: { ...hook } });
  return hook.source;
}

export async function removeHook(work: Work, id: string): Promise<void> {
  await run(work.db, sql`delete from issue_hooks where id = ${id}`);
  await audit(work, "issue.hook_delete", { type: "hook", id });
}

/** Keeps what GitHub told last, and what came of it, for the settings. */
export const heard = (db: D1Database, id: string, result: string): Promise<number> =>
  run(
    db,
    sql`update issue_hooks set last_at = ${new Date().toISOString()}, last_result = ${result.slice(0, 500)}
      where id = ${id}`,
  );

/** A request that the owner has not answered for a day is forgotten. */
export const expireHooks = (now: Date): Sql[] => [
  sql`delete from issue_hooks where approved_at is null and created_at <= ${daysBefore(now, 1)}`,
];
