/** Finding issues, and what others ask about them. */
import type { IssueRef } from "@artifact/shared";
import { projectVisibleTo } from "../access/access.ts";
import { all, first, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { CLOSED, type CommentRow, ISSUE, ISSUES_BY_KEY, type IssueRow, issuesNamed } from "./rows.ts";

export { issuesOfPage } from "./lists.ts";
export { searchIssues } from "./search.ts";
export { openIssues } from "./trackers.ts";

/** How many open issues wait for the owner to decide something. */
export const DECIDING = `select count(*) from issues where decision_at is not null and deleted_at is null and state not in ${CLOSED.text}`;

/** Those of these issues that are there, for whoever asks. */
export async function findIssues({ db, actor }: Reader, refs: IssueRef[]): Promise<IssueRow[]> {
  if (!refs.length) return [];
  return all(
    db,
    sql`select distinct ${ISSUE} from ${issuesNamed(refs)}
      where i.deleted_at is null and ${projectVisibleTo(actor, sql`i.project`)}`,
  );
}

export const issueById = (db: D1Database, id: string): Promise<IssueRow | undefined> =>
  first(db, sql`select ${ISSUE} from ${ISSUES_BY_KEY} where i.id = ${id} and i.deleted_at is null`);

/** The same, but also one that is in the trash. */
export const issueEvenDeleted = (db: D1Database, id: string): Promise<IssueRow | undefined> =>
  first(db, sql`select ${ISSUE} from ${ISSUES_BY_KEY} where i.id = ${id}`);

/** One of an issue's comments. */
export const findComment = (db: D1Database, issueId: string, id: string): Promise<CommentRow | undefined> =>
  first(db, sql`select * from issue_comments where id = ${id} and issue_id = ${issueId}`);
