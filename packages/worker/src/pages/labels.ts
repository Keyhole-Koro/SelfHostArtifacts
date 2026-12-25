import { MAX_LABELS } from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import { all, among, batch, type Sql, sql } from "../core/sql.ts";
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

/** The page has these labels from now on, and no other. */
export const setLabels = (id: string, labels: string[]): Sql[] => [
  sql`delete from labels where artifact_id = ${id}`,
  sql`insert into labels (artifact_id, label) select ${id}, value from ${among([...new Set(labels)])}`,
];

/**
 * Gives a page these labels (`set`), or adds some to those it has, and removes some. Says which it has then. Only what is
 * named here changes, so that a label which somebody else adds at the same moment stays.
 */
export async function changeLabels(
  db: D1Database,
  id: string,
  { set, add = [], remove = [] }: { set?: string[]; add?: string[]; remove?: string[] },
): Promise<string[]> {
  const has = await labelsOfPage(db, id);
  const on = [...(set ?? []), ...add].filter((label) => !remove.includes(label));
  const count = new Set([...(set ? [] : has.filter((label) => !remove.includes(label))), ...on]).size;
  if (count > MAX_LABELS && count > has.length)
    throw new Refusal(
      400,
      "too_many_labels",
      `A page has at most ${MAX_LABELS} labels. With these it would have ${count}.`,
    );
  await batch(db, [
    sql`delete from labels where artifact_id = ${id}
      and ${set ? sql`label not in ${among(on)}` : sql`label in ${among(remove)}`}`,
    sql`insert or ignore into labels (artifact_id, label) select ${id}, value from ${among(on)}`,
  ]);
  return labelsOfPage(db, id);
}

const labelsOfPage = async (db: D1Database, id: string) => (await labelsOf(db, [id])).get(id) ?? [];

/** Pages emptied from the trash lose their labels. */
export const purgeLabels = (cutoff: string): Sql[] => [sql`delete from labels where artifact_id in ${purged(cutoff)}`];
