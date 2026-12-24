/** test/issue-limits.test.ts on the real D1, since only that tells how many rows a query reads. */
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "@artifact/testing";
import { createTestHarness } from "wrangler";
import { env } from "../test/support/runtime.ts";

const HOME = join(import.meta.dirname, "..");
const DB = { binding: "DB", database_name: "limits", database_id: "limits", migrations_dir: join(HOME, "migrations") };
const server = createTestHarness({
  workers: [
    {
      config: {
        name: "limits",
        main: join(HOME, "runtime/queries.ts"),
        compatibility_date: "2026-10-01",
        d1_databases: [DB],
      },
    },
  ],
});

interface Query {
  sql: string;
  values: unknown[];
}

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

await import("../test/issue-limits.test.ts");

describe("the real D1", () => {
  it("tells how many rows it reads", async () => {
    const { results, meta } = await env.DB.prepare("select id from issues").all();
    expect(results.length).toBeGreaterThan(60);
    expect(meta.rows_read).toBeGreaterThanOrEqual(results.length);
  });
});
