import { visibleTo } from "../access/access.ts";
import { all, first, run, type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { type ActivityRow, LINE, type Reason } from "./activity.ts";

// What somebody was told of (activity.ts says whom it tells), and what they have read of it.

export interface NotificationRow extends ActivityRow {
  notification_id: string;
  reason: Reason;
  read_at: string | null;
}

/** Those of a person, without the pages that are in the trash or were closed to them since. */
const toldTo = ({ actor }: Reader, userId: string): Sql =>
  sql`select n.id as notification_id, n.reason, n.read_at, ${LINE.columns}
    from notifications n join activity v on v.id = n.activity_id ${LINE.joins}
    where n.user_id = ${userId} and a.deleted_at is null and ${visibleTo(actor)}`;

export const listNotifications = (reader: Reader, userId: string, limit: number): Promise<NotificationRow[]> =>
  all(reader.db, sql`${toldTo(reader, userId)} order by n.created_at desc limit ${limit}`);

export const findNotification = (reader: Reader, userId: string, id: string): Promise<NotificationRow | undefined> =>
  first(reader.db, sql`${toldTo(reader, userId)} and n.id = ${id}`);

/** Marks one of them read, or all. */
export async function markRead(db: D1Database, userId: string, id?: string): Promise<void> {
  await run(
    db,
    sql`update notifications set read_at = ${new Date().toISOString()}
      where user_id = ${userId} and read_at is null and ${id ? sql`id = ${id}` : sql`true`}`,
  );
}

/** Marks read what somebody has now seen of a page: its changes, or its comments as well. Says how many that were. */
export const markSeen = (
  db: D1Database,
  userId: string,
  artifactId: string,
  { comments }: { comments: boolean },
): Promise<number> =>
  run(
    db,
    sql`update notifications set read_at = ${new Date().toISOString()} where user_id = ${userId} and read_at is null
      and activity_id in (select id from activity
        where artifact_id = ${artifactId} and ${comments ? sql`true` : sql`comment_id is null`})`,
  );
