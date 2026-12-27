import { isOwner, whoSees } from "../access/access.ts";
import { attempt } from "../core/attempt.ts";
import { audit } from "../core/audit.ts";
import { randomId } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { all, among, batch, first, run, type Sql, sql } from "../core/sql.ts";
import type { Actor, Work } from "../core/work.ts";
import { doerOf, record } from "./activity.ts";
import { mayChange } from "./pages.ts";
import type { PageRecord } from "./store.ts";
import { purged } from "./trash.ts";
import { pageTarget, setWatch } from "./watches.ts";

/**
 * Comments on a page, in threads: a comment without reply_to starts one, on the page or on a passage of it, and replies
 * point at that first comment. A thread is settled when what it asks for is done, and can be opened again.
 */
export interface CommentRow {
  id: string;
  artifact_id: string;
  version: number;
  reply_to: string | null;
  author_user: string | null;
  author_device: string | null;
  author_name: string;
  body: string;
  quote: string | null;
  resolved_at: string | null;
  created_at: string;
}

/** With the person whose agent wrote it. */
export type ListedComment = CommentRow & { agent_of: string | null; agent_of_id: string | null; by_owner: number };

export interface Thread {
  first: ListedComment;
  replies: ListedComment[];
}

export const MAX_COMMENT_CHARS = 4000;
export const MAX_QUOTE_CHARS = 500;

// --- What is there ---

/** The comments on a page, the oldest first. */
export const commentsQuery = (page: string): Sql<ListedComment> =>
  sql`select c.*, u.name as agent_of, u.id as agent_of_id,
      exists (select 1 from users w where w.id = c.author_user and w.role = 'root') as by_owner from comments c
    left join devices d on d.id = c.author_device left join users u on u.id = d.user_id
    where c.artifact_id = ${page} order by c.created_at, c.id`;

export const listComments = (db: D1Database, page: string): Promise<ListedComment[]> => all(db, commentsQuery(page));

/** Threads, oldest first, each with its replies. */
export function threadsOf(comments: ListedComment[]): Thread[] {
  const threads = new Map<string, Thread>();
  for (const comment of comments) if (!comment.reply_to) threads.set(comment.id, { first: comment, replies: [] });
  for (const comment of comments) if (comment.reply_to) threads.get(comment.reply_to)?.replies.push(comment);
  return [...threads.values()];
}

/** This comment, if it is on this page. */
const isHere = (page: string, id: string): Sql => sql`id = ${id} and artifact_id = ${page}`;

/** A comment that starts a thread. An empty reply_to is what older versions kept when an agent sent one. */
const STARTS_THREAD = sql`coalesce(reply_to, '') = ''`;

const isThread = (page: string, id: string): Sql => sql`${isHere(page, id)} and ${STARTS_THREAD}`;

/** How many threads of the page `a` of a query wait to be settled. */
export const OPEN_THREADS = sql`(select count(*) from comments
  where artifact_id = a.id and ${STARTS_THREAD} and resolved_at is null)`;

/** A thread that waits to be settled: the passage that it is about, and how many comments it has. */
export interface OpenThread {
  id: string;
  quote: string | null;
  count: number;
}

/** A comment of a page, as far as its threads are counted. */
interface Said {
  id: string;
  quote: string | null;
  reply_to: string | null;
  resolved_at: string | null;
}

/**
 * All that was said about a page, the oldest first: the threads that wait are found among it (`openThreads`). One pass
 * over the comments of the page. Nothing finds the answers to a comment by themselves, so counting them thread by
 * thread would read all comments of the site for each thread.
 */
export const saidQuery = (page: string): Sql<Said> =>
  sql`select id, quote, reply_to, resolved_at from comments where artifact_id = ${page} order by created_at, id`;

/** The threads that wait to be settled among what was said about a page, the oldest first. */
export function openThreads(said: Said[]): OpenThread[] {
  const answers = new Map<string, number>();
  for (const { reply_to } of said) if (reply_to) answers.set(reply_to, (answers.get(reply_to) ?? 0) + 1);
  return said
    .filter(({ reply_to, resolved_at }) => !reply_to && resolved_at === null)
    .map(({ id, quote }) => ({ id, quote, count: 1 + (answers.get(id) ?? 0) }));
}

/** The words of a passage as they are compared: a page has blanks where a quote has others. */
const wordsOf = (quote: string): string => quote.replace(/\s+/g, " ").trim();

/** Two passages are the same words of the page: threads about them share a place in it. */
export const sameWords = (one: string | null, other: string | null): boolean =>
  !!one && !!other && wordsOf(one) === wordsOf(other);

/**
 * The address of a thread: the page with the card at its passage, or with all comments beside it when the thread is
 * about the whole page or settled. The page's script goes there too when the passage is not in the page any more.
 * With an `answer` in the thread it leads to that one: the card has it in sight and marks it for a moment, and beside
 * the page it has a place of its own.
 */
export function threadAddress(
  page: string,
  { id, quote, resolved_at }: Pick<CommentRow, "id" | "quote" | "resolved_at">,
  answer?: string | null,
): string {
  const meant = answer && answer !== id ? answer : undefined;
  if (quote && !resolved_at) return `/a/${page}?thread=${id}${meant ? `&answer=${meant}` : ""}`;
  return `/a/${page}?comments=1#c-${meant ?? id}`;
}

/** Who can be named in a comment on this page: everybody who sees it. */
export const namesQuery = (page: string): Sql<{ id: string; name: string }> =>
  sql`select u.id, u.name from users u where ${whoSees(page)} order by u.name`;

// --- Who may do what with them, on a page that they see ---

/** The owner may delete a comment, and whoever wrote it. */
export const mayDelete = (who: Actor, comment: CommentRow): boolean =>
  isOwner(who) || (who.type === "user" && who.id === comment.author_user);

/** They may settle a thread, too, and so may all who may change the page. */
export const maySettle = (who: Actor, thread: CommentRow, changesPage: boolean): boolean =>
  changesPage || mayDelete(who, thread);

// --- What people and agents do ---

export interface NewComment {
  body: string;
  /** The thread that it answers. */
  thread?: string;
  /** The passage that a new thread is about. */
  quote?: string;
  /** The answer settles its thread. */
  settles?: boolean;
  /** People who were chosen while it was written. Those who are still named in its text are told. */
  mentions?: string[];
}

/** Adds a comment, if the thread that it answers is there, and tells the people whom it concerns. Gives its id. */
export async function addComment(
  work: Work,
  page: PageRecord,
  { body, thread, quote, settles = false, mentions = [] }: NewComment,
): Promise<string> {
  const { db } = work;
  const id = randomId();
  const now = new Date().toISOString();
  const author = doerOf(work.actor);
  const [added] = await batch(db, [
    sql`insert into comments (id, artifact_id, version, reply_to, author_user, author_device, author_name, body, quote, created_at)
      select ${id}, ${page.id}, ${page.current_version}, ${thread ?? null}, ${author.userId ?? null},
        ${author.deviceId ?? null}, ${author.name}, ${body}, ${thread ? null : quote || null}, ${now}
      where ${thread ? sql`exists (select 1 from comments where ${isThread(page.id, thread)})` : sql`true`}`,
    ...(thread && settles ? [resolve(page, thread, now)] : []),
  ]);
  if (!added)
    throw new Refusal(
      400,
      "bad_thread",
      author.deviceId
        ? "reply_to is not a thread on this page (use the id of a thread's first comment)."
        : "That thread is not on this page.",
    );
  await audit(work, "comment.create", target(page), { metadata: { comment: id, reply: !!thread } });
  await attempt("activity", async () => {
    await record(work, {
      pageId: page.id,
      project: page.project,
      kind: thread ? "replied" : "commented",
      commentId: id,
      mentions: await namedIn(db, body, mentions),
      thread: thread ? await peopleIn(db, page.id, thread) : [],
    });
    if (thread && settles) await recordSettled(work, page, thread);
    if (author.userId) await setWatch(db, author.userId, pageTarget(page.id), true);
  });
  return id;
}

/** Settles a thread, or opens it again. */
export async function settleThread(work: Work, page: PageRecord, id: string, settled: boolean): Promise<void> {
  const thread = await first<CommentRow>(work.db, sql`select * from comments where ${isThread(page.id, id)}`);
  if (!thread) throw notThere();
  if (!maySettle(work.actor, thread, await mayChange(work, page.id)))
    throw new Refusal(403, "not_yours", "Only the owner, the project's editors and the thread's author can settle it.");
  await run(work.db, resolve(page, id, settled ? new Date().toISOString() : null));
  if (settled) await attempt("activity", () => recordSettled(work, page, id));
}

/** Deletes a comment, and with a thread's first comment the thread. */
export async function deleteComment(work: Work, page: PageRecord, id: string): Promise<void> {
  const comment = await first<CommentRow>(work.db, sql`select * from comments where ${isHere(page.id, id)}`);
  if (!comment) throw notThere();
  if (!mayDelete(work.actor, comment))
    throw new Refusal(403, "not_yours", "Only the owner and the comment's author can delete it.");
  await run(work.db, sql`delete from comments where artifact_id = ${page.id} and (id = ${id} or reply_to = ${id})`);
  await audit(work, "comment.delete", target(page), { metadata: { comment: id } });
}

const target = (page: PageRecord) => ({ type: "artifact", id: page.id });

const notThere = () => new Refusal(404, "no_comment", "There is no such comment (any more).");

const resolve = (page: PageRecord, thread: string, at: string | null): Sql =>
  sql`update comments set resolved_at = ${at} where ${isThread(page.id, thread)}`;

const recordSettled = async (work: Work, page: PageRecord, thread: string) =>
  record(work, {
    pageId: page.id,
    project: page.project,
    kind: "resolved",
    commentId: thread,
    thread: await peopleIn(work.db, page.id, thread),
  });

/** The people who wrote in a thread. Agents are not told of anything. */
async function peopleIn(db: D1Database, page: string, thread: string): Promise<string[]> {
  const rows = await all<{ id: string }>(
    db,
    sql`select distinct author_user as id from comments
      where artifact_id = ${page} and (id = ${thread} or reply_to = ${thread}) and author_user is not null`,
  );
  return rows.map((row) => row.id);
}

/** Those among these people whose name is in the text. */
async function namedIn(db: D1Database, text: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const people = await all<{ id: string; name: string }>(db, sql`select id, name from users where id in ${among(ids)}`);
  return people.filter(({ name }) => text.includes(`@${name}`)).map(({ id }) => id);
}

/** Pages emptied from the trash lose their comments. */
export const purgeComments = (cutoff: string): Sql[] => [
  sql`delete from comments where artifact_id in ${purged(cutoff)}`,
];
