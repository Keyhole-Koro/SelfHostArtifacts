/**
 * What issues say, for the search: issue_text is an index of any three characters in a row, Japanese included. The title
 * and the description of an issue are one row of it, and each comment is another, so that a long talk stays cheap to add
 * to. A row has the number of what it holds, 2n for an issue and 2n + 1 for a comment, and is found by it.
 */
import { type Sql, sql } from "../core/sql.ts";

const INTO = sql`insert into issue_text (rowid, issue_id, text)`;

/** Makes the search find what the title and the description of an issue say now. */
export const indexIssue = (id: string): Sql[] => [
  sql`delete from issue_text where rowid = (select 2 * n from issues where id = ${id})`,
  sql`${INTO} select 2 * n, id, title || char(10) || body from issues where id = ${id}`,
];

export const unindexComment = (id: string): Sql =>
  sql`delete from issue_text where rowid = (select 2 * n + 1 from issue_comments where id = ${id})`;

/** The same for a comment. */
export const indexComment = (id: string): Sql[] => [
  unindexComment(id),
  sql`${INTO} select 2 * n + 1, issue_id, body from issue_comments where id = ${id}`,
];

/** For when many comments of an issue change at once: this before, and indexComments after. */
export const unindexComments = (issueId: string): Sql =>
  sql`delete from issue_text where rowid in (select 2 * n + 1 from issue_comments where issue_id = ${issueId})`;

export const indexComments = (issueId: string): Sql =>
  sql`${INTO} select 2 * n + 1, issue_id, body from issue_comments where issue_id = ${issueId}`;

/** Forgets the issues whose ids `those`, a query, finds, with their comments. */
export const unindexIssues = (those: Sql): Sql =>
  sql`delete from issue_text where rowid in (select 2 * n from issues where id in (${those})
    union all select 2 * n + 1 from issue_comments where issue_id in (${those}))`;
