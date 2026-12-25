/**
 * SQL with its values in their places: sql`select * from secrets where id = ${id}`. A value is always bound, never
 * written into the text. Only another piece made with sql`…` becomes part of the text, and brings its own values:
 *
 *     const open = sql`finished_at is null and expires_at > ${now}`;
 *     await run(db, sql`update secrets set opened_at = ${now} where id = ${id} and ${open}`);
 */
export class Sql {
  readonly text: string;
  readonly values: readonly SqlValue[];

  constructor(text: string, values: readonly SqlValue[]) {
    this.text = text;
    this.values = values;
  }
}

export type SqlValue = string | number | null;

export function sql(texts: TemplateStringsArray, ...parts: (SqlValue | Sql)[]): Sql {
  let text = texts[0]!;
  const values: SqlValue[] = [];
  parts.forEach((part, i) => {
    if (part instanceof Sql) {
      text += part.text;
      values.push(...part.values);
    } else {
      text += "?";
      values.push(part);
    }
    text += texts[i + 1]!;
  });
  return new Sql(text, values);
}

/** Those of a list, as in `id in ${among(ids)}`: one value however long the list is, since D1 binds at most 100. */
export const among = (values: readonly SqlValue[]): Sql =>
  sql`(select value from json_each(${JSON.stringify(values)}))`;

/** Pieces as one, with `between` between them: joined(conditions, " and "). */
export const joined = (pieces: readonly Sql[], between: string): Sql =>
  new Sql(
    pieces.map((piece) => piece.text).join(between),
    pieces.flatMap((piece) => piece.values),
  );

const statement = (db: D1Database, query: Sql): D1PreparedStatement => db.prepare(query.text).bind(...query.values);

export async function all<Row>(db: D1Database, query: Sql): Promise<Row[]> {
  return (await statement(db, query).all<Row>()).results;
}

export async function first<Row>(db: D1Database, query: Sql): Promise<Row | undefined> {
  return (await statement(db, query).first<Row>()) ?? undefined;
}

/** How many rows it changed: 0 when what `where` asks for was no longer so. */
export async function run(db: D1Database, query: Sql): Promise<number> {
  return (await statement(db, query).run()).meta.changes ?? 0;
}

/** The rows of several questions, `allOf<[A, B]>`. They go to the database together: it is far away, and each time counts. */
export async function allOf<Rows extends unknown[]>(
  db: D1Database,
  queries: { readonly [K in keyof Rows]: Sql },
): Promise<{ [K in keyof Rows]: Rows[K][] }> {
  const answers = queries.length ? await db.batch(queries.map((query) => statement(db, query))) : [];
  return answers.map(({ results }) => results) as { [K in keyof Rows]: Rows[K][] };
}

/** Runs them in one transaction, all or none, and says how many rows each changed. */
export async function batch(db: D1Database, queries: readonly Sql[]): Promise<number[]> {
  const results = await db.batch(queries.map((query) => statement(db, query)));
  return results.map((result) => result.meta.changes ?? 0);
}

/**
 * The same for a batch that is right only while things are as they were read. One of its statements then breaks a rule of
 * its table when they are not, such as a column that is "not null" and gets null. Nothing of the batch stays, and this
 * gives undefined where the database names the `broken` rule, or one of them.
 */
export async function batchUnless(
  db: D1Database,
  broken: string | readonly string[],
  queries: readonly Sql[],
): Promise<number[] | undefined> {
  try {
    return await batch(db, queries);
  } catch (error) {
    if ([broken].flat().some((rule) => String(error).includes(rule))) return undefined;
    throw error;
  }
}

/**
 * The same for a batch that is right only while `holds` is true, whatever that asks of the tables. It is asked in the
 * batch, into which nobody else comes: when it is not true, nothing of the batch is done, and this gives undefined.
 */
export async function batchIf(db: D1Database, holds: Sql, queries: readonly Sql[]): Promise<number[] | undefined> {
  // SQLite has no word for "stop here", but json() fails for what is not JSON.
  const asked = sql`select json(case when ${holds} then 'true' else 'no' end)`;
  const done = await batchUnless(db, "malformed JSON", [asked, ...queries]);
  return done?.slice(1);
}
