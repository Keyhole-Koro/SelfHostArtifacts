import type { Context } from "hono";
import type { AppEnv } from "./app.ts";
import { randomId } from "./encoding.ts";
import { all, run, sql } from "./sql.ts";
import type { Actor, Work } from "./work.ts";

export type AuditActorType = "user" | "device" | "anonymous" | "system";
export type AuditResult = "success" | "denied" | "error";

export interface AuditEventRow {
  id: string;
  event_at: string;
  request_id: string;
  actor_type: AuditActorType;
  actor_id: string | null;
  actor_label: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  result: AuditResult;
  ip_address: string | null;
  user_agent: string | null;
  metadata: string | null;
}

/** Non-secret context only. Tokens, codes, cookies and request bodies must never be included. */
export type AuditMetadata = Record<string, string | number | boolean | null>;

export interface AuditEventInput {
  actorType: AuditActorType;
  actorId?: string | null;
  actorLabel?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  result?: AuditResult;
  metadata?: AuditMetadata;
}

const MAX_LABEL_LENGTH = 128;
const MAX_USER_AGENT_LENGTH = 256;
const MAX_METADATA_LENGTH = 4096;
export const AUDIT_RETENTION_DAYS = 180;

const limited = (value: string | null | undefined, max: number): string | null => value?.slice(0, max) || null;

/** Appends to the audit log what `work.actor` did to `target`. */
export async function audit(
  work: Work,
  action: string,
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

/** The same for code that names the actor itself. To do: goes once all of it has a Work. */
export function recordAuditEvent(c: Context<AppEnv>, input: AuditEventInput): Promise<void> {
  const actor = { type: input.actorType, id: input.actorId ?? null, name: input.actorLabel ?? null } as Actor;
  const { result, metadata } = input;
  return audit(
    { ...c.get("work"), actor },
    input.action,
    { type: input.targetType, id: input.targetId },
    { result, metadata },
  );
}

export const listRecentAuditEvents = (db: D1Database, limit = 50): Promise<AuditEventRow[]> =>
  all(
    db,
    sql`select * from audit_events order by event_at desc limit ${Math.min(Math.max(Math.trunc(limit), 1), 200)}`,
  );
