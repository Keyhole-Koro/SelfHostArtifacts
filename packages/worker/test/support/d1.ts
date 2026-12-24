import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from "node:sqlite";

/**
 * D1 for the tests: Node's own SQLite in memory, which answers in microseconds, and is as strict as the real one. What
 * Cloudflare refuses (developers.cloudflare.com/d1/platform/limits) is refused here with the same words, so a query
 * that is too large for D1 fails in a test and not on somebody's site.
 *
 * It has what the Worker uses: prepare, bind, all, run, first and batch. `meta` has no rows_read and rows_written,
 * since SQLite does not tell them. What it promises is in contract.ts, which the real D1 has to keep too.
 */

const MAX_PARAMETERS = 100;
const MAX_STATEMENT_BYTES = 100_000;
const MAX_LIKE_PATTERN_BYTES = 50;
const MAX_VALUE_BYTES = 2_000_000;
/** How often one request may ask the database. A batch counts once. */
const MAX_QUERIES = 1000;

export class D1 {
  readonly #sqlite: DatabaseSync;
  readonly #changes;
  #queriesLeft: number;

  constructor(sqlite: DatabaseSync, maxQueries = Number.POSITIVE_INFINITY) {
    this.#sqlite = sqlite;
    this.#changes = sqlite.prepare("select total_changes() as rows, last_insert_rowid() as last");
    this.#queriesLeft = maxQueries;
  }

  /** The same database for one request, which may not ask it without end. */
  forOneRequest(): D1 {
    return new D1(this.#sqlite, MAX_QUERIES);
  }

  prepare(sql: string): Statement {
    return new Statement(this, sql);
  }

  /** All of them or none, as one transaction. */
  async batch(statements: Statement[]) {
    if (statements.length === 0) throw problem("No SQL statements detected.");
    this.#countQuery();
    this.#sqlite.exec("begin");
    try {
      const results = statements.map((statement) => this.#execute(statement));
      this.#sqlite.exec("commit");
      return results;
    } catch (e) {
      this.#sqlite.exec("rollback");
      throw e;
    }
  }

  /** What `all` and `run` of a statement do. */
  async query(statement: Statement) {
    this.#countQuery();
    return this.#execute(statement);
  }

  #countQuery(): void {
    if (--this.#queriesLeft < 0)
      throw problem(`Too many API requests by single Worker invocation (${MAX_QUERIES} queries).`);
  }

  #execute({ sql, values }: Statement) {
    if (Buffer.byteLength(sql) > MAX_STATEMENT_BYTES) throw problem("statement too long: SQLITE_TOOBIG");
    if (values.length !== parametersOf(sql)) throw problem("Wrong number of parameter bindings for SQL query.");
    if (/^\s*(begin|commit|rollback|savepoint|release)\b/i.test(sql))
      throw problem("To execute a transaction, please use batch().");
    const before = this.#changes.get()!;
    try {
      const statement = this.#sqlite.prepare(sql);
      // D1 would run a second one too, but Node leaves it out without a word.
      if (statement.sourceSQL.trimEnd().length < sql.trimEnd().length)
        throw new Error("the stand-in takes one statement at a time");
      const results = statement.all(...values).map(plainRow);
      // Unlike the count that SQLite gives for a statement, this has the rows that triggers and foreign keys change.
      const after = this.#changes.get()!;
      const changes = Number(after.rows) - Number(before.rows);
      return {
        success: true as const,
        meta: {
          served_by: "node:sqlite",
          duration: 0,
          changes,
          last_row_id: Number(after.last),
          changed_db: changes > 0,
        },
        results,
      };
    } catch (e) {
      throw problem(`${(e as Error).message}: ${codeOf(e)}`);
    }
  }
}

class Statement {
  readonly #db: D1;
  readonly sql: string;
  readonly values: SQLInputValue[];

  constructor(db: D1, sql: string, values: SQLInputValue[] = []) {
    this.#db = db;
    this.sql = sql;
    this.values = values;
  }

  bind(...values: unknown[]): Statement {
    return new Statement(this.#db, this.sql, values.map(bindable));
  }

  all() {
    return this.#db.query(this);
  }

  run() {
    return this.#db.query(this);
  }

  /** The first row, or its value in one column; null without a row. */
  async first(column?: string): Promise<unknown> {
    const row = (await this.#db.query(this)).results[0];
    if (row === undefined) return null;
    if (column === undefined) return row;
    if (!(column in row)) throw problem(`Column not found (${column})`, "D1_COLUMN_NOTFOUND");
    return row[column];
  }
}

/** An empty database with the tables that the migrations in this folder make. */
export function openD1(migrations: string): D1 {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.function("like", { deterministic: true, varargs: true }, like);
  // What else D1 keeps small. Only Node 26 can set these: on Node 22 such a query passes, and the tests in CI find it.
  Object.assign((sqlite as { limits?: object }).limits ?? {}, {
    length: MAX_VALUE_BYTES,
    column: 100,
    compoundSelect: 5,
    exprDepth: 100,
  });
  for (const file of readdirSync(migrations).sort()) sqlite.exec(readFileSync(join(migrations, file), "utf8"));
  return new D1(sqlite);
}

/** A value as SQLite takes it, or D1's word that it does not. */
function bindable(value: unknown): SQLInputValue {
  if (value === null || (typeof value === "number" && !Number.isFinite(value))) return null;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return Number(value);
  const plain = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
  if (typeof plain !== "string" && !(plain instanceof Uint8Array))
    throw problem(`Type '${typeof value}' not supported for value '${String(value)}'`, "D1_TYPE_ERROR");
  if (Buffer.byteLength(plain) > MAX_VALUE_BYTES) throw problem("string or blob too big: SQLITE_TOOBIG");
  return plain;
}

/** A row as D1 gives it: a plain object, with a blob as a list of numbers. */
function plainRow(row: Record<string, SQLOutputValue>): Record<string, unknown> {
  const plain: Record<string, unknown> = { ...row };
  for (const [name, value] of Object.entries(plain)) if (value instanceof Uint8Array) plain[name] = [...value];
  return plain;
}

/** How many values a statement asks for: `?` is the next one, `?2` the second. Quotes and comments do not count. */
function parametersOf(sql: string): number {
  let count = 0;
  for (const { 0: found, 1: number, index } of sql.matchAll(/\?(\d*)|'[^']*'|"[^"]*"|--.*|\/\*[\s\S]*?\*\//g)) {
    if (!found.startsWith("?")) continue;
    count = number ? Math.max(count, Number(number)) : count + 1;
    if (count > MAX_PARAMETERS) throw problem(`too many SQL variables at offset ${index}: SQLITE_ERROR`);
  }
  return count;
}

/** LIKE as SQLite has it, for which A and a are the same but Ä and ä are not, with D1's limit on the pattern. */
function like(pattern: SQLOutputValue, text: SQLOutputValue, escapedBy: SQLOutputValue = ""): number | null {
  if (pattern === null || text === null || escapedBy === null) return null;
  if (Buffer.byteLength(String(pattern)) > MAX_LIKE_PATTERN_BYTES) throw new Error("LIKE or GLOB pattern too complex");
  let expression = "";
  let escaped = false;
  for (const letter of small(pattern)) {
    if (letter === escapedBy && !escaped) escaped = true;
    else {
      const plain = letter.replace(/[\\^$.*+?()[\]{}|/]/, "\\$&");
      expression += escaped ? plain : letter === "%" ? ".*" : letter === "_" ? "." : plain;
      escaped = false;
    }
  }
  return Number(!escaped && new RegExp(`^${expression}$`, "su").test(small(text)));
}

const small = (text: SQLOutputValue) => String(text).replace(/[A-Z]+/g, (letters) => letters.toLowerCase());

/** An error as D1 throws it: SQLite's words, and the name of its code. */
function problem(what: string, kind = "D1_ERROR"): Error {
  return new Error(`${kind}: ${what}`, { cause: new Error(what) });
}

const CODES: Record<number, string> = { 1: "ERROR", 18: "TOOBIG", 19: "CONSTRAINT", 20: "MISMATCH", 23: "AUTH" };
const CONSTRAINTS: Record<number, string> = {
  275: "CHECK",
  787: "FOREIGNKEY",
  1299: "NOTNULL",
  1555: "PRIMARYKEY",
  1811: "TRIGGER",
  2067: "UNIQUE",
};

function codeOf(error: unknown): string {
  const code = Number((error as { errcode?: number }).errcode ?? 1);
  const name = `SQLITE_${CODES[code & 255] ?? "ERROR"}`;
  return code in CONSTRAINTS ? `${name} (extended: ${name}_${CONSTRAINTS[code]})` : name;
}
