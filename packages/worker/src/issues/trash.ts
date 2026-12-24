/** The trash: issues that the owner deleted, until the daily cleanup forgets them. */
import { audit } from "../core/audit.ts";
import { all, run, type Sql, sql, statement } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { ISSUE, ISSUES_BY_KEY, type IssueRow, keyOf } from "./rows.ts";
import { unindexIssues } from "./search.ts";

export const trashedIssues = (db: D1Database): Promise<IssueRow[]> =>
  all(db, sql`select ${ISSUE} from ${ISSUES_BY_KEY} where i.deleted_at is not null order by i.deleted_at desc`);

/** Issues that are a part of it keep saying so, for when it is brought back. */
export async function trashIssue(work: Work, issue: IssueRow): Promise<void> {
  const now = new Date().toISOString();
  await run(
    work.db,
    sql`update issues set deleted_at = ${now}, updated_at = ${now}, version = version + 1
      where id = ${issue.id} and deleted_at is null`,
  );
  await audit(work, "issue.trash", { type: "issue", id: keyOf(issue) });
}

export async function restoreIssue(work: Work, issue: IssueRow): Promise<void> {
  await run(
    work.db,
    sql`update issues set deleted_at = null, updated_at = ${new Date().toISOString()}, version = version + 1
      where id = ${issue.id} and deleted_at is not null`,
  );
  await audit(work, "issue.restore", { type: "issue", id: keyOf(issue) });
}

/** Statements that forget the issues which were deleted until then. Their numbers are not used again. */
export function purgeIssueStatements(db: D1Database, until: string): D1PreparedStatement[] {
  const purged = sql`select id from issues where deleted_at is not null and deleted_at <= ${until}`;
  const theirs = (table: Sql) => sql`delete from ${table} where issue_id in (${purged})`;
  return [
    unindexIssues(purged),
    theirs(sql`issue_labels`),
    theirs(sql`issue_refs`),
    theirs(sql`issue_comments`),
    theirs(sql`issue_events`),
    theirs(sql`issue_file_uses`),
    sql`delete from issue_links where from_id in (${purged}) or to_id in (${purged})`,
    sql`update issues set parent = null where parent in (${purged})`,
    sql`delete from issues where deleted_at is not null and deleted_at <= ${until}`,
  ].map((query) => statement(db, query));
}
