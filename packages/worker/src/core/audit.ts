import { daysBefore } from "./days.ts";
import { randomId } from "./encoding.ts";
import { first, run, type Sql, sql } from "./sql.ts";
import type { Work } from "./work.ts";

export type AuditActorType = "user" | "device" | "anonymous" | "system";
export type AuditResult = "success" | "denied" | "error";

/** All that is written down. The settings have words for each (settings/log-words.ts). */
export type AuditAction =
  | `artifact.${"create" | "update" | "move" | "labels" | "access" | "restrict" | "external_access_revoke" | "trash" | "restore"}`
  | `auth.${"login" | "logout" | "device_link_create" | "passkey_link_create" | "phone_link_create"}`
  | `bell.${"add" | "remove"}`
  | `comment.${"create" | "delete"}`
  | `device.${"approve" | "deny" | "revoke"}`
  | `front.${"propose" | "accept" | "refuse" | "reopen" | "change"}`
  // `revoke_open` is in logs from before 1.0, when all invites that nobody had used were cancelled at once.
  | `invite.${"create" | "revoke" | "revoke_open"}`
  | `issue.${"tracker_create" | "import" | "decide" | "trash" | "restore" | "hook_ask" | "hook_create" | "hook_delete" | "runs_ask" | "runs_create" | "runs_delete"}`
  | `passkey.${"add" | "remove"}`
  | `project.${"update" | "member" | "member.remove"}`
  | `secret.${"create" | "claim" | "seal" | "open" | "receive" | "delete"}`
  | "session.revoke_others"
  | `share.${"enable" | "extend" | "reset" | "disable"}`
  | `user.${"invite_accept" | "name_update" | "remove"}`
  | `vault.${"member_register" | "owner_set" | "collection_create" | "grant" | "revoke" | "rotate" | "put" | "read" | "ledger" | "push" | "destroy" | "secret_delete" | "target_add" | "target_remove"}`;

/** Non-secret context only. Tokens, codes, cookies and request bodies must never be included. */
export type AuditMetadata = Record<string, string | number | boolean | null>;

const MAX_LABEL_LENGTH = 128;
const MAX_USER_AGENT_LENGTH = 256;
const MAX_METADATA_LENGTH = 4096;
/** So long its entries are kept. */
const RETENTION_DAYS = 180;

const limited = (value: string | null | undefined, max: number): string | null => value?.slice(0, max) || null;

/** Appends to the audit log what `work.actor` did to `target`. */
export async function audit(
  work: Work,
  action: AuditAction,
  target: { type: string; id?: string | null },
  { result = "success", metadata }: { result?: AuditResult; metadata?: AuditMetadata } = {},
): Promise<void> {
  const { actor, request } = work;
  const [id, name] = "id" in actor ? [actor.id, actor.name] : [null, null];
  const details = metadata ? JSON.stringify(metadata) : null;
  try {
    await run(
      work.db,
      sql`insert into audit_events (id, event_at, request_id, actor_type, actor_id, actor_label, action, target_type,
          target_id, result, ip_address, user_agent, metadata)
        values (${randomId()}, ${new Date().toISOString()}, ${limited(request.id ?? randomId(), MAX_LABEL_LENGTH)}, ${actor.type},
          ${limited(id, MAX_LABEL_LENGTH)}, ${limited(name, MAX_LABEL_LENGTH)}, ${action}, ${target.type},
          ${limited(target.id, MAX_LABEL_LENGTH)}, ${result}, ${limited(request.ip, MAX_LABEL_LENGTH)},
          ${limited(request.userAgent, MAX_USER_AGENT_LENGTH)},
          ${details && details.length > MAX_METADATA_LENGTH ? JSON.stringify({ truncated: true }) : details})`,
    );
  } catch (error) {
    // What it tells of is done already, and must not be done again because the log could not be written.
    console.error("audit.write_failed", action, error instanceof Error ? error.message : String(error));
  }
}

/**
 * What was written down when this was done to something the last time, not before `since`. Nothing when the log could
 * not be written then, or had no room for it: whoever goes by it does without.
 */
export async function lastNoted(
  db: D1Database,
  action: AuditAction,
  target: { type: string; id: string },
  since: string,
): Promise<AuditMetadata | undefined> {
  const entry = await first<{ metadata: string | null }>(
    db,
    sql`select metadata from audit_events where action = ${action} and event_at >= ${since}
        and target_type = ${target.type} and target_id = ${target.id} and result = 'success'
      order by event_at desc limit 1`,
  );
  return entry?.metadata ? (JSON.parse(entry.metadata) as AuditMetadata) : undefined;
}

export const expireAudit = (now: Date): Sql[] => [
  sql`delete from audit_events where event_at <= ${daysBefore(now, RETENTION_DAYS)}`,
];
