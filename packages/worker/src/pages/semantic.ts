/**
 * Search by meaning. A page's title and text are cut into passages, Workers AI turns each into a
 * vector (bge-m3: multilingual, 1,024 numbers), and a Vectorize index keeps them under
 * "<page id>:<n>". A query is embedded the same way and its nearest passages name pages;
 * search.ts merges those with the pages that have the words.
 *
 * Everything here is optional: without the AI and VECTORS bindings, or when Workers AI refuses
 * (the free plan's daily allowance is used up), search answers from words alone.
 */
import { semanticEnv } from "../core/env.ts";
import { all, among, batch, first, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";

const EMBED_MODEL = "@cf/baai/bge-m3";
/** A passage is about this long; a page keeps at most this many (about 12,800 characters). */
const CHUNK_CHARS = 800;
const MAX_CHUNKS = 16;
/** Nearest passages scoring below this are not related enough to show. */
const MIN_SCORE = 0.5;
/** Pages embedded in one go: each takes a few calls, and a request may make only so many. */
export const INDEX_BATCH = 10;
/**
 * As many passages as Vectorize gives without their metadata. Of a long page many are close, and leave no room for another.
 * It has no way to ask for more, and does not know who sees a page: those that the reader does not see take up room too.
 */
const MOST_MATCHES = 100;
/** Vectors forgotten in one call. */
const FORGET_BATCH = 100;

/** The parts of the AI and Vectorize bindings used here, so tests can stand in for them. */
export interface Embedder {
  run(model: string, input: { text: string[] }): Promise<unknown>;
}
export interface VectorStore {
  upsert(vectors: { id: string; values: number[] }[]): Promise<unknown>;
  deleteByIds(ids: string[]): Promise<unknown>;
  query(
    vector: number[],
    options: { topK: number; returnMetadata?: "none" },
  ): Promise<{ matches: { id: string; score: number }[] }>;
}
export interface SemanticEnv {
  DB: D1Database;
  AI?: Embedder;
  VECTORS?: VectorStore;
}

export const semanticOn = (env: SemanticEnv): env is Required<SemanticEnv> => !!env.AI && !!env.VECTORS;

/** The passages of a page: its lines packed up to CHUNK_CHARS, a long line cut where a sentence ends. */
export function chunksOf(text: string): string[] {
  const pieces: string[] = [];
  for (const line of text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)) {
    let rest = line;
    while (rest.length > CHUNK_CHARS) {
      const window = rest.slice(0, CHUNK_CHARS);
      const cut = Math.max(
        window.lastIndexOf("。"),
        window.lastIndexOf(". "),
        window.lastIndexOf("　"),
        window.lastIndexOf(" "),
      );
      const at = cut > CHUNK_CHARS / 2 ? cut + 1 : CHUNK_CHARS;
      pieces.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) pieces.push(rest);
  }
  const out: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (current && current.length + 1 + piece.length > CHUNK_CHARS) {
      out.push(current);
      if (out.length === MAX_CHUNKS) return out;
      current = piece;
    } else {
      current = current ? `${current}\n${piece}` : piece;
    }
  }
  if (current) out.push(current);
  return out.slice(0, MAX_CHUNKS);
}

function vectorsOf(output: unknown): number[][] {
  const data = (output as { data?: unknown }).data;
  if (!Array.isArray(data) || !data.every((v) => Array.isArray(v)))
    throw new Error("Workers AI returned no embeddings");
  return data as number[][];
}

/** What the index calls a page's passages, from the one numbered `from` to the one before `to`. */
const vectorIds = (page: string, from: number, to: number): string[] =>
  Array.from({ length: to - from }, (_, n) => `${page}:${from + n}`);

/**
 * Embeds a page's current title and text into the index, and forgets passages it no longer has.
 * Returns false when there is nothing to do (no such page, or it is up to date).
 */
export async function indexPage({ DB, AI, VECTORS }: Required<SemanticEnv>, id: string): Promise<boolean> {
  const page = await first<{
    title: string;
    current_version: number;
    body: string;
    indexed: number | null;
    had: number;
  }>(
    DB,
    sql`select a.title, a.current_version, coalesce(t.body, '') as body, v.version as indexed, coalesce(v.chunks, 0) as had
      from artifacts a left join page_text t on t.id = a.id left join page_vectors v on v.artifact_id = a.id
      where a.id = ${id} and a.deleted_at is null`,
  );
  if (!page || page.indexed === page.current_version) return false;
  const chunks = chunksOf(`${page.title}\n${page.body}`);
  if (chunks.length === 0) chunks.push(page.title);
  const vectors = vectorsOf(await AI.run(EMBED_MODEL, { text: chunks }));
  await VECTORS.upsert(vectors.map((values, n) => ({ id: `${id}:${n}`, values })));
  if (page.had > chunks.length) await VECTORS.deleteByIds(vectorIds(id, chunks.length, page.had));
  await batch(DB, [
    sql`delete from page_chunks where artifact_id = ${id}`,
    ...chunks.map((text, n) => sql`insert into page_chunks (artifact_id, n, text) values (${id}, ${n}, ${text})`),
    sql`insert into page_vectors (artifact_id, version, chunks, indexed_at)
      values (${id}, ${page.current_version}, ${chunks.length}, ${new Date().toISOString()})
      on conflict (artifact_id) do update
        set version = excluded.version, chunks = excluded.chunks, indexed_at = excluded.indexed_at`,
  ]);
  return true;
}

/** Embeds a page when the request that changed it has been answered. */
export function indexLater(work: Work, id: string): void {
  const env = semanticEnv(work.env);
  if (semanticOn(env)) work.later(`semantic index of ${id}`, () => indexPage(env, id));
}

/** The pages whose vectors are missing or older than their current version: how many, and the newest `limit` of them. */
export async function pendingPages(
  db: D1Database,
  limit: number,
): Promise<{ ids: string[]; left: number; total: number }> {
  const pages = sql`artifacts a left join page_vectors v on v.artifact_id = a.id`;
  const pending = sql`v.version is not a.current_version`;
  const counts = await first<{ left: number; total: number }>(
    db,
    sql`select count(*) as total, count(*) filter (where ${pending}) as left
      from ${pages} where a.deleted_at is null`,
  );
  // The settings page asks only how many.
  const next = limit
    ? await all<{ id: string }>(
        db,
        sql`select a.id from ${pages} where a.deleted_at is null and ${pending}
          order by a.updated_at desc limit ${limit}`,
      )
    : [];
  return { ids: next.map(({ id }) => id), left: counts!.left, total: counts!.total };
}

/** Embeds up to INDEX_BATCH pending pages; how many it did and how many are still waiting. */
export async function indexPending(
  env: Required<SemanticEnv>,
): Promise<{ indexed: number; left: number; total: number }> {
  const { ids, left, total } = await pendingPages(env.DB, INDEX_BATCH);
  let indexed = 0;
  for (const id of ids) if (await indexPage(env, id)) indexed++;
  return { indexed, left: Math.max(0, left - indexed), total };
}

/** Forgets the vectors of pages that are gone for good: those of today, and any that could not be forgotten before. */
export async function forgetGonePages({ DB, VECTORS }: SemanticEnv): Promise<void> {
  const gone = await all<{ id: string; chunks: number }>(
    DB,
    sql`select artifact_id as id, chunks from page_vectors where artifact_id not in (select id from artifacts)`,
  );
  if (gone.length === 0) return;
  const vectors = gone.flatMap(({ id, chunks }) => vectorIds(id, 0, chunks));
  if (VECTORS)
    for (let k = 0; k < vectors.length; k += FORGET_BATCH)
      await VECTORS.deleteByIds(vectors.slice(k, k + FORGET_BATCH));
  const ids = among(gone.map(({ id }) => id));
  await batch(DB, [
    sql`delete from page_chunks where artifact_id in ${ids}`,
    sql`delete from page_vectors where artifact_id in ${ids}`,
  ]);
}

/** A passage by its page and its place there. */
export interface Passage {
  id: string;
  n: number;
}

/** The passages that say something close to the query, the best of each page, the closest first. */
export async function nearestPassages(env: SemanticEnv, query: string): Promise<Passage[]> {
  if (!query.trim() || !semanticOn(env)) return [];
  try {
    const [vector] = vectorsOf(await env.AI.run(EMBED_MODEL, { text: [query.trim().slice(0, 500)] }));
    const { matches } = await env.VECTORS.query(vector!, { topK: MOST_MATCHES, returnMetadata: "none" });
    const best = new Map<string, Passage>();
    for (const match of matches) {
      const [id, n] = match.id.split(":");
      if (id && match.score >= MIN_SCORE && !best.has(id)) best.set(id, { id, n: Number(n) });
    }
    return [...best.values()];
  } catch (e) {
    console.log("semantic search", String(e));
    return [];
  }
}
