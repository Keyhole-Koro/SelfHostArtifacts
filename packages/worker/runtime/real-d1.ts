import { join } from "node:path";
import { afterAll, beforeAll } from "@artifact/testing";
import { createTestHarness } from "wrangler";
import { env } from "../test/support/runtime.ts";

interface Query {
  sql: string;
  values: unknown[];
}

/**
 * From here on, `env.DB` is the real D1 with the tables of the site, empty at the start. Only that one tells how many
 * rows a query reads.
 */
export function useRealD1(): void {
  const server = createTestHarness({
    workers: [
      {
        config: {
          name: "queries",
          main: join(import.meta.dirname, "queries.ts"),
          compatibility_date: "2026-10-01",
          d1_databases: [
            {
              binding: "DB",
              database_name: "queries",
              database_id: "queries",
              migrations_dir: join(import.meta.dirname, "../migrations"),
            },
          ],
        },
      },
    ],
  });

  /** Sends queries as one request. The D1 that wrangler gives a test makes requests of every prepare() and bind(). */
  async function batch(queries: Query[]): Promise<D1Result<Record<string, unknown>>[]> {
    const answer = await server.fetch("/", { method: "POST", body: JSON.stringify(queries) });
    if (!answer.ok) throw new Error(await answer.text());
    return (await answer.json()) as D1Result<Record<string, unknown>>[];
  }

  function prepare(sql: string, values: unknown[] = []) {
    const all = async () => (await batch([{ sql, values }]))[0]!;
    const first = async () => (await all()).results[0] ?? null;
    return { sql, values, all, run: all, first, bind: (...bound: unknown[]) => prepare(sql, bound) };
  }

  beforeAll(async () => {
    await server.listen();
    await server.getWorker<{ DB: D1Database }>().applyD1Migrations("DB");
    env.DB = { prepare, batch } as unknown as D1Database;
  });
  afterAll(() => server.close());
}
