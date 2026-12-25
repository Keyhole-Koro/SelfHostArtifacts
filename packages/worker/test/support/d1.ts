import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from "node:sqlite";

/**
 * D1 for the tests: Node's own SQLite in memory, which answers in microseconds, and is as strict as the real one. What
 * Cloudflare refuses is refused here with the same words, so a query that is too large for D1 fails in a test and not
 * on somebody's site.
 *
 * It has what the Worker uses: prepare, bind, all, run, first and batch. What it promises is in contract.ts, which the
 * real D1 has to keep too. In a few things that the Worker does not do it is stricter: it takes one statement at a time,
 * only ? for a value, no "text" in double quotes, no PRAGMA and no whole number beyond 2^53. `meta` has no rows_read and
 * rows_written, since SQLite does not tell them.
 */

// The limits of https://developers.cloudflare.com/d1/platform/limits/ as of 2026-12-25, with the names they have there.
/** "Queries per Worker invocation" on the free plan. A batch counts once. */
const MAX_QUERIES = 1000;
/** "Maximum SQL statement length" */
const MAX_STATEMENT_BYTES = 100_000;
/** "Maximum bound parameters per query" */
const MAX_PARAMETERS = 100;
/** "Maximum characters (bytes) in a LIKE or GLOB pattern" */
const MAX_PATTERN_BYTES = 50;
/** "Maximum string, BLOB or table row size" */
const MAX_VALUE_BYTES = 2_000_000;

/** What SQLite counts itself. Only Node 26 can set it: on Node 22 such a query passes, and the tests in CI find it. */
const LIMITS_OF_SQLITE = {
  length: MAX_VALUE_BYTES, // for a whole row
  column: 100, // "Maximum number of columns per table", and "in a query result"
  compoundSelect: 5, // "Maximum SELECT terms in a compound statement"
  functionArg: 127, // "Maximum arguments per SQL function"
  likePatternLength: MAX_PATTERN_BYTES, // for GLOB
  // Not on that page, but in setupSecurity() of the runtime, as of 2026-12-25:
  // https://github.com/cloudflare/workerd/blob/v1.20261001.1/src/workerd/util/sqlite.c%2B%2B
  exprDepth: 100,
};

/** Functions of Node's SQLite that one might use, but that are not in ALLOWED_SQLITE_FUNCTIONS of the same file. */
const REFUSED_FUNCTIONS =
  "ceiling if json_array_insert json_error_position json_pretty log10 median percentile power sqlite_version unistr";

export class D1 {
  readonly #sqlite: DatabaseSync;
  readonly #state;
  #queriesLeft: number;

  constructor(sqlite: DatabaseSync, maxQueries = Number.POSITIVE_INFINITY) {
    this.#sqlite = sqlite;
    this.#state = sqlite.prepare(
      `select total_changes() as changes, last_insert_rowid() as last,
         (select page_count from pragma_page_count) - (select freelist_count from pragma_freelist_count) as pages`,
    );
    this.#queriesLeft = maxQueries;
  }

  /** The same database for one request, which may not ask it without end. */
  forOneRequest(): D1 {
    return new D1(this.#sqlite, MAX_QUERIES);
  }

  prepare(sql: string): Statement {
    return new Statement(this, sql);
  }

  /** How many queries have not been answered yet. */
  running = 0;
  #begun = 0;

  /** All of them or none, as one transaction. */
  async batch(statements: Statement[]) {
    this.running++;
    // D1 is elsewhere, and of queries that run at the same time any may end first: here it is the one that began last.
    // So one that nobody waits for is still running when the request is answered.
    this.#begun++;
    for (let before = -1; before !== this.#begun; ) {
      before = this.#begun;
      await new Promise((done) => setImmediate(done));
    }
    try {
      return this.#batch(statements);
    } finally {
      this.running--;
    }
  }

  #batch(statements: Statement[]) {
    if (statements.length === 0) throw problem("No SQL statements detected.");
    if (--this.#queriesLeft < 0)
      throw problem(`Too many API requests by single Worker invocation (${MAX_QUERIES} queries).`);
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

  /** What `all` and `run` of a statement do. For D1 a single statement is a transaction too. */
  async query(statement: Statement) {
    return (await this.batch([statement]))[0]!;
  }

  #execute({ sql, values }: Statement) {
    const start = sql.replace(/^(\s|--.*|\/\*[\s\S]*?\*\/)+/, "");
    // Node 22 must not see an empty statement: it crashes later, when it clears it away.
    if (/^(;|$)/.test(start)) throw problem("No SQL statements detected.");
    if (/^(begin|commit|end|rollback|savepoint|release)\b/i.test(start))
      throw problem("To execute a transaction, please use batch().");
    if (/^(attach|detach|pragma|create\s+temp)/i.test(start)) throw problem("not authorized: SQLITE_AUTH");
    if (Buffer.byteLength(sql) > MAX_STATEMENT_BYTES) throw problem("statement too long: SQLITE_TOOBIG");
    if (values.length !== parametersOf(sql)) throw problem("Wrong number of parameter bindings for SQL query.");
    if (values.some((value) => bytesOf(value) > MAX_VALUE_BYTES))
      throw problem("string or blob too big: SQLITE_TOOBIG");
    const state = () => this.#state.get() as { changes: number; last: number; pages: number };
    try {
      const before = state();
      const statement = this.#sqlite.prepare(sql);
      // D1 would run a second one too, but Node leaves it out without a word.
      if (statement.sourceSQL.trimEnd().length < sql.trimEnd().length)
        throw new Error("the stand-in takes one statement at a time");
      const results = asJson(statement.all(...values));
      const after = state();
      // Unlike the count that SQLite gives for a statement, this has the rows that triggers and foreign keys change.
      const changes = after.changes - before.changes;
      return {
        success: true as const,
        meta: {
          served_by: "node:sqlite",
          duration: 0,
          changes,
          last_row_id: after.last,
          changed_db: changes > 0 || after.last !== before.last || after.pages !== before.pages,
          size_after: after.pages * 4096,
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
  Object.assign((sqlite as { limits?: object }).limits ?? {}, LIMITS_OF_SQLITE);
  sqlite.function("like", { deterministic: true, varargs: true }, like);
  for (const name of REFUSED_FUNCTIONS.split(" ")) {
    sqlite.function(name, { varargs: true }, () => {
      throw new Error(`not authorized to use function: ${name}`);
    });
  }
  for (const file of readdirSync(migrations).sort()) {
    try {
      // Each file is a transaction, as it is for wrangler: a PRAGMA foreign_keys in it does nothing there either.
      sqlite.exec(`begin;\n${readFileSync(join(migrations, file), "utf8")}\n;commit`);
    } catch (e) {
      throw new Error(`${file}: ${(e as Error).message}`);
    }
  }
  return new D1(sqlite);
}

/** SQLite would take an empty list of bytes that has no address for null. */
const NO_BYTES = new Uint8Array(1).subarray(1);

/** A value as SQLite takes it, or D1's word that it does not. */
function bindable(value: unknown): SQLInputValue {
  if (value === null || typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return Number(value);
  const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
  if (bytes instanceof Uint8Array) return bytes.length > 0 ? bytes : NO_BYTES;
  throw problem(`Type '${typeof value}' not supported for value '${String(value)}'`, "D1_TYPE_ERROR");
}

const bytesOf = (value: SQLInputValue) =>
  typeof value === "string" || value instanceof Uint8Array ? Buffer.byteLength(value) : 0;

/** Rows as they come from D1, which sends them as JSON: bytes are a list of numbers, and an infinite number is null. */
function asJson(rows: unknown[]): Record<string, unknown>[] {
  return JSON.parse(JSON.stringify(rows, (_, value) => (value instanceof Uint8Array ? [...value] : value)));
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
  if (Buffer.byteLength(String(pattern)) > MAX_PATTERN_BYTES) throw new Error("LIKE or GLOB pattern too complex");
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
  2579: "ROWID",
  3091: "DATATYPE",
};

function codeOf(error: unknown): string {
  const code = Number((error as { errcode?: number }).errcode ?? 1);
  const name = `SQLITE_${CODES[code & 255] ?? "ERROR"}`;
  return code in CONSTRAINTS ? `${name} (extended: ${name}_${CONSTRAINTS[code]})` : name;
}
