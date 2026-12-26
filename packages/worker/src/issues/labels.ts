/** Labels of issues. A project spells each of them in one way. */
import { type IssueUpdate, MAX_ISSUE_LABELS } from "@rolltop/shared";
import { Refusal } from "../core/refusal.ts";
import { all, type Sql, sql } from "../core/sql.ts";
import { type Change, tell } from "./writing.ts";

export const addLabel = (issueId: string, label: string): Sql =>
  sql`insert or ignore into issue_labels (issue_id, label) values (${issueId}, ${label})`;

/** The latest issues of a project tell which labels are in use there. To count all of them costs more than it tells. */
const LATEST = 300;

export interface UsedLabel {
  label: string;
}

/** Labels to choose from, the most used first. */
export const labelsInUse = (project: string): Sql<UsedLabel> =>
  sql`select label from issue_labels
      where issue_id in (select id from issues where project = ${project} order by number desc limit ${LATEST})
    group by label order by count(*) desc, label limit 40`;

/** The labels as the project already spells them: "bug" becomes "Bug" where there is one. */
export async function spelled(db: D1Database, project: string, labels: string[]): Promise<string[]> {
  if (!labels.length) return [];
  const known = await all<{ label: string }>(
    db,
    sql`select l.label, count(*) as n from issue_labels l join issues i on i.id = l.issue_id
      where i.project = ${project} group by l.label order by n desc`,
  );
  const spellings = new Map<string, string>();
  for (const label of labels) {
    const lower = label.toLowerCase();
    if (!spellings.has(lower))
      spellings.set(lower, known.find((one) => one.label.toLowerCase() === lower)?.label ?? label);
  }
  return [...spellings.values()];
}

export async function changeLabels(db: D1Database, change: Change, update: IssueUpdate): Promise<void> {
  const { issue, statements } = change;
  const { labels, add_labels, remove_labels } = update;
  if (!labels && !add_labels && !remove_labels) return;
  const rows = await all<{ label: string }>(db, sql`select label from issue_labels where issue_id = ${issue.id}`);
  const has = rows.map((row) => row.label);
  const off = new Set(remove_labels?.map((label) => label.toLowerCase()));
  const named = await spelled(db, issue.project, [...(labels ?? has), ...(add_labels ?? [])]);
  const want = named.filter((label) => !off.has(label.toLowerCase()));
  if (want.length > MAX_ISSUE_LABELS && want.length > has.length)
    throw new Refusal(400, "too_many_labels", `An issue has at most ${MAX_ISSUE_LABELS} labels.`);
  const added = want.filter((label) => !has.includes(label));
  const removed = has.filter((label) => !want.includes(label));
  if (!added.length && !removed.length) return;
  statements.push(
    ...removed.map((label) => sql`delete from issue_labels where issue_id = ${issue.id} and label = ${label}`),
    ...added.map((label) => addLabel(issue.id, label)),
  );
  tell(change, "labels", { added, removed });
}
