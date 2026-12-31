/** Which issues a list shows. */
import { type IssueState, issueRef } from "@codesk/shared";
import { projectVisibleTo } from "../access/access.ts";
import { among, joined, type Sql, sql } from "../core/sql.ts";
import type { Actor } from "../core/work.ts";
import { wordsOf } from "../pages/search.ts";
import { NOT_BEGUN } from "./rows.ts";

export interface IssueFilter {
  project?: string;
  /** Of any of these projects. */
  projects?: readonly string[];
  states?: readonly IssueState[];
  /** It has all of these labels. */
  labels?: string[];
  /** By name; null: in none. */
  milestone?: string | null;
  /** The id of the issue it is a part of. */
  parent?: string;
  /** Only those that wait for the owner to decide something. */
  deciding?: boolean;
  /** Only those that the owner has reviewed; false: only those that they still can, as nobody has begun them. */
  reviewed?: boolean;
  /** Only those that somebody has received (receiving.ts). */
  accepted?: boolean;
  /** The id of the sprint that it is in; null: it is in none that is planned or runs, and nobody has begun it. */
  sprint?: string | null;
  /** Words in the title, the description or a comment, or an issue's key or number. */
  text?: string;
  /** Changed at this time or later. */
  since?: string;
}

/** The issue `i` can go into the next sprint: nobody has begun it, and no sprint has it that is not over. */
export const FREE = sql`(i.state in ${NOT_BEGUN}
  and not exists (select 1 from sprints s where s.id = i.sprint and s.ended_at is null))`;

/** What an issue `i` with its tracker `t` has to say for these words. */
export const saysAll = (actor: Actor, text: string | undefined): Sql =>
  joined([sql`true`, ...wordsOf(text).map((word) => says(actor, word))], " and ");

/** For issues `i` with their trackers `t`. It leaves out the states: a list also tells how many it has in the others. */
export function fits(actor: Actor, filter: IssueFilter): Sql {
  const {
    project,
    projects,
    labels = [],
    milestone,
    parent,
    deciding,
    reviewed,
    accepted,
    sprint,
    text,
    since,
  } = filter;
  const conditions = [sql`i.deleted_at is null`, projectVisibleTo(actor, sql`i.project`)];
  if (project !== undefined) conditions.push(sql`i.project = ${project}`);
  if (projects) conditions.push(sql`i.project in ${among(projects)}`);
  for (const label of labels)
    conditions.push(
      sql`exists (select 1 from issue_labels l where l.issue_id = i.id and l.label = ${label} collate nocase)`,
    );
  if (milestone === null) conditions.push(sql`i.milestone is null`);
  else if (milestone !== undefined)
    conditions.push(sql`i.milestone in (select id from issue_milestones where name = ${milestone} collate nocase)`);
  if (parent !== undefined) conditions.push(sql`i.parent = ${parent}`);
  if (deciding) conditions.push(sql`i.decision_at is not null`);
  if (reviewed) conditions.push(sql`i.reviewed_at is not null`);
  else if (reviewed === false) conditions.push(sql`i.reviewed_at is null and i.state in ${NOT_BEGUN}`);
  if (accepted) conditions.push(sql`i.accepted_at is not null`);
  if (sprint === null) conditions.push(FREE);
  else if (sprint !== undefined) conditions.push(sql`i.sprint = ${sprint}`);
  if (since) conditions.push(sql`i.updated_at >= ${since}`);
  if (text) conditions.push(saysAll(actor, text));
  return joined(conditions, " and ");
}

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
