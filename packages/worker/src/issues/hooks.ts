/**
 * Whom the site listens to about pull requests (issues/webhook.ts). The owner makes a hook in the settings, or a computer
 * asks for one with `artifact issue connect` and the owner says yes: until then nothing that is sent there counts.
 */
import { randomId } from "../core/encoding.ts";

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
  approved_at: string | null;
  last_at: string | null;
  last_result: string | null;
}

/** How long a request waits for the owner before it is forgotten. */
const REQUEST_MS = 864e5;

const SELECT = "select h.*, d.name as device_name from issue_hooks h left join devices d on d.id = h.device_id";

/** What waits for the owner first. */
export async function listHooks(db: D1Database): Promise<HookRow[]> {
  return (await db.prepare(`${SELECT} order by h.approved_at is not null, h.created_at`).all<HookRow>()).results;
}

/** Without a computer it is the owner's own, and counts at once. */
export async function addHook(
  db: D1Database,
  source: string,
  project: string | null,
  deviceId: string | null,
): Promise<HookRow> {
  const [id, now] = [randomId(), new Date().toISOString()];
  await db
    .prepare(
      "insert into issue_hooks (id, source, project, created_at, device_id, approved_at) values (?, ?, ?, ?, ?, ?)",
    )
    .bind(id, source, project, now, deviceId, deviceId ? null : now)
    .run();
  return (await db.prepare(`${SELECT} where h.id = ?`).bind(id).first<HookRow>())!;
}

/** The hook that a computer has for this already, or asked for. */
export const hookOf = (db: D1Database, source: string, project: string, deviceId: string): Promise<HookRow | null> =>
  db
    .prepare(
      `${SELECT} where h.device_id = ? and lower(h.source) = lower(?) and h.project = ? order by h.approved_at is null, h.created_at limit 1`,
    )
    .bind(deviceId, source, project)
    .first<HookRow>();

/** The owner says yes. Null: nobody asks for that any more. */
export const approveHook = (db: D1Database, id: string): Promise<Pick<HookRow, "source" | "project"> | null> =>
  db
    .prepare("update issue_hooks set approved_at = ? where id = ? and approved_at is null returning source, project")
    .bind(new Date().toISOString(), id)
    .first();

export const removeHook = (db: D1Database, id: string) =>
  db.prepare("delete from issue_hooks where id = ?").bind(id).run();

export const hookCleanup = (db: D1Database, now: Date) =>
  db
    .prepare("delete from issue_hooks where approved_at is null and created_at <= ?")
    .bind(new Date(now.getTime() - REQUEST_MS).toISOString());
