import { projectVisibleTo, visibleTo, whoSees } from "../access/access.ts";
import { daysBefore } from "../core/days.ts";
import { randomId } from "../core/encoding.ts";
import { all, among, batch, first, type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader, Work } from "../core/work.ts";
import { purged } from "./trash.ts";
import { pageTarget, projectTarget } from "./watches.ts";

/**
 * What happened on pages. Every change to a page or its comments is a line of the feed, and a notification for the
 * people it concerns: those mentioned in a comment, those who wrote in the thread it answers, and those watching the
 * page or its project. Nobody is told about their own doing, and nobody about a page they may not see.
 */
export type ActivityKind = "created" | "updated" | "commented" | "replied" | "resolved";
export type Reason = "mentioned" | "thread" | "watching";

export interface Happening {
  pageId: string;
  project: string | null;
  kind: ActivityKind;
  version?: number;
  commentId?: string;
  /** People named in a comment. */
  mentions?: string[];
  /** For a reply or a resolution: people who wrote in the thread. */
  thread?: string[];
}

/** Whoever does a piece of work, as the feed and the comments name them: a person, or an agent on a computer. */
export function doerOf(who: Actor): { userId?: string; deviceId?: string; name: string } {
  if (who.type === "user") return { userId: who.id, name: who.name };
  if (who.type === "device") return { deviceId: who.id, name: who.name };
  throw new Error(`The feed has no name for ${who.type}.`);
}

/** Records what whoever works did, and tells those whom it concerns. */
export async function record({ db, actor }: Work, h: Happening): Promise<void> {
  const id = randomId();
  const now = new Date().toISOString();
  const doer = doerOf(actor);
  const told = await whomToTell(db, h, doer.userId);
  await batch(db, [
    sql`insert into activity (id, at, artifact_id, project, kind, actor_user, actor_device, actor_name, version, comment_id)
      values (${id}, ${now}, ${h.pageId}, ${h.project}, ${h.kind}, ${doer.userId ?? null},
        ${doer.deviceId ?? null}, ${doer.name}, ${h.version ?? null}, ${h.commentId ?? null})`,
    ...told.map(
      ([userId, reason]) =>
        sql`insert into notifications (id, user_id, activity_id, reason, created_at)
          values (${randomId()}, ${userId}, ${id}, ${reason}, ${now})`,
    ),
  ]);
}

/** Those whom it concerns and who see the page, each with the most direct reason. Nobody hears of what they did (`by`). */
async function whomToTell(
  db: D1Database,
  h: Happening,
  by: string | undefined,
): Promise<[userId: string, reason: Reason][]> {
  const targets = [pageTarget(h.pageId), ...(h.project ? [projectTarget(h.project)] : [])];
  const watchers = await all<{ id: string }>(
    db,
    sql`select user_id as id from watches where target in ${among(targets)}`,
  );
  const reasons = new Map<string, Reason>(watchers.map(({ id }) => [id, "watching"]));
  for (const id of h.thread ?? []) reasons.set(id, "thread");
  for (const id of h.mentions ?? []) reasons.set(id, "mentioned");
  if (reasons.size === 0) return [];
  const readers = await all<{ id: string }>(
    db,
    sql`select u.id from users u
      where u.id in ${among([...reasons.keys()])} and u.id is not ${by ?? null} and ${whoSees(h.pageId)}`,
  );
  return [...reasons].filter(([id]) => readers.some((reader) => reader.id === id));
}

/** How long one person's saves of a page are one "updated" in the feed, when the page saves by itself. */
const SITTING_MS = 30 * 60 * 1000;

/**
 * Brings the page's latest activity up to date with this version when it is this person's
 * "updated" (in the browser, not by an agent) of less than SITTING_MS ago: a page filled in field
 * by field is one line in the feed, and one notification, which comes up again while it is unread.
 * False when there is no such line, for the caller to record a new one.
 */
export async function refreshUpdate(db: D1Database, pageId: string, userId: string, version: number): Promise<boolean> {
  const now = Date.now();
  const last = await first<{ id: string }>(
    db,
    sql`select id from (select * from activity where artifact_id = ${pageId} order by at desc limit 1)
      where kind = 'updated' and actor_user = ${userId} and at >= ${new Date(now - SITTING_MS).toISOString()}`,
  );
  if (!last) return false;
  const at = new Date(now).toISOString();
  await batch(db, [
    sql`update activity set version = ${version}, at = ${at} where id = ${last.id}`,
    sql`update notifications set created_at = ${at} where activity_id = ${last.id} and read_at is null`,
  ]);
  return true;
}

export interface ActivityRow {
  id: string;
  at: string;
  artifact_id: string;
  project: string | null;
  kind: ActivityKind;
  actor_name: string;
  actor_user: string | null;
  actor_device: string | null;
  version: number | null;
  comment_id: string | null;
  title: string;
  /** The page's project now (project is where it was when this happened). */
  page_project: string | null;
  /** For an agent's doing: the person whose agent it is. */
  agent_of: string | null;
  agent_of_id: string | null;
  /** 1 when the owner did it themselves. */
  by_owner: number;
  /** For a comment, a reply or a resolution: the comment's text, and the thread it is in, */
  comment_body: string | null;
  thread_id: string | null;
  /** with the passage that the thread is about, and when it was settled. */
  thread_quote: string | null;
  thread_settled: string | null;
}

/**
 * What a line of the feed shows of the activity `v`: the page `a`, the agent's person, the comment and its thread. The
 * "cross" keeps SQLite from going through all pages first, and then through all that ever happened on each.
 */
export const LINE = {
  columns: sql`v.*, a.title, a.project as page_project, du.name as agent_of, d.user_id as agent_of_id,
    exists (select 1 from users w where w.id = v.actor_user and w.role = 'root') as by_owner, cm.body as comment_body,
    th.id as thread_id, th.quote as thread_quote, th.resolved_at as thread_settled`,
  joins: sql`cross join artifacts a on a.id = v.artifact_id
    left join devices d on d.id = v.actor_device left join users du on du.id = d.user_id
    left join comments cm on cm.id = v.comment_id
    left join comments th on th.id = coalesce(nullif(cm.reply_to, ''), cm.id)`,
};

interface Feed {
  project?: string | undefined;
  pageId?: string;
  before?: string | undefined;
  limit: number;
}

/**
 * The feed, the newest first: of one page or one project if given, and with `before` only what is older. A page that
 * they see may have come from a project that they do not: what happened there is not listed under its name.
 */
export function activityQuery(
  { actor }: Pick<Reader, "actor">,
  { project, pageId, before, limit }: Feed,
): Sql<ActivityRow> {
  const inProject = sql`v.project = ${project ?? null} and ${projectVisibleTo(actor, sql`v.project`)}`;
  const about = pageId ? sql`v.artifact_id = ${pageId}` : project ? inProject : sql`true`;
  return sql`select ${LINE.columns} from activity v ${LINE.joins}
    where a.deleted_at is null and ${about} and ${before ? sql`v.at < ${before}` : sql`true`} and ${visibleTo(actor)}
    order by v.at desc limit ${limit}`;
}

export const listActivity = (reader: Reader, feed: Feed): Promise<ActivityRow[]> =>
  all(reader.db, activityQuery(reader, feed));

const ACTIVITY_DAYS = 180;
const NOTIFICATION_DAYS = 90;

/** For the daily cleanup: what is too old for the feed, and for the bell. */
export const expireActivity = (now: Date): Sql[] => [
  sql`delete from activity where at <= ${daysBefore(now, ACTIVITY_DAYS)}`,
  sql`delete from notifications where created_at <= ${daysBefore(now, NOTIFICATION_DAYS)}`,
];

/** Pages emptied from the trash lose their activity, its notifications and their watches. */
export const purgeActivity = (cutoff: string): Sql[] => [
  sql`delete from notifications
    where activity_id in (select id from activity where artifact_id in ${purged(cutoff)})`,
  sql`delete from activity where artifact_id in ${purged(cutoff)}`,
  sql`delete from watches where target in (select ${pageTarget("")} || id from ${purged(cutoff)})`,
];
