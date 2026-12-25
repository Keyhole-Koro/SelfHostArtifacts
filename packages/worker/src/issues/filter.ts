/** Which issues a list shows. */
import { issueRef } from "@artifact/shared";
import { projectVisibleTo } from "../access/access.ts";
import { type Sql, sql } from "../core/sql.ts";
import type { Actor } from "../core/work.ts";

export interface IssueFilter {
  /** Words in the title, the description or a comment, or an issue's key or number. */
  text?: string;
}

export const wordsOf = (text = ""): string[] => text.trim().split(/\s+/).filter(Boolean).slice(0, 8);

/** For issues `i` with their trackers `t`. */
export const fits = (actor: Actor, { text }: IssueFilter): Sql =>
  wordsOf(text)
    .map((word) => says(actor, word))
    .reduce((all, one) => sql`${all} and ${one}`, sql`i.deleted_at is null`);

/** One word of a search. */
function says(actor: Actor, word: string): Sql {
  const like = `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  // A word under 3 characters cannot use the trigram index; see searchPages.
  const text = sql`i.id in (select issue_id from issue_text where ${
    [...word].length >= 3
      ? sql`issue_text match ${`"${word.replace(/"/g, '""')}"`}`
      : sql`text like ${like} escape '\\'`
  })`;
  const ref = issueRef(word);
  // "HAR-12" is an issue where a project has that key, and "UTF-8" is a word like any other.
  if (ref)
    return sql`((t.key = ${ref.key} and i.number = ${ref.number}) or (${text} and not exists (
      select 1 from issue_trackers k where k.key = ${ref.key} and ${projectVisibleTo(actor, sql`k.project`)})))`;
  if (/^#\d{1,7}$/.test(word)) return sql`i.number = ${Number(word.slice(1))}`;
  if (/^\d{1,2}$/.test(word)) return sql`(i.number = ${Number(word)} or i.title like ${like} escape '\\')`;
  if (/^\d{3,7}$/.test(word)) return sql`(i.number = ${Number(word)} or ${text})`;
  return text;
}
