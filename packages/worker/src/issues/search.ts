/**
 * What issues say, for the search: issue_text is an index of any three characters in a row, Japanese included. The title
 * and the description of an issue are one row of it, and each comment is another, so that a long talk stays cheap to add
 * to. A row has the number of what it holds, 2n for an issue and 2n + 1 for a comment, and is found by it.
 */
import type { IssueState } from "@artifact/shared";
import { type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { MARK_END, MARK_START } from "../pages/search.ts";
import { wordsOf } from "./filter.ts";
import { listIssues } from "./lists.ts";
import { keyOf } from "./rows.ts";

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

export interface IssueHit {
  key: string;
  project: string;
  title: string;
  state: IssueState;
  updated_at: string;
  /** Text around the match, with each match between \u0001 and \u0002; see searchPages. */
  snippet: string;
}

/** Issues that say every word, for whoever asks; those that are closed after the open ones. */
export async function searchIssues(reader: Reader, text: string, limit: number): Promise<IssueHit[]> {
  const words = wordsOf(text);
  if (!words.length) return [];
  const { rows } = await listIssues(reader, { text }, { limit, texts: "all" });
  return rows.map((issue) => ({
    key: keyOf(issue),
    project: issue.project,
    title: issue.title,
    state: issue.state,
    updated_at: issue.updated_at,
    snippet: snippetOf(issue.body, words),
  }));
}

function snippetOf(body: string, words: string[]): string {
  const text = body.replace(/\s+/g, " ");
  const at = Math.max(0, ...words.map((word) => text.toLowerCase().indexOf(word.toLowerCase())));
  const from = Math.max(0, at - 50);
  const to = from + 160;
  const snippet = `${from ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`;
  return words.reduce(
    (marked, word) =>
      marked.replace(
        new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
        (match) => `${MARK_START}${match}${MARK_END}`,
      ),
    snippet,
  );
}
