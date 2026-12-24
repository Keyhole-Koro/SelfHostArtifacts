/**
 * Search over pages' titles, descriptions and text, and the links between pages. Both describe
 * the current version: publishing replaces them. Pages in the trash stay indexed until they are
 * purged, and every query leaves them out.
 */

import { visibleTo } from "../access/access.ts";
import { all, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { withLabels } from "./labels.ts";

/** Statements that make the index describe a page's current version. `text` undefined keeps the old text. */
export function indexStatements(
  db: D1Database,
  id: string,
  page: { title: string; description: string | null; text?: string },
): D1PreparedStatement[] {
  if (page.text === undefined) {
    return [
      db
        .prepare(
          `insert into page_text (id, title, description, body)
           select ?, ?, ?, coalesce((select body from page_text where id = ?), '')`,
        )
        .bind(id, page.title, page.description ?? "", id),
      db
        .prepare("delete from page_text where id = ? and rowid != (select max(rowid) from page_text where id = ?)")
        .bind(id, id),
    ];
  }
  return [
    db.prepare("delete from page_text where id = ?").bind(id),
    db
      .prepare("insert into page_text (id, title, description, body) values (?, ?, ?, ?)")
      .bind(id, page.title, page.description ?? "", page.text),
  ];
}

export function linkStatements(db: D1Database, from: string, to: string[] | undefined): D1PreparedStatement[] {
  if (to === undefined) return [];
  return [
    db.prepare("delete from links where from_id = ?").bind(from),
    ...[...new Set(to)]
      .filter((t) => t !== from)
      .map((t) => db.prepare("insert or ignore into links (from_id, to_id) values (?, ?)").bind(from, t)),
  ];
}

export interface LinkedPage {
  id: string;
  title: string;
  project: string | null;
}

/** The pages that link to this one. */
export const linkedFrom = ({ db, actor }: Reader, id: string) =>
  all<LinkedPage>(
    db,
    sql`select a.id, a.title, a.project from links l join artifacts a on a.id = l.from_id
      where l.to_id = ${id} and a.deleted_at is null and ${visibleTo(actor)} order by a.title`,
  );

/** The pages that this one links to. */
export const linksTo = ({ db, actor }: Reader, id: string) =>
  all<LinkedPage>(
    db,
    sql`select a.id, a.title, a.project from links l join artifacts a on a.id = l.to_id
      where l.from_id = ${id} and a.deleted_at is null and ${visibleTo(actor)} order by a.title`,
  );

export interface SearchHit {
  id: string;
  title: string;
  description: string | null;
  project: string | null;
  updated_at: string;
  /** Text around the match, with each match between \u0001 and \u0002. */
  snippet: string;
}

export const MARK_START = "\u0001";
export const MARK_END = "\u0002";

/**
 * Pages whose title, description or text has every word of `query` (in any order). A word under 3
 * characters cannot use the trigram index, so a query with one is answered by a slower scan.
 */
export async function searchPages(
  { db, actor }: Reader,
  query: string,
  { labels = [], limit = 50 }: { labels?: readonly string[]; limit?: number } = {},
): Promise<SearchHit[]> {
  const words = query.trim().split(/\s+/).filter(Boolean).slice(0, 8);
  if (words.length === 0) return [];
  const wanted = sql`a.deleted_at is null and ${withLabels(labels)} and ${visibleTo(actor)}`;
  if (words.every((w) => [...w].length >= 3)) {
    const match = words.map((w) => `"${w.replace(/"/g, '""')}"`).join(" ");
    return all<SearchHit>(
      db,
      sql`select a.id, a.title, a.description, a.project, a.updated_at,
          snippet(page_text, -1, ${MARK_START}, ${MARK_END}, '…', 24) as snippet
        from page_text join artifacts a on a.id = page_text.id
        where page_text match ${match} and ${wanted}
        order by bm25(page_text, 0, 10, 4, 1) limit ${limit}`,
    );
  }
  // Short words: every word somewhere in the title, description or text. Not with LIKE: its patterns are at most
  // 50 bytes in D1, and the words beside a short one can be longer. Like LIKE, lower() folds ASCII letters only.
  // "cross" keeps the texts outside: with the pages there, SQLite reads every text again for each page.
  const everyWord = words
    .map(
      (w) => sql`(instr(lower(p.title), lower(${w})) or instr(lower(p.description), lower(${w}))
        or instr(lower(p.body), lower(${w})))`,
    )
    .reduce((before, word) => sql`${before} and ${word}`);
  const hits = await all<SearchHit>(
    db,
    sql`select a.id, a.title, a.description, a.project, a.updated_at,
        substr(p.body, max(instr(p.body, ${words[0]!}) - 60, 1), 160) as snippet
      from page_text p cross join artifacts a on a.id = p.id
      where ${everyWord} and ${wanted}
      order by a.updated_at desc limit ${limit}`,
  );
  return hits.map((hit) => ({ ...hit, snippet: markAll(hit.snippet ?? "", words) }));
}

function markAll(text: string, words: string[]): string {
  let out = text;
  for (const w of words) out = out.split(w).join(`${MARK_START}${w}${MARK_END}`);
  return out;
}

/** Statements that forget purged pages. */
export function purgeStatements(db: D1Database, cutoff: string): D1PreparedStatement[] {
  const purged = "select id from artifacts where deleted_at is not null and deleted_at <= ?";
  return [
    db.prepare(`delete from page_text where id in (${purged})`).bind(cutoff),
    db.prepare(`delete from page_chunks where artifact_id in (${purged})`).bind(cutoff),
    db.prepare(`delete from links where from_id in (${purged}) or to_id in (${purged})`).bind(cutoff, cutoff),
  ];
}
