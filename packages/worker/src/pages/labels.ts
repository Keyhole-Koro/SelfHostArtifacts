import { MAX_LABELS } from "@artifact/shared";
import { all, among, batch, type Sql, sql, statement } from "../core/sql.ts";
import { purged } from "./trash.ts";

/** The pages `a` of a query have all of these labels. */
export const withLabels = (labels: readonly string[]): Sql =>
  labels.length === 0
    ? sql`true`
    : sql`a.id in (select artifact_id from labels where label in ${among(labels)}
        group by artifact_id having count(*) = ${labels.length})`;

/** Labels of each of these pages. */
export async function labelsOf(db: D1Database, ids: string[]): Promise<Map<string, string[]>> {
  const labels = new Map<string, string[]>();
  if (ids.length === 0) return labels;
  const rows = await all<{ page: string; label: string }>(
    db,
    sql`select artifact_id as page, label from labels where artifact_id in ${among(ids)} order by label`,
  );
  for (const { page, label } of rows) labels.set(page, [...(labels.get(page) ?? []), label]);
  return labels;
}

const setTo = (id: string, labels: string[]): Sql[] => [
  sql`delete from labels where artifact_id = ${id}`,
  sql`insert into labels (artifact_id, label) select ${id}, value from ${among([...new Set(labels)])}`,
];

/** The page has these labels from now on, and no other. */
export const setLabelsStatements = (db: D1Database, id: string, labels: string[]): D1PreparedStatement[] =>
  setTo(id, labels).map((query) => statement(db, query));

/** Adds and removes labels on a page, keeping at most MAX_LABELS. Returns the page's labels. */
export async function changeLabels(
  db: D1Database,
  id: string,
  { set, add = [], remove = [] }: { set?: string[]; add?: string[]; remove?: string[] },
): Promise<string[]> {
  const now = set ?? (await labelsOf(db, [id])).get(id) ?? [];
  const labels = [...new Set([...now, ...add])].filter((label) => !remove.includes(label)).slice(0, MAX_LABELS);
  await batch(db, setTo(id, labels));
  return labels.sort();
}

/** Pages emptied from the trash lose their labels. */
export const purgeLabelStatements = (db: D1Database, cutoff: string): D1PreparedStatement[] => [
  statement(db, sql`delete from labels where artifact_id in ${purged(cutoff)}`),
];
