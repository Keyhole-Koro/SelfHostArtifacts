/** One issue with all that hangs on it, for its page and for an agent that takes it up. */
import {
  ISSUE_STATES,
  type IssueCommentView,
  type IssueDetail,
  type IssueLinked,
  type IssueState,
} from "@artifact/shared";
import { projectVisibleTo, visibleTo } from "../access/access.ts";
import type { Role } from "../core/app.ts";
import { allOf, joined, type Sql, sql } from "../core/sql.ts";
import type { Reader, Work } from "../core/work.ts";
import { wrote } from "./comments.ts";
import {
  type CommentRow,
  choicesOf,
  type EventRow,
  ISSUES_BY_KEY,
  type IssueRow,
  issueUrl,
  type LinkRow,
  type RefRow,
} from "./rows.ts";
import { summaries } from "./summaries.ts";

/** An issue as an agent is told of it, and what its page shows beside that. */
export interface WholeIssue {
  issue: IssueDetail;
  /** What belongs to it as it is kept, which tells what can be taken off by hand. */
  refs: RefRow[];
  history: HistoryRow[];
  /** The ids of those comments that whoever asks wrote. */
  own: Set<string>;
}

/** Who made the issue: the role of a person, or the person whose agent it was. */
interface Maker {
  role: Role | null;
  agent_of: string | null;
}

/** A line of the history. When an agent did it, `agent_of` is the person whose agent that is. */
export type HistoryRow = EventRow & { agent_of: string | null };

interface CommentBy extends CommentRow {
  /** The person whose agent wrote it. */
  agent_of: string | null;
  /** The role of the person who wrote it, and the computer that it came through. */
  role: Role | null;
  device_name: string | null;
}

export async function wholeIssue(work: Work, row: IssueRow): Promise<WholeIssue> {
  const { db, actor, config } = work;
  const { id } = row;
  const [summary] = await summaries(work, [row]);
  const [near, refs, comments, history, [maker]] = await allOf<[Neighbour, RefRow, CommentBy, HistoryRow, Maker]>(db, [
    neighbours(work, row),
    sql`select r.*, coalesce(a.title, r.title) as title from issue_refs r left join artifacts a on a.id = r.page_id
      where r.issue_id = ${id} and r.unlinked = 0
        and (r.page_id is null or (a.id is not null and a.deleted_at is null and ${visibleTo(actor)}))
      order by r.created_at, r.url`,
    sql`select c.*, u.name as agent_of, w.role, d.name as device_name from issue_comments c
      left join devices d on d.id = c.author_device left join users u on u.id = d.user_id
      left join users w on w.id = c.author_user where c.issue_id = ${id} order by c.created_at, c.n`,
    sql`select e.*, u.name as agent_of from issue_events e left join devices d on d.id = e.actor_device
      left join users u on u.id = d.user_id where e.issue_id = ${id} order by e.at, e.rowid`,
    sql`select (select role from users where id = ${row.author_user}) as role,
      (select u.name from devices d join users u on u.id = d.user_id where d.id = ${row.author_device}) as agent_of`,
  ]);
  const issue: IssueDetail = {
    ...summary!,
    body: row.body,
    author: row.author_name,
    by_agent: row.author_device !== null && row.author_user === null,
    by_owner: maker!.role === "root",
    agent_of: row.author_user === null ? maker!.agent_of : null,
    started_at: row.started_at,
    ...linkedWith(near, config.origin),
    links: refs.flatMap(({ url, title, kind }) => (kind === "pull" ? [] : [{ url, title, kind }])),
    comment_list: comments.map(commentView),
  };
  const own = new Set(comments.filter((comment) => wrote(work, comment)).map((comment) => comment.id));
  return { issue, refs, history, own };
}

/** An issue that is linked with this one: it is a part or the parent of it, or at the other end of a link `to` or `from` it. */
interface Neighbour {
  how: "part" | "parent" | `${"to" | "from"} ${LinkRow["kind"]}`;
  key: string;
  number: number;
  title: string;
  state: IssueState;
}

function neighbours({ actor }: Reader, { id, parent }: IssueRow): Sql {
  const those = (
    how: Sql,
    from: Sql,
    where: Sql,
  ) => sql`select ${how} as how, t.key || '-' || i.number as key, i.number,
      i.title, i.state from ${from} where ${where} and i.deleted_at is null
      and ${projectVisibleTo(actor, sql`i.project`)}`;
  const linked = (end: Sql) => sql`issue_links l join issues i on i.id = l.${end}
    join issue_trackers t on t.project = i.project`;
  return joined(
    [
      those(sql`'part'`, ISSUES_BY_KEY, sql`i.parent = ${id}`),
      those(sql`'parent'`, ISSUES_BY_KEY, sql`i.id = ${parent}`),
      those(sql`'to ' || l.kind`, linked(sql`to_id`), sql`l.from_id = ${id}`),
      those(sql`'from ' || l.kind`, linked(sql`from_id`), sql`l.to_id = ${id}`),
    ],
    " union all ",
  );
}

function linkedWith(near: Neighbour[], origin: string) {
  const byNumber = [...near].sort((a, b) => a.number - b.number);
  const byState = ISSUE_STATES.flatMap((state) => byNumber.filter((other) => other.state === state));
  const those = (how: Neighbour["how"], order = byState): IssueLinked[] =>
    order
      .filter((other) => other.how === how)
      .map(({ key, title, state }) => ({ key, url: issueUrl(origin, key), title, state }));
  return {
    parent_issue: those("parent")[0] ?? null,
    parts_list: those("part", byNumber),
    blocks: those("to blocks"),
    blocked_by_list: those("from blocks"),
    related: [...those("to related"), ...those("from related")],
    duplicate_of: those("to duplicate"),
    duplicates: those("from duplicate"),
  };
}

const commentView = (comment: CommentBy): IssueCommentView => ({
  id: comment.id,
  reply_to: comment.reply_to,
  author: comment.author_name,
  by_agent: comment.author_device !== null && comment.author_user === null,
  by_owner: comment.role === "root",
  via: comment.author_user !== null ? comment.device_name : null,
  agent_of: comment.author_user === null ? comment.agent_of : null,
  body: comment.body,
  asks: comment.asks === 1,
  choices: choicesOf(comment),
  recommended: comment.recommended,
  settled: comment.settled_at !== null,
  answers: comment.answers === 1,
  created_at: comment.created_at,
  edited_at: comment.edited_at,
});
