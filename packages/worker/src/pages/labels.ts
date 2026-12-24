/** Labels on pages. Setting a page's labels replaces them all. */
import { labelSchema, MAX_LABELS } from "@artifact/shared";
import { visibleTo } from "../access/access.ts";
import { IDS } from "../core/ids.ts";
import { all, among, type Sql, sql } from "../core/sql.ts";
import type { Actor } from "../core/work.ts";
import type { SearchHit } from "./search.ts";
import { type HybridHit, hybridSearch, type SemanticEnv } from "./semantic.ts";

/** The pages `a` of a query have all of these labels. */
export const withLabels = (labels: readonly string[]): Sql =>
  labels.length === 0
    ? sql`true`
    : sql`a.id in (select artifact_id from labels where label in ${among(labels)}
        group by artifact_id having count(*) = ${labels.length})`;

export function setLabelsStatements(db: D1Database, id: string, labels: string[]): D1PreparedStatement[] {
  return [
    db.prepare("delete from labels where artifact_id = ?").bind(id),
    ...[...new Set(labels)].map((l) => db.prepare("insert into labels (artifact_id, label) values (?, ?)").bind(id, l)),
  ];
}

/** Labels of each of these pages. */
export async function labelsOf(db: D1Database, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (ids.length === 0) return out;
  const { results } = await db
    .prepare(`select artifact_id, label from labels where artifact_id in ${IDS} order by label`)
    .bind(JSON.stringify(ids))
    .all<{ artifact_id: string; label: string }>();
  for (const r of results) {
    if (!out.has(r.artifact_id)) out.set(r.artifact_id, []);
    out.get(r.artifact_id)!.push(r.label);
  }
  return out;
}

/** Pages emptied from the trash lose their labels. */
export function purgeLabelStatements(db: D1Database, cutoff: string): D1PreparedStatement[] {
  return [
    db
      .prepare(
        "delete from labels where artifact_id in (select id from artifacts where deleted_at is not null and deleted_at <= ?)",
      )
      .bind(cutoff),
  ];
}

/** Adds and removes labels on a page, keeping at most MAX_LABELS. Returns the page's labels. */
export async function changeLabels(
  db: D1Database,
  id: string,
  change: { set?: string[]; add?: string[]; remove?: string[] },
): Promise<string[]> {
  const now = (await labelsOf(db, [id])).get(id) ?? [];
  const removed = new Set(change.remove ?? []);
  const next = [...new Set([...(change.set ?? now), ...(change.add ?? [])])]
    .filter((l) => !removed.has(l))
    .slice(0, MAX_LABELS);
  await db.batch(setLabelsStatements(db, id, next));
  return next.sort();
}

/** `label:x` words in a search are labels a page must have; the rest is searched as usual. */
export function splitLabels(q: string): { labels: string[]; rest: string } {
  const labels: string[] = [];
  const rest = q
    .replace(/(^|\s)label:(\S+)/giu, (_m, space: string, l: string) => {
      const parsed = labelSchema.safeParse(l);
      if (parsed.success) labels.push(parsed.data);
      return space;
    })
    .replace(/\s+/g, " ")
    .trim();
  return { labels: [...new Set(labels)], rest };
}

/** The search, with `label:x` words narrowing it to pages with those labels (alone, they list the pages). */
export async function labeledSearch(env: SemanticEnv, who: Actor, q: string, limit: number): Promise<HybridHit[]> {
  const { labels, rest } = splitLabels(q);
  if (rest || labels.length === 0) return hybridSearch(env, who, rest, { labels, limit });
  const pages = await all<SearchHit>(
    env.DB,
    sql`select a.id, a.title, a.description, a.project, a.updated_at, coalesce(a.description, '') as snippet
      from artifacts a where a.deleted_at is null and ${withLabels(labels)} and ${visibleTo(who)}
      order by a.updated_at desc limit ${limit}`,
  );
  return pages.map((page) => ({ ...page, match: "words" as const }));
}
