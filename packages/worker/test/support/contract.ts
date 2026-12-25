/**
 * What the Worker may count on from D1 and R2. test/contract.test.ts asks the stand-ins for it, and
 * runtime/contract.test.ts the real ones, so the other tests do not run on something that only looks like Cloudflare.
 * When the Worker begins to use something else of theirs, it comes in here too.
 */
import { beforeAll, describe, expect, it } from "@artifact/testing";

/** `limits` is false where the SQLite of this Node cannot be told D1's limits on a statement (before Node 26). */
export function describeD1(db: () => D1Database, limits = true): void {
  const bound = (sql: string, ...values: unknown[]) =>
    db()
      .prepare(sql)
      .bind(...values);
  const run = (sql: string, ...values: unknown[]) => bound(sql, ...values).run<Record<string, unknown>>();
  const all = async (sql: string, ...values: unknown[]) => (await run(sql, ...values)).results;
  const first = (sql: string, ...values: unknown[]) => bound(sql, ...values).first();
  const value = (sql: string, ...values: unknown[]) => bound(sql, ...values).first("x");

  describe("D1", () => {
    beforeAll(async () => {
      await db().batch(
        [
          "create table pier (id integer primary key, name text not null unique, depth integer check (depth > 0))",
          "create table boat (id text primary key, pier integer not null references pier (id) on delete cascade)",
          "create table lamp (id text primary key, pier integer references pier (id) on delete set null, source text)",
          "create unique index lamp_source on lamp (source) where source is not null",
          "create table log (what text)",
          "create trigger boats_are_logged after insert on boat begin insert into log values (new.id); end",
          "create virtual table sign using fts5(id unindexed, title, body, tokenize = 'trigram')",
        ].map((sql) => db().prepare(sql)),
      );
    });

    describe("rows", () => {
      it("come with what has changed, also by triggers and foreign keys", async () => {
        expect(await run("insert into pier (name, depth) values ('north', 5) returning id, name")).toMatchObject({
          success: true,
          results: [{ id: 1, name: "north" }],
          meta: {
            changes: 1,
            last_row_id: 1,
            changed_db: true,
            duration: expect.any(Number),
            served_by: expect.any(String),
            size_after: expect.any(Number),
          },
        });
        expect((await run("insert into boat values ('gull', 1), ('tern', 1)")).meta.changes).toBe(4);
        expect((await run("insert into lamp (id, pier) values ('red', 1)")).meta.changes).toBe(1);
        expect(await run("select id from boat order by id")).toMatchObject({
          results: [{ id: "gull" }, { id: "tern" }],
          meta: { changes: 0, changed_db: false },
        });
        expect((await run("delete from pier where id = 1")).meta.changes).toBe(4);
        expect(await all("select * from boat")).toEqual([]);
        expect(await all("select * from lamp")).toEqual([{ id: "red", pier: null, source: null }]);
        expect((await run("create table rope (length)")).meta).toMatchObject({ changes: 0, changed_db: true });
      });

      it("count as changed when a statement finds them, though they stay as they were", async () => {
        await run("insert into pier (name, depth) values ('east', 3)");
        expect((await run("update pier set depth = 3 where name = 'east'")).meta.changes).toBe(1);
        expect((await run("update pier set depth = 4 where name = 'nowhere'")).meta.changes).toBe(0);
        expect((await run("insert or ignore into pier (name) values ('east')")).meta.changes).toBe(0);
      });

      it("are put in, or change the one that is there", async () => {
        const save = `insert into pier (name, depth) values (?, ?)
          on conflict (name) do update set depth = excluded.depth returning id, depth`;
        const { results, meta } = await run(save, "west", 2);
        expect(meta.changes).toBe(1);
        expect(await run(save, "west", 7)).toMatchObject({
          results: [{ id: results[0]!.id, depth: 7 }],
          meta: { changes: 1 },
        });
        const bring = `insert into lamp (id, source) values (?, ?)
          on conflict (source) where source is not null do update set id = excluded.id`;
        for (const [id, source] of [
          ["a", "import:1"],
          ["b", "import:1"],
          ["c", null],
          ["d", null],
        ]) {
          await run(bring, id, source);
        }
        expect(await all("select id from lamp where id < 'e' order by id")).toEqual([
          { id: "b" },
          { id: "c" },
          { id: "d" },
        ]);
      });

      it("can be asked for one by one: the first, or its value in one column", async () => {
        expect(await first("select 1 as a, 'b' as b")).toEqual({ a: 1, b: "b" });
        expect(await bound("select 1 as a, 'b' as b").first("b")).toBe("b");
        expect(await first("select 1 as a where 0")).toBeNull();
        expect(await bound("select 1 as a where 0").first("a")).toBeNull();
        await expect(bound("select 1 as a").first("b")).rejects.toThrow("D1_COLUMN_NOTFOUND: Column not found (b)");
        // Of a write, all is done, and there is none when it has found nothing to do.
        expect(await first("insert into log values ('one'), ('two') returning what")).toEqual({ what: "one" });
        expect(await value("select count(*) as x from log where what in ('one', 'two')")).toBe(2);
        const once = "insert into log select ?1 where not exists (select 1 from log where what = ?1) returning *";
        expect(await first(once, "three")).toEqual({ what: "three" });
        expect(await first(once, "three")).toBeNull();
        expect(await first("update log set what = 'x' where what = 'four' returning what")).toBeNull();
      });

      it("have the last of two columns with one name", async () => {
        expect(await all("select 1 as a, 2 as b, 3 as a")).toEqual([{ a: 3, b: 2 }]);
      });
    });

    describe("values", () => {
      it("are texts, numbers, booleans, bytes and null, and nothing else", async () => {
        expect(
          await all("select ? as a, ? as b, ? as c, ? as d, ? as e, ? as f", "é🎉", 1.5, true, null, Number.NaN, ""),
        ).toEqual([{ a: "é🎉", b: 1.5, c: 1, d: null, e: null, f: "" }]);
        for (const bytes of [[1, 255], []]) {
          expect(await value("select ? as x", new Uint8Array(bytes))).toEqual(bytes);
          expect(await value("select ? as x", new Uint8Array(bytes).buffer)).toEqual(bytes);
        }
        const statement = db().prepare("select ? as x");
        expect(() => statement.bind(undefined)).toThrow(
          "D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'",
        );
        expect(() => statement.bind({})).toThrow(
          "D1_TYPE_ERROR: Type 'object' not supported for value '[object Object]'",
        );
        expect(() => statement.bind(3n)).toThrow("D1_TYPE_ERROR: Type 'bigint' not supported for value '3'");
      });

      it("are real as numbers: 3 is 3.0 in a text, but 3 in an integer column", async () => {
        expect(await all("select typeof(?1) as a, 'v' || ?1 as b, json_object('n', ?1) as c", 3)).toEqual([
          { a: "real", b: "v3.0", c: '{"n":3.0}' },
        ]);
        expect(await value("insert into pier (name, depth) values ('south', ?) returning typeof(depth) as x", 3)).toBe(
          "integer",
        );
        expect(await all("select value as x from json_each('[1, 2, 3]') limit ? offset ?", 2, 1)).toHaveLength(2);
        expect(await value("select 1e999 as x")).toBeNull();
      });

      it("are as many as the statement asks for, and at most 100", async () => {
        expect(await all("select ?2 as a, ?1 as b, '?' as c -- ?", 1, 2)).toEqual([{ a: 2, b: 1, c: "?" }]);
        for (const [sql, ...values] of [
          ["select ? as x"],
          ["select ? as x", 1, 2],
          ["select 1 as x", 1],
          ["select ?2 as x", 1],
        ] as const) {
          await expect(all(sql, ...values), sql).rejects.toThrow(
            "D1_ERROR: Wrong number of parameter bindings for SQL query.",
          );
        }
        const many = (n: number) =>
          all(`select 1 as x where 1 in (${Array(n).fill("?").join(", ")})`, ...Array(n).fill(1));
        expect(await many(100)).toEqual([{ x: 1 }]);
        await expect(many(101)).rejects.toThrow(/^D1_ERROR: too many SQL variables.*: SQLITE_ERROR$/);
      });

      it("are compared with null by `is`, and without telling A from a by `collate nocase`", async () => {
        expect(await all("select null is ? as a, 1 is ? as b, null = ? as c", null, null, null)).toEqual([
          { a: 1, b: 0, c: null },
        ]);
        expect(await value("select 'Harbor' = ? collate nocase as x", "hARBOR")).toBe(1);
        expect(await value("select 'É' = ? collate nocase as x", "é")).toBe(0);
      });
    });

    describe("SQL", () => {
      it("has lists and objects as JSON", async () => {
        const wanted = [{ key: "HB", number: 4 }, { key: "LN" }];
        expect(
          await all(
            "select j.key as i, json_extract(j.value, '$.key') as key, json_extract(j.value, '$.number') as number from json_each(?) j",
            JSON.stringify(wanted),
          ),
        ).toEqual([
          { i: 0, key: "HB", number: 4 },
          { i: 1, key: "LN", number: null },
        ]);
        expect(await all("select value from json_each(?)", '["a", 2, true, null]')).toEqual([
          { value: "a" },
          { value: 2 },
          { value: 1 },
          { value: null },
        ]);
        expect(await value("select json_set(?, '$.issue', 'HB-' || 4) as x", '{"by":"x"}')).toBe(
          '{"by":"x","issue":"HB-4"}',
        );
        expect(await value("select json_object('from', 'a', 'to', null) as x")).toBe('{"from":"a","to":null}');
        await expect(all("select value from json_each('[')")).rejects.toThrow("D1_ERROR: malformed JSON: SQLITE_ERROR");
      });

      it("walks up a tree, numbers the rows of a group, and takes rows from the statement", async () => {
        // More rows than the 5 terms that a compound may have: those of `values` are no terms.
        const tree = `tree (id, parent) as (values ${Array(7).fill("(?, ?)").join(", ")})`;
        const rows = [1, null, 2, 1, 3, 2, 4, 3, 5, 1, 6, 5, 7, 5];
        expect(
          await all(
            `with recursive ${tree}, up (id, depth) as (
               select 4, 0 union all select tree.parent, depth + 1 from tree join up on up.id = tree.id where tree.parent is not null
             ) select id, depth from up order by depth`,
            ...rows,
          ),
        ).toEqual([
          { id: 4, depth: 0 },
          { id: 3, depth: 1 },
          { id: 2, depth: 2 },
          { id: 1, depth: 3 },
        ]);
        expect(
          await all(
            `with ${tree} select id from (
               select id, row_number() over (partition by parent order by id desc) as place from tree
             ) where place > 1 order by id`,
            ...rows,
          ),
        ).toEqual([{ id: 2 }, { id: 6 }]);
      });

      it("has the functions that the Worker uses, beside those in the other tests", async () => {
        expect(
          await first(
            `select coalesce(null, 'a') as a, max(1, 2) as b, min(1, 2) as c, sum(value > 1) as d, instr('pier', 'er') as e,
               substr('pier', 2, 2) as f, lower('A É') as g, char(233) as h, length(hex(randomblob(8))) as i
             from json_each('[1, 2, 3]')`,
          ),
        ).toEqual({ a: "a", b: 2, c: 1, d: 2, e: 3, f: "ie", g: "a É", h: "é", i: 16 });
      });

      it("finds texts with FTS5 by pieces of three letters", async () => {
        await db().batch([
          bound("insert into sign (rowid, id, title, body) values (?, ?, ?, ?)", 2, "a", "Rope", "Where the lamp is."),
          bound("insert into sign (rowid, id, title, body) values (?, ?, ?, ?)", 4, "b", "Harbor lamp", "It is broken"),
          bound("insert into sign (id, title, body) values (?, ?, ?)", "c", "港のランプ", "壊れている"),
        ]);
        const find = (words: string) =>
          all("select id from sign where sign match ? order by bm25(sign, 0, 10, 1), id", words).then((found) =>
            found.map((row) => row.id),
          );
        expect(await find('"LAMP"')).toEqual(["b", "a"]);
        expect(await find('"lamp" "roken"')).toEqual(["b"]);
        expect(await find('"ランプ"')).toEqual(["c"]);
        expect(await find('"la"')).toEqual([]);
        expect(await find('"a""b"')).toEqual([]);
        await expect(find('"lamp')).rejects.toThrow("D1_ERROR: unterminated string: SQLITE_ERROR");
        expect(
          await all(
            "select snippet(sign, -1, '<', '>', '…', 6) as x from sign where sign match '\"lamp\"' and id = 'a'",
          ),
        ).toEqual([{ x: "…e <lamp> i…" }]);
        // What an index has of a row goes with it, also in the same batch.
        await db().batch([
          bound("delete from sign where rowid in (select value from json_each(?))", "[2]"),
          bound("update sign set title = 'Rope' where id = 'b'"),
        ]);
        expect(await find('"lamp"')).toEqual([]);
        expect(await find('"rope"')).toEqual(["b"]);
      });

      it("compares with LIKE as SQLite does, with patterns of up to 50 bytes", async () => {
        const like = (text: unknown, pattern: unknown) => value("select ? like ? as x", text, pattern);
        expect(await like("Harbor lamp", "%BOR l_mp")).toBe(1);
        expect(await like("Harbor lamp", "harbor")).toBe(0);
        expect(await like("É", "é")).toBe(0);
        expect(await like("a\nb🎉", "a_b_")).toBe(1);
        expect(await like("a.b", "a.b")).toBe(1);
        expect(await like("axb", "a.b")).toBe(0);
        expect(await like(null, "%")).toBeNull();
        expect(await value("select ? like ? escape '\\' as x", "100%", "100\\%")).toBe(1);
        expect(await value("select ? like ? escape '\\' as x", "100x", "100\\%")).toBe(0);
        expect(await like("x", "é".repeat(25))).toBe(0);
        await expect(like("x", `${"é".repeat(25)}%`)).rejects.toThrow(
          "D1_ERROR: LIKE or GLOB pattern too complex: SQLITE_ERROR",
        );
      });

      it("says what a statement violates", async () => {
        await run("insert into pier (id, name) values (70, 'quay')");
        for (const [sql, says] of [
          [
            "insert into pier (name) values ('quay')",
            "UNIQUE constraint failed: pier.name: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_UNIQUE)",
          ],
          [
            "insert into pier (id, name) values (70, 'x')",
            "UNIQUE constraint failed: pier.id: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_PRIMARYKEY)",
          ],
          [
            "insert into pier (name) values (null)",
            "NOT NULL constraint failed: pier.name: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_NOTNULL)",
          ],
          [
            "insert into pier (name, depth) values ('x', 0)",
            "CHECK constraint failed: depth > 0: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_CHECK)",
          ],
          [
            "insert into boat values ('x', 99)",
            "FOREIGN KEY constraint failed: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_FOREIGNKEY)",
          ],
        ] as const) {
          const error = await all(sql).then(
            () => undefined,
            (e) => e,
          );
          expect([error?.message, error?.cause?.message], sql).toEqual([`D1_ERROR: ${says}`, says]);
        }
        await expect(all("select * from nowhere")).rejects.toThrow(
          /^D1_ERROR: no such table: nowhere.*: SQLITE_ERROR$/,
        );
      });

      it("has no transactions, no other databases, no settings, and not every function", async () => {
        for (const sql of ["begin", "/* now */ commit", "end", "rollback", "savepoint a", "release a"]) {
          await expect(all(sql), sql).rejects.toThrow("D1_ERROR: To execute a transaction, please use");
        }
        for (const sql of ["create temp table t (x)", "attach ':memory:' as other", "pragma user_version = 3"]) {
          await expect(all(sql), sql).rejects.toThrow("D1_ERROR: not authorized: SQLITE_AUTH");
        }
        for (const call of ["json_pretty('{}')", "if(1, 2, 3)", "power(2, 3)", "log10(100)", "sqlite_version()"]) {
          await expect(all(`select ${call}`), call).rejects.toThrow(
            `D1_ERROR: not authorized to use function: ${call.replace(/\(.*/, "")}`,
          );
        }
        for (const sql of ["", "-- nothing"]) {
          await expect(all(sql), sql).rejects.toThrow(/^D1_ERROR: (No SQL statements|SQL code did not contain a)/);
        }
      });
    });

    describe("a batch", () => {
      const names = async () =>
        (await all("select name from pier where name like 'b-%' order by name")).map((r) => r.name);
      const add = (name: string | null) => bound("insert into pier (name) values (?) returning name", name);

      it("runs as a whole or not at all", async () => {
        const [one, two] = await db().batch([add("b-1"), bound("select count(*) as n from pier where name = 'b-1'")]);
        expect([one!.results, two!.results]).toEqual([[{ name: "b-1" }], [{ n: 1 }]]);
        await expect(db().batch([add("b-2"), add(null)])).rejects.toThrow("NOT NULL constraint failed: pier.name");
        await expect(db().batch([add("b-2"), db().prepare("select ? as x")])).rejects.toThrow(
          "Wrong number of parameter bindings",
        );
        expect(await names()).toEqual(["b-1"]);
        await expect(db().batch([])).rejects.toThrow("D1_ERROR: No SQL statements detected.");
      });

      it("goes on after a statement that finds nothing; one that must find something has to fail", async () => {
        // An update without a match is no failure, so what comes after it is written.
        const [guard] = await db().batch([bound("update pier set depth = 1 where name = 'nowhere'"), add("b-3")]);
        expect(guard!.meta.changes).toBe(0);
        expect(await names()).toEqual(["b-1", "b-3"]);
        // Null for a column that may not have it is one.
        const claim = (depth: number) =>
          bound("update pier set name = case when depth is ? then name end where name = 'b-3'", depth);
        await expect(db().batch([claim(9), add("b-4")])).rejects.toThrow("NOT NULL constraint failed: pier.name");
        expect(await names()).toEqual(["b-1", "b-3"]);
      });

      it("ends where a question has the wrong answer, and nothing of it stays", async () => {
        // batchIf() in core/sql.ts: json() fails for what is not JSON.
        const only = (when: string) => db().prepare(`select json(case when ${when} then 'true' else 'no' end)`);
        const [, right] = await db().batch([only("exists (select 1 from pier where name = 'b-1')"), add("if-1")]);
        expect(right!.meta.changes).toBe(1);
        const wrong = [add("if-2"), only("not exists (select 1 from pier where name = 'if-2')"), add("if-3")];
        await expect(db().batch(wrong)).rejects.toThrow("malformed JSON");
        expect(await all("select name from pier where name like 'if-%'")).toEqual([{ name: "if-1" }]);
      });

      it("has room for 200 statements, also for the same one again and again", async () => {
        const results = await db().batch(Array(200).fill(bound("insert into log values ('again')")));
        expect(results.map((r) => r.meta.changes)).toEqual(Array(200).fill(1));
        expect(await value("select count(*) as x from log where what = 'again'")).toBe(200);
      });

      it("is what a single statement is too: half of it does not stay", async () => {
        await expect(all("insert or fail into pier (name) values ('b-5'), (null)")).rejects.toThrow("NOT NULL");
        expect(await names()).toEqual(["b-1", "b-3"]);
      });
    });

    describe("limits", () => {
      it("are 100,000 bytes for a statement", async () => {
        const long = (bytes: number) => all(`select 'é${"x".repeat(bytes - 16)}' as x`);
        expect(await long(100_000)).toHaveLength(1);
        await expect(long(100_001)).rejects.toThrow("D1_ERROR: statement too long: SQLITE_TOOBIG");
      });

      it("are 5 selects in a compound, 100 columns, 127 arguments and 100 levels of an expression", {
        skip: !limits,
      }, async () => {
        const compound = (n: number) => all(Array(n).fill("select 1 as x").join(" union all "));
        expect(await compound(5)).toHaveLength(5);
        await expect(compound(6)).rejects.toThrow("too many terms in compound SELECT");
        const columns = (n: number) => all(`select ${Array.from({ length: n }, (_, i) => `1 as c${i}`).join(", ")}`);
        expect(await columns(100)).toHaveLength(1);
        await expect(columns(101)).rejects.toThrow("too many columns in result set");
        const largest = (n: number) => value(`select max(${Array.from({ length: n }, (_, i) => i).join(", ")}) as x`);
        expect(await largest(127)).toBe(126);
        await expect(largest(128)).rejects.toThrow("too many arguments on function max");
        const sum = (n: number) => value(`select ${Array(n).fill("1").join(" + ")} as x`);
        expect(await sum(100)).toBe(100);
        await expect(sum(101)).rejects.toThrow("Expression tree is too large (maximum depth 100)");
      });
    });
  });
}

export function describeR2(bucket: () => R2Bucket): void {
  const LAMP_SHA256 = "c7916eee76e233584c29ead053c1d822bbbe765f4518fabd0014271559eca899";
  const LAMP_MD5 = "330ce4867fe43b1d75e50c425dbee1b3";

  describe("R2", () => {
    it("keeps bytes and gives them back, whole or in part", async () => {
      const described = {
        key: "lamp",
        size: 6,
        etag: LAMP_MD5,
        httpEtag: `"${LAMP_MD5}"`,
        uploaded: expect.any(Date),
      };
      expect(await bucket().put("lamp", "a lamp")).toMatchObject(described);
      expect(await bucket().head("lamp")).toMatchObject(described);
      const lamp = await bucket().get("lamp");
      expect(lamp).toMatchObject(described);
      expect(await lamp!.text()).toBe("a lamp");
      expect(await new Response((await bucket().get("lamp"))!.body).text()).toBe("a lamp");
      const part = await bucket().get("lamp", { range: { offset: 2, length: 100 } });
      expect(part!.size).toBe(6);
      expect(new TextDecoder().decode(await part!.arrayBuffer())).toBe("lamp");
    });

    it("has nothing under other names", async () => {
      expect(await bucket().get("rope")).toBeNull();
      expect(await bucket().head("rope")).toBeNull();
      await bucket().delete("rope");
    });

    it("refuses a range past the end, which an empty object has nothing but", async () => {
      await bucket().put("nothing", new Uint8Array());
      // Wrangler's R2 has no words of its own for this. It prints an AssertionError, which is no failure of this test.
      await expect(bucket().get("nothing", { range: { offset: 0, length: 16 } })).rejects.toThrow("get: ");
      await expect(bucket().get("lamp", { range: { offset: 6 } })).rejects.toThrow(
        "get: The requested range is not satisfiable (10039)",
      );
      expect(await (await bucket().get("nothing"))!.text()).toBe("");
    });

    it("takes bytes only with their own sha256, when it is told one", async () => {
      const send = (text: string) => bucket().put("sent", new TextEncoder().encode(text), { sha256: LAMP_SHA256 });
      expect(await send("a lamp")).toMatchObject({ size: 6 });
      await expect(send("a rope")).rejects.toThrow(
        /^put: The SHA-256 checksum you specified did not match what we received\..*\(10037\)$/s,
      );
      expect(await (await bucket().get("sent"))!.text()).toBe("a lamp");
    });

    it("lists by prefix and in parts, and deletes one or many", async () => {
      await Promise.all(["pier/c", "pier/a", "pier/b", "pierce"].map((key) => bucket().put(key, key)));
      const list = async (options: R2ListOptions) => {
        const { objects, ...rest } = await bucket().list(options);
        return { ...rest, keys: objects.map((o) => o.key) };
      };
      const start = await list({ prefix: "pier/", limit: 2, cursor: undefined });
      expect(start).toMatchObject({ keys: ["pier/a", "pier/b"], truncated: true, cursor: expect.any(String) });
      const { cursor } = start as { cursor: string };
      expect(await list({ prefix: "pier/", limit: 2, cursor })).toMatchObject({ keys: ["pier/c"], truncated: false });
      expect((await bucket().list({ prefix: "pier/c" })).objects).toMatchObject([
        { key: "pier/c", size: 6, uploaded: expect.any(Date) },
      ]);
      await bucket().delete([...Array.from({ length: 998 }, (_, i) => `never there ${i}`), "pier/a", "pier/b"]);
      await bucket().delete("pier/c");
      expect(await list({ prefix: "pier", limit: 1000 })).toMatchObject({ keys: ["pierce"], truncated: false });
      await expect(bucket().list({ limit: 1001 })).rejects.toThrow(
        "list: MaxKeys params must be positive integer <= 1000. (10022)",
      );
    });
  });
}
