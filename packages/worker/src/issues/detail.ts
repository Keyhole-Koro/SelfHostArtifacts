/** One issue with all that hangs on it, for its page and for an agent that takes it up. */
import {
  ISSUE_STATES,
  type IssueCommentView,
  type IssueDetail,
  type IssueLinked,
  type IssueState,
  type IssueTry,
} from "@codesk/shared";
import { projectVisibleTo, visibleTo } from "../access/access.ts";
import type { Role } from "../core/app.ts";
import { allOf, joined, type Sql, sql } from "../core/sql.ts";
import type { Reader, Work } from "../core/work.ts";
import { type AgentOf, HISTORY, type HistoryRow } from "./history.ts";
import {
  type CommentRow,
  choicesOf,
  ISSUES_BY_KEY,
  type IssueRow,
  issueUrl,
  type LinkRow,
  type RefRow,
} from "./rows.ts";
import { summaries } from "./summaries.ts";
import { type TryRow, triesQuery } from "./tries.ts";

/** An issue as an agent is told of it, and what its page shows beside that. */
export interface WholeIssue {
  issue: IssueDetail;
  maker: Maker;
  /** What belongs to it as it is kept, which tells what can be taken off by hand. */
  refs: RefRow[];
  comments: CommentBy[];
  /** What only a person can tell of what was made, in the order in which they try it. */
  tries: TryBy[];
  history: HistoryRow[];
}

export interface TryBy extends TryRow {
  /** The name of who has tried it. */
  by: string | null;
}

/** Who made the issue: the role of a person, or the person whose agent it was. */
export interface Maker extends AgentOf {
  role: Role | null;
}

export interface CommentBy extends CommentRow, AgentOf {
  /** The role of the person who wrote it, and the computer that it came through. */
  role: Role | null;
  device_name: string | null;
}

export async function wholeIssue(work: Work, row: IssueRow): Promise<WholeIssue> {
  const { db, actor, config } = work;
  const { id } = row;
  const [[summary], [near, kept, comments, tries, history, [maker]]] = await Promise.all([
    summaries(work, [row]),
    allOf(db, [
      neighbours(work, row),
      sql<RefRow>`select r.*, coalesce(a.title, r.title) as title from issue_refs r left join artifacts a on a.id = r.page_id
        where r.issue_id = ${id} and r.unlinked = 0
          and (r.page_id is null or (a.id is not null and a.deleted_at is null and ${visibleTo(actor)}))
        order by r.created_at, r.url`,
      sql<CommentBy>`select c.*, u.name as agent_of, u.id as agent_of_id, w.role, d.name as device_name from issue_comments c
        left join devices d on d.id = c.author_device left join users u on u.id = d.user_id
        left join users w on w.id = c.author_user where c.issue_id = ${id} order by c.created_at, c.n`,
      triesQuery(id),
      sql<HistoryRow>`${HISTORY} where e.issue_id = ${id} order by e.at, e.rowid`,
      sql<Maker>`select w.role, u.name as agent_of, u.id as agent_of_id from (select 1)
        left join users w on w.id = ${row.author_user}
        left join devices d on d.id = ${row.author_device} left join users u on u.id = d.user_id`,
    ]),
  ]);
  // A page is where the site is now, whatever address of it was written down.
  const refs = kept.map((ref) => (ref.page_id ? { ...ref, url: `${config.origin}/a/${ref.page_id}` } : ref));
  const issue: IssueDetail = {
    ...summary!,
    body: row.body,
    author: row.author_name,
    by_agent: isByNobody(row),
    by_owner: maker!.role === "root",
    agent_of: row.author_user === null ? maker!.agent_of : null,
    started_at: row.started_at,
    ...linkedWith(near, config.origin),
    try_list: tries.map((one) => tryView(one, comments)),
    links: refs.flatMap(({ url, title, kind }) => (kind === "pull" ? [] : [{ url, title, kind }])),
    comment_list: comments.map((comment) => commentView(comment, row)),
  };
  return { issue, maker: maker!, refs, comments, tries, history };
}

/**
 * No person wrote it: an agent did, or GitHub, which is neither a person nor a computer of this site (runs.ts). What was
 * brought from elsewhere is of neither too, but there somebody has written it.
 */
const isByNobody = (it: Pick<IssueRow, "author_user" | "author_device" | "source">): boolean =>
  it.author_user === null && (it.author_device !== null || it.source === null);

/** An issue that is linked with this one: it is a part or the parent of it, or at the other end of a link `to` or `from` it. */
interface Neighbour {
  how: "part" | "parent" | `${"to" | "from"} ${LinkRow["kind"]}`;
  key: string;
  number: number;
  title: string;
  state: IssueState;
}

function neighbours({ actor }: Reader, { id, parent }: IssueRow): Sql<Neighbour> {
  const those = (
    how: Sql,
    from: Sql,
    where: Sql,
  ) => sql<Neighbour>`select ${how} as how, t.key || '-' || i.number as key, i.number,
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

const tryView = (
  { title, expect, device, url, result, tried_at, by, comment_id }: TryBy,
  comments: readonly CommentRow[],
): IssueTry => ({
  title,
  expect,
  device,
  url,
  result,
  tried_at,
  tried_by: by,
  // It may have been deleted since.
  comment: comments.some(({ id }) => id === comment_id) ? comment_id : null,
});

const commentView = (comment: CommentBy, { receiver }: IssueRow): IssueCommentView => ({
  id: comment.id,
  reply_to: comment.reply_to,
  author: comment.author_name,
  by_agent: isByNobody(comment),
  by_owner: comment.role === "root",
  by_receiver: receiver !== null && comment.author_user === receiver,
  via: comment.author_user !== null ? comment.device_name : null,
  agent_of: comment.author_user === null ? comment.agent_of : null,
  body: comment.body,
  asks: comment.asks === 1,
  choices: choicesOf(comment),
  recommended: comment.recommended,
  settled: comment.settled_at !== null,
  answers: comment.answers === 1,
  reports: comment.reports === 1,
  checked: comment.checked,
  created_at: comment.created_at,
  edited_at: comment.edited_at,
});
