import { visibleTo, whoSees } from "../access/access.ts";
import { first, run, type Sql, sql } from "../core/sql.ts";
import { personOf, type Reader } from "../core/work.ts";
import { type ActivityRow, LINE, type Reason } from "./activity.ts";

// What somebody was told of (activity.ts says whom it tells), and what they have read of it.

export interface NotificationRow extends ActivityRow {
  notification_id: string;
  reason: Reason;
  read_at: string | null;
}

/** The notifications `n` of whoever asks. Only people get any. */
const theirs = ({ actor }: Reader): Sql => sql`n.user_id = ${personOf(actor)}`;

/** Without those about pages that are in the trash, or were closed to them since. */
const inTheList = (reader: Reader): Sql =>
  sql`select n.id as notification_id, n.reason, n.read_at, ${LINE.columns}
    from notifications n cross join activity v on v.id = n.activity_id ${LINE.joins}
    where ${theirs(reader)} and a.deleted_at is null and ${visibleTo(reader.actor)}`;

export const notificationsQuery = (reader: Reader, limit: number): Sql<NotificationRow> =>
  sql`${inTheList(reader)} order by n.created_at desc limit ${limit}`;

export const findNotification = (reader: Reader, id: string): Promise<NotificationRow | undefined> =>
  first(reader.db, sql`${inTheList(reader)} and n.id = ${id}`);

const seesIt = whoSees(sql`v.artifact_id`);

/**
 * How many of them the person `u` of a query has not read, for the bell. That is on every page, so only the newest 200
 * are looked at: from 100 on the bell says "99+". The query of the session has only the text of this, which therefore
 * binds no values.
 */
export const UNREAD = sql`(select count(*) from
    (select activity_id from notifications where user_id = u.id and read_at is null order by created_at desc limit 200) n
    join activity v on v.id = n.activity_id join artifacts a on a.id = v.artifact_id
    where a.deleted_at is null and ${seesIt})`;

/** Marks one of them read. */
export async function markRead(reader: Reader, id: string): Promise<void> {
  await run(
    reader.db,
    sql`update notifications as n set read_at = ${new Date().toISOString()}
      where ${theirs(reader)} and n.read_at is null and n.id = ${id}`,
  );
}

/**
 * Marks all of them read. Says at which moment, which is what tells these from all that were read before and after, and
 * how many of them were in their list.
 */
export async function markAllRead(reader: Reader): Promise<{ at: number; count: number }> {
  const at = Date.now();
  const stamp = new Date(at).toISOString();
  await run(
    reader.db,
    sql`update notifications as n set read_at = ${stamp} where ${theirs(reader)} and n.read_at is null`,
  );
  const marked = await first(
    reader.db,
    sql<{ count: number }>`select count(*) as count from (${inTheList(reader)} and n.read_at = ${stamp})`,
  );
  return { at, count: marked?.count ?? 0 };
}

/** Takes that back, for whoever did not mean it: those that were marked read at that moment are unread again. */
export const markUnread = (reader: Reader, at: number): Promise<number> =>
  run(
    reader.db,
    sql`update notifications as n set read_at = null
      where ${theirs(reader)} and n.read_at = ${new Date(at).toISOString()}`,
  );

/**
 * Marks read what they have now seen of a page: its changes, with the comments of the `thread` whose card is open at its
 * passage, or with all `comments`. Says how many that were. Somebody
 * can have thousands that they never read, so it goes through what happened to the page since the oldest of these: an
 * unread one is always as old as what it tells of.
 */
export function markSeen(
  reader: Reader,
  page: string,
  { comments, thread }: { comments: boolean; thread?: string | undefined },
): Promise<number> {
  const inThread = sql`v.comment_id in (select id from comments where id = ${thread ?? null} or reply_to = ${thread ?? null})`;
  const unread = sql`${theirs(reader)} and n.read_at is null`;
  return run(
    reader.db,
    sql`update notifications set read_at = ${new Date().toISOString()} where id in (
      select n.id from activity v
        cross join notifications n on ${unread} and n.created_at = v.at and n.activity_id = v.id
      where v.artifact_id = ${page} and v.at >= (select min(n.created_at) from notifications n where ${unread})
        and ${comments ? sql`true` : sql`(v.comment_id is null or ${inThread})`})`,
  );
}
