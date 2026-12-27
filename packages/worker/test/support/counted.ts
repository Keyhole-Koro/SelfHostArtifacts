/** What requests ask of the database: Cloudflare's free plan counts how often, and how many rows are read. */

export interface Spent {
  /** Queries, where a batch counts as one. */
  asked: number;
  /** Rows. Only the real D1 tells (runtime/real-d1.ts). */
  read: number;
}

/** The database, with what is asked of it. */
export function counted(db: D1Database): { db: D1Database; spent: Spent } {
  const spent = { asked: 0, read: 0 };
  const note = <R extends D1Result>(result: R): R => {
    spent.read += result.meta.rows_read ?? 0;
    return result;
  };
  const inner = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const run = async () => {
      spent.asked++;
      return note(await statement.all<Record<string, unknown>>());
    };
    const outer = {
      bind: (...values: unknown[]) => wrap(statement.bind(...values)),
      all: run,
      run,
      first: async (column?: string) => {
        const row = (await run()).results[0];
        return row === undefined ? null : column === undefined ? row : row[column];
      },
    } as unknown as D1PreparedStatement;
    inner.set(outer, statement);
    return outer;
  };
  const batch = async (statements: D1PreparedStatement[]) => {
    spent.asked++;
    return (await db.batch(statements.map((statement) => inner.get(statement)!))).map(note);
  };
  return { db: { prepare: (sql: string) => wrap(db.prepare(sql)), batch } as unknown as D1Database, spent };
}
