/**
 * What the tables of 0021_issues.sql hold, and the pieces of SQL that several queries share. In all of these an issue is
 * `i`, its tracker `t`, a comment `c` and a milestone `m`.
 */
import type { IssuePull, IssueRef, IssueState, PullRelation } from "@codesk/shared";
import { type Sql, sql } from "../core/sql.ts";

/** A project that keeps issues. */
export interface TrackerRow {
  project: string;
  key: string;
  /** The number of the next issue. */
  next: number;
  created_at: string;
  /** When something changed that no issue tells by its own time (`newsIn`). */
  changed_at: string | null;
}

export interface IssueRow {
  id: string;
  project: string;
  number: number;
  title: string;
  body: string;
  state: IssueState;
  priority: number;
  /** Since when it waits for the owner to decide something. */
  decision_at: string | null;
  /** When the owner reviewed it, so that an agent may take it up by itself (reviewed.ts). Only one in "todo" has it. */
  reviewed_at: string | null;
  /** Who looks at what was made (receiving.ts); null: the owner. */
  receiver: string | null;
  /** When they received it, and who did. Only one in "in_review", which waits for a merge then, or in "done" has it. */
  accepted_at: string | null;
  accepted_by: string | null;
  /** The sprint that it is in (sprints/sprints.ts), at which place there, and why. */
  sprint: string | null;
  place: number | null;
  sprint_why: string | null;
  /** Who does it; null: an agent. */
  doer: string | null;
  /** Since when it is put by for the next sprint. */
  candidate_at: string | null;
  parent: string | null;
  milestone: string | null;
  branch: string | null;
  boxes: number;
  boxes_done: number;
  author_user: string | null;
  author_device: string | null;
  author_name: string;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  closed_at: string | null;
  deleted_at: string | null;
  source: string | null;
  /** Goes up with each change (writing.ts). */
  version: number;
  tracker_key: string;
}

export interface CommentRow {
  n: number;
  id: string;
  issue_id: string;
  reply_to: string | null;
  author_user: string | null;
  author_device: string | null;
  author_name: string;
  body: string;
  asks: number;
  /** JSON: what the owner can pick from, for one that asks. */
  choices: string | null;
  /** Which of them whoever asks would take. */
  recommended: string | null;
  /** 1: only the owner can answer it (whose.ts). */
  for_owner: number;
  settled_at: string | null;
  answers: number;
  /** 1: an agent hands over with it what it has made. */
  reports: number;
  /** Then: who else has looked at that, and what came of it. */
  checked: string | null;
  created_at: string;
  edited_at: string | null;
  source: string | null;
}

export interface EventRow {
  id: string;
  issue_id: string;
  at: string;
  actor_user: string | null;
  actor_device: string | null;
  actor_name: string;
  kind: string;
  detail: string | null;
}

/** Between two issues. */
export interface LinkRow {
  from_id: string;
  to_id: string;
  kind: "blocks" | "related" | "duplicate";
}

/** Between an issue and something else: a pull request, a commit, a page of this site or another address. */
export interface RefRow {
  issue_id: string;
  url: string;
  kind: "pull" | "commit" | "page" | "link";
  title: string | null;
  state: IssuePull["state"];
  relation: PullRelation | null;
  into_default: number;
  named: number;
  imported: number;
  unlinked: number;
  page_id: string | null;
  /** Of a pull request: its newest commit, where that is known. */
  head: string | null;
  /** And how much it changes, where that is known: files, and the lines that come and go. */
  files: number | null;
  additions: number | null;
  deletions: number | null;
  created_at: string;
  updated_at: string;
}

export interface MilestoneRow {
  id: string;
  project: string;
  name: string;
  body: string;
  due: string | null;
  closed_at: string | null;
  created_at: string;
  source: string | null;
  imported_at: string | null;
  changed_at: string | null;
}

/** `select ${ISSUE} from ${ISSUES_BY_KEY}` gives an IssueRow. */
export const ISSUE = sql`i.*, t.key as tracker_key`;
export const ISSUES_BY_KEY = sql`issues i join issue_trackers t on t.project = i.project`;
/** The same for the issues that these keys and numbers name. */
export const issuesNamed = (refs: readonly IssueRef[]): Sql => sql`json_each(${JSON.stringify(refs)}) j
  join issue_trackers t on t.key = json_extract(j.value, '$.key')
  join issues i on i.project = t.project and i.number = json_extract(j.value, '$.number')`;
/**
 * The states of an issue on which nobody works any more, and the others, as isClosed() has them. `not in` finds nothing by
 * an index: where only the open issues count and the closed ones are many, ask for the open states.
 */
export const CLOSED = sql`('done', 'canceled')`;
export const OPEN = sql`('backlog', 'todo', 'in_progress', 'in_review')`;
/** Those of the open ones on which nobody has worked yet, as isToBegin() has them. */
export const NOT_BEGUN = sql`('backlog', 'todo')`;
/** The order of milestones: the open ones first, and of those the one that is due first. */
export const BY_DUE = sql`m.closed_at is not null, m.due is null, m.due, m.created_at`;
/** The comment asks something that is not settled. */
export const OPEN_QUESTION = sql`c.asks = 1 and c.settled_at is null`;

/** "HAR-12" */
export const keyOf = (issue: Pick<IssueRow, "tracker_key" | "number">): string =>
  `${issue.tracker_key}-${issue.number}`;
export const refKey = (ref: IssueRef): string => `${ref.key}-${ref.number}`;
export const issueUrl = (origin: string, key: string): string => `${origin}/issues/${key}`;

/** Changes with the text of a question, so that an answer can tell which text it is to. */
export const asOf = (question: Pick<CommentRow, "created_at" | "edited_at">): string =>
  question.edited_at ?? question.created_at;
export const choicesOf = ({ choices }: Pick<CommentRow, "choices">): string[] => (choices ? JSON.parse(choices) : []);
