/**
 * Search over pages, by words, labels and meaning, and the links between pages. The index of both describes the
 * current version: publishing replaces it. Pages in the trash stay in it until they are purged, and every query leaves
 * them out.
 */

import { labelSchema } from "@rolltop/shared";
import { visibleTo } from "../access/access.ts";
import { all, among, joined, type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader } from "../core/work.ts";
import { withLabels } from "./labels.ts";
import { nearestPassages, type Passage, type SemanticEnv } from "./semantic.ts";
import { purged } from "./trash.ts";

// --- The index ---

/** Makes the index describe a page's current version. `text` undefined keeps the old text. */
export function indexText(
  id: string,
  { title, description, text }: { title: string; description: string | null; text?: string },
): Sql[] {
  const add = (body: Sql) =>
    sql`insert into page_text (id, title, description, body) select ${id}, ${title}, ${description ?? ""}, ${body}`;
  if (text !== undefined) return [sql`delete from page_text where id = ${id}`, add(sql`${text}`)];
  return [
    add(sql`coalesce((select body from page_text where id = ${id}), '')`),
    sql`delete from page_text where id = ${id}
      and rowid != (select max(rowid) from page_text where id = ${id})`,
  ];
}

/** Makes these the page's links to other pages. `to` undefined keeps the old ones. */
export const setLinks = (from: string, to: string[] | undefined): Sql[] =>
  to === undefined
    ? []
    : [
        sql`delete from links where from_id = ${from}`,
        sql`insert or ignore into links (from_id, to_id)
          select ${from}, value from ${among(to)} where value != ${from}`,
      ];

/** Pages emptied from the trash are forgotten here. */
export const purgeIndex = (cutoff: string): Sql[] => [
  sql`delete from page_text where id in ${purged(cutoff)}`,
  sql`delete from page_chunks where artifact_id in ${purged(cutoff)}`,
  sql`delete from links where from_id in ${purged(cutoff)} or to_id in ${purged(cutoff)}`,
];

// --- Links ---

export interface LinkedPage {
  id: string;
  title: string;
  project: string | null;
}

/** The pages that link to this one. */
export const linkedFromQuery = ({ actor }: Pick<Reader, "actor">, id: string): Sql<LinkedPage> =>
  sql`select a.id, a.title, a.project from links l join artifacts a on a.id = l.from_id
    where l.to_id = ${id} and a.deleted_at is null and ${visibleTo(actor)} order by a.title`;

/** The pages that this one links to. */
export const linksToQuery = ({ actor }: Pick<Reader, "actor">, id: string): Sql<LinkedPage> =>
  sql`select a.id, a.title, a.project from links l join artifacts a on a.id = l.to_id
    where l.from_id = ${id} and a.deleted_at is null and ${visibleTo(actor)} order by a.title`;

export const linkedFrom = (reader: Reader, id: string) => all(reader.db, linkedFromQuery(reader, id));
export const linksTo = (reader: Reader, id: string) => all(reader.db, linksToQuery(reader, id));

// --- Search ---

export interface SearchHit {
  id: string;
  title: string;
  project: string | null;
  updated_at: string;
  /** Text around the match, with each match between MARK_START and MARK_END. */
  snippet: string;
}

const HIT = sql`a.id, a.title, a.project, a.updated_at`;

export const MARK_START = "\u0001";
export const MARK_END = "\u0002";

export interface HybridHit extends SearchHit {
  /** words: found by the word search; meaning: only by meaning; both. */
  match: "words" | "meaning" | "both";
}

/** The search of people and agents: `label:x` in it narrows it to pages with that label (alone, it lists them). */
export async function search(env: SemanticEnv, who: Actor, query: string, limit: number): Promise<HybridHit[]> {
  const { labels, rest } = splitLabels(query);
  if (rest || labels.length === 0) return hybridSearch(env, who, rest, { labels, limit });
  const pages = await all<SearchHit>(
    env.DB,
    sql`select ${HIT}, coalesce(a.description, '') as snippet from artifacts a
      where a.deleted_at is null and ${withLabels(labels)} and ${visibleTo(who)}
      order by a.updated_at desc limit ${limit}`,
  );
  return pages.map((page) => ({ ...page, match: "words" }));
}

/** `label:x` words in a search are labels a page must have; the rest is searched as usual. */
export function splitLabels(query: string): { labels: string[]; rest: string } {
  const labels = new Set<string>();
  const rest = query
    .replace(/(^|\s)label:(\S+)/giu, (_, space: string, word: string) => {
      const label = labelSchema.safeParse(word);
      if (label.success) labels.add(label.data);
      return space;
    })
    .replace(/\s+/g, " ")
    .trim();
  return { labels: [...labels], rest };
}

/**
 * The word search and the search by meaning, merged by reciprocal rank: a page high in either
 * list ranks high, and one in both ranks higher.
 */
export async function hybridSearch(
  env: SemanticEnv,
  who: Actor,
  query: string,
  { labels = [], limit = 50 }: { labels?: readonly string[]; limit?: number } = {},
): Promise<HybridHit[]> {
  const reader = { db: env.DB, actor: who };
  const worded = await searchPages(reader, query, { labels, limit });
  const meant = await nearestPassages(env, query);
  const score = new Map<string, number>();
  for (const list of [worded, meant])
    list.forEach(({ id }, rank) => score.set(id, (score.get(id) ?? 0) + 1 / (60 + rank)));
  const inWords = new Set(worded.map(({ id }) => id));
  const inMeaning = new Set(meant.map(({ id }) => id));
  const others = await pagesOfPassages(
    reader,
    meant.filter(({ id }) => !inWords.has(id)),
    labels,
  );
  const hits: HybridHit[] = [
    ...worded.map((hit) => ({ ...hit, match: inMeaning.has(hit.id) ? ("both" as const) : ("words" as const) })),
    ...others.map((hit) => ({ ...hit, match: "meaning" as const })),
  ];
  return hits.sort((a, b) => score.get(b.id)! - score.get(a.id)!).slice(0, limit);
}

/** The pages of these passages, each with its passage as the excerpt. */
async function pagesOfPassages(
  { db, actor }: Reader,
  passages: Passage[],
  labels: readonly string[],
): Promise<SearchHit[]> {
  if (passages.length === 0) return [];
  return all(
    db,
    sql`select ${HIT}, coalesce(substr(c.text, 1, 200), '') as snippet
      from json_each(${JSON.stringify(passages)}) p join artifacts a on a.id = p.value ->> 'id'
      left join page_chunks c on c.artifact_id = a.id and c.n = p.value ->> 'n'
      where a.deleted_at is null and ${withLabels(labels)} and ${visibleTo(actor)}`,
  );
}

/** The words that somebody looks for. A null character would end a query of the index in the middle of a word. */
export const wordsOf = (query = ""): string[] => query.replaceAll("\0", " ").split(/\s+/).filter(Boolean).slice(0, 8);

/**
 * Pages whose title, description or text has every word of `query` (in any order). A word under 3
 * characters cannot use the trigram index, so a query with one is answered by a slower scan.
 */
export async function searchPages(
  { db, actor }: Reader,
  query: string,
  { labels = [], limit = 50 }: { labels?: readonly string[]; limit?: number } = {},
): Promise<SearchHit[]> {
  const words = wordsOf(query);
  if (words.length === 0) return [];
  const wanted = sql`a.deleted_at is null and ${withLabels(labels)} and ${visibleTo(actor)}`;
  if (words.every((word) => [...word].length >= 3)) {
    const match = words.map((word) => `"${word.replaceAll('"', '""')}"`).join(" ");
    return all(
      db,
      sql`select ${HIT}, snippet(page_text, -1, ${MARK_START}, ${MARK_END}, '…', 64) as snippet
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
      (word) => sql`(instr(lower(p.title), lower(${word})) or instr(lower(p.description), lower(${word}))
        or instr(lower(p.body), lower(${word})))`,
    )
    .reduce((before, word) => sql`${before} and ${word}`);
  const from = sql`max(instr(lower(p.body), lower(${words[0]!})) - 60, 1)`;
  const hits = await all<SearchHit>(
    db,
    sql`select ${HIT}, iif(${from} > 1, '…', '') || substr(p.body, ${from}, 160) as snippet
      from page_text p cross join artifacts a on a.id = p.id
      where ${everyWord} and ${wanted}
      order by a.updated_at desc limit ${limit}`,
  );
  return hits.map((hit) => ({ ...hit, snippet: markAll(hit.snippet, words) }));
}

/**
 * That the title or the description of a page `a` has a word. The index knows the capitals of every alphabet, but it has
 * the pages of all projects, and each of its hits is read. lower() knows those from A to Z. So a word with other letters is
 * looked for as it is, in small letters, with a capital in front, and in capitals.
 */
export function namedWith(word: string): Sql {
  const small = word.toLowerCase();
  const ways = [word, small, small.charAt(0).toUpperCase() + small.slice(1), word.toUpperCase()];
  const lowered = new Set(ways.map((way) => way.replace(/[A-Z]/g, (letter) => letter.toLowerCase())));
  const text = sql`lower(a.title || ' ' || coalesce(a.description, ''))`;
  const says = [...lowered].map((way) => sql`instr(${text}, ${way})`);
  return sql`(${joined(says, " or ")})`;
}

/** How many pages are offered to whoever writes the name of one. */
const OFFERED = 8;

export interface OfferedPage {
  id: string;
  title: string;
  project: string | null;
}

/**
 * The pages that somebody can mean who writes a link in the text of `from`: by the words of their names, those of the same
 * project first, and those that changed last before the others. `toShow`: only those that one page can show inside another.
 */
export function offerPages(
  { db, actor }: Reader,
  from: { id: string; project: string | null },
  { query, toShow }: { query: string; toShow: boolean },
): Promise<OfferedPage[]> {
  const inMarkdown = sql`exists (select 1 from versions v
    where v.artifact_id = a.id and v.version = a.current_version and v.entry like '%.md')`;
  const named = [...wordsOf(query).map(namedWith), ...(toShow ? [inMarkdown] : []), visibleTo(actor)];
  const some = (where: Sql) => sql<OfferedPage>`select * from (select a.id, a.title, a.project from artifacts a
    where a.deleted_at is null and ${where} and a.id != ${from.id} and ${joined(named, " and ")}
    order by a.updated_at desc limit ${OFFERED})`;
  const near = some(sql`a.project is ${from.project}`);
  const elsewhere = some(sql`a.project is not ${from.project}`);
  return all(db, toShow ? near : sql`${near} union all ${elsewhere} limit ${OFFERED}`);
}

const inPattern = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `text` with these words marked, in capitals or not. One that is a part of another one is marked in it once more. */
export const markAll = (text: string, words: readonly string[]): string =>
  words.reduce(
    (marked, word) => marked.replace(new RegExp(inPattern(word), "gi"), (match) => `${MARK_START}${match}${MARK_END}`),
    text,
  );

/** So often a text is looked at for a place that shows. */
const PLACES = 200;

/**
 * An excerpt of `text` around the first of these words that `shows` in it, with the words marked. A text has its words
 * as they were written, and what is written is not all read: the address of a link is not. None if no place shows.
 */
export function excerptAt(
  text: string,
  words: readonly string[],
  shows: (excerpt: string) => boolean,
): string | undefined {
  if (words.length === 0) return undefined;
  let places = 0;
  for (const { index } of text.matchAll(new RegExp(words.map(inPattern).join("|"), "gi"))) {
    if (places++ === PLACES) break;
    const before = Math.max(0, index - 60);
    // Not from the middle of a sign that takes two places. And 160 signs, as the index cuts them.
    const from = /[\udc00-\udfff]/.test(text.charAt(before)) ? before + 1 : before;
    const cut = [...text.slice(from, from + 320)].slice(0, 160).join("");
    const excerpt = markAll(`${from > 0 ? "…" : ""}${cut}`, words);
    if (shows(excerpt)) return excerpt;
  }
  return undefined;
}
