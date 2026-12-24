import { visibleTo, whoSees } from "../access/access.ts";
import { all, first, run, type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { type ActivityRow, LINE, type Reason } from "./activity.ts";

// What somebody was told of (activity.ts says whom it tells), and what they have read of it.

export interface NotificationRow extends ActivityRow {
  notification_id: string;
  reason: Reason;
  read_at: string | null;
}

/** The notifications `n` of whoever asks. Only people get any. */
const theirs = ({ actor }: Reader): Sql => sql`n.user_id = ${actor.type === "user" ? actor.id : null}`;

/** Without those about pages that are in the trash, or were closed to them since. */
const inTheList = (reader: Reader): Sql =>
  sql`select n.id as notification_id, n.reason, n.read_at, ${LINE.columns}
    from notifications n join activity v on v.id = n.activity_id ${LINE.joins}
    where ${theirs(reader)} and a.deleted_at is null and ${visibleTo(reader.actor)}`;

export const listNotifications = (reader: Reader, limit: number): Promise<NotificationRow[]> =>
  all(reader.db, sql`${inTheList(reader)} order by n.created_at desc limit ${limit}`);

export const findNotification = (reader: Reader, id: string): Promise<NotificationRow | undefined> =>
  first(reader.db, sql`${inTheList(reader)} and n.id = ${id}`);

// whoSees takes a column as well as an id, though its type does not say so.
const seesIt = whoSees(sql`v.artifact_id` as unknown as string);

/**
 * How many of them the person `u` of a query has not read, for the bell. That is on every page, so only the newest 200
 * are looked at: from 100 on the bell says "99+". The query of the session has only the text of this, which therefore
 * binds no values.
 */
export const UNREAD = sql`(select count(*) from
    (select activity_id from notifications where user_id = u.id and read_at is null order by created_at desc limit 200) n
    join activity v on v.id = n.activity_id join artifacts a on a.id = v.artifact_id
    where a.deleted_at is null and ${seesIt})`;

/** Marks one of them read, or all. */
export async function markRead(reader: Reader, id?: string): Promise<void> {
  await run(
    reader.db,
    sql`update notifications as n set read_at = ${new Date().toISOString()}
      where ${theirs(reader)} and n.read_at is null and ${id ? sql`n.id = ${id}` : sql`true`}`,
  );
}

/** Marks read what they have now seen of a page: its changes, or its comments as well. Says how many that were. */
export const markSeen = (reader: Reader, page: string, { comments }: { comments: boolean }): Promise<number> =>
  run(
    reader.db,
    sql`update notifications as n set read_at = ${new Date().toISOString()}
      where ${theirs(reader)} and n.read_at is null and n.activity_id in (select id from activity
        where artifact_id = ${page} and ${comments ? sql`true` : sql`comment_id is null`})`,
  );
