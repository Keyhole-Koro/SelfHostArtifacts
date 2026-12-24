/**
 * What the Worker may count on from D1 and R2. test/contract.test.ts asks the stand-ins for it, and
 * runtime/contract.test.ts the real ones, so the other tests do not run on something that only looks like Cloudflare.
 */
import { beforeAll, describe, expect, it } from "@artifact/testing";

/** `limits` is false where the SQLite of this Node cannot be told D1's limits on a statement (before Node 26). */
export function describeD1(db: () => D1Database, limits = true): void {
  const all = async (sql: string, ...values: unknown[]) =>
    (
      await db()
        .prepare(sql)
        .bind(...values)
        .all()
    ).results;
  const value = (sql: string, ...values: unknown[]) =>
    db()
      .prepare(sql)
      .bind(...values)
      .first("x");

  describe("D1", () => {
    beforeAll(async () => {
      await db().batch([
        db().prepare(
          "create table pier (id integer primary key, name text not null unique, depth integer check (depth > 0))",
        ),
        db().prepare(
          "create table boat (id text primary key, pier integer not null references pier (id) on delete cascade)",
        ),
        db().prepare("create table log (what text)"),
        db().prepare("create trigger boats_are_logged after insert on boat begin insert into log values (new.id); end"),
      ]);
    });

    it("gives the rows, and what has changed with the rows that triggers and foreign keys change", async () => {
      const pier = await db().prepare("insert into pier (name, depth) values ('north', 5) returning id, name").run();
      expect(pier).toMatchObject({
        success: true,
        results: [{ id: 1, name: "north" }],
        meta: { changes: 1, last_row_id: 1, changed_db: true },
      });
      expect((await db().prepare("insert into boat values ('gull', 1), ('tern', 1)").run()).meta.changes).toBe(4);
      expect(await db().prepare("select id from boat order by id").all()).toMatchObject({
        results: [{ id: "gull" }, { id: "tern" }],
        meta: { changes: 0, changed_db: false },
      });
      expect((await db().prepare("insert or ignore into pier (name) values ('north')").run()).meta.changes).toBe(0);
      expect((await db().prepare("delete from pier where id = 1").run()).meta.changes).toBe(3);
      expect(await all("select * from boat")).toEqual([]);
    });

    it("gives the first row, or its value in one column", async () => {
      expect(await db().prepare("select 1 as a, 'b' as b").first()).toEqual({ a: 1, b: "b" });
      expect(await db().prepare("select 1 as a, 'b' as b").first("b")).toBe("b");
      expect(await db().prepare("select 1 as a where 0").first()).toBeNull();
      expect(await db().prepare("select 1 as a where 0").first("a")).toBeNull();
      await expect(db().prepare("select 1 as a").first("b")).rejects.toThrow(
        "D1_COLUMN_NOTFOUND: Column not found (b)",
      );
    });

    it("takes texts, numbers, booleans, bytes and null, and nothing else", async () => {
      expect(await all("select ? as a, ? as b, ? as c, ? as d, ? as e", "é🎉", 1.5, true, null, Number.NaN)).toEqual([
        { a: "é🎉", b: 1.5, c: 1, d: null, e: null },
      ]);
      expect(await value("select ? as x", new Uint8Array([1, 255]))).toEqual([1, 255]);
      expect(await value("select ? as x", new Uint8Array([1, 255]).buffer)).toEqual([1, 255]);
      expect(await value("select typeof(?) as x", 3)).toBe("real");
      const statement = db().prepare("select ? as x");
      expect(() => statement.bind(undefined)).toThrow(
        "D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'",
      );
      expect(() => statement.bind({})).toThrow(
        "D1_TYPE_ERROR: Type 'object' not supported for value '[object Object]'",
      );
      expect(() => statement.bind(3n)).toThrow("D1_TYPE_ERROR: Type 'bigint' not supported for value '3'");
    });

    it("wants as many values as the statement asks for, and at most 100", async () => {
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

    it("takes statements of 100,000 bytes", async () => {
      const long = (bytes: number) => all(`select 'é${"x".repeat(bytes - 16)}' as x`);
      expect(await long(100_000)).toHaveLength(1);
      await expect(long(100_001)).rejects.toThrow("D1_ERROR: statement too long: SQLITE_TOOBIG");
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
      await db().prepare("insert into pier (id, name) values (7, 'south')").run();
      for (const [sql, says] of [
        [
          "insert into pier (name) values ('south')",
          "UNIQUE constraint failed: pier.name: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_UNIQUE)",
        ],
        [
          "insert into pier (id, name) values (7, 'x')",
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
      await expect(all("select * from nowhere")).rejects.toThrow(/^D1_ERROR: no such table: nowhere.*: SQLITE_ERROR$/);
    });

    it("runs a batch as a whole or not at all", async () => {
      const add = (name: string | null) => db().prepare("insert into pier (name) values (?) returning name").bind(name);
      const [one, two] = await db().batch([
        add("east"),
        db().prepare("select count(*) as n from pier where name = 'east'"),
      ]);
      expect([one!.results, two!.results]).toEqual([[{ name: "east" }], [{ n: 1 }]]);
      await expect(db().batch([add("west"), add(null)])).rejects.toThrow("NOT NULL constraint failed: pier.name");
      await expect(db().batch([add("west"), db().prepare("select ? as x")])).rejects.toThrow(
        "Wrong number of parameter bindings",
      );
      expect(await all("select name from pier where name = 'west'")).toEqual([]);
      await expect(db().batch([])).rejects.toThrow("D1_ERROR: No SQL statements detected.");
      await expect(db().prepare("begin").run()).rejects.toThrow("D1_ERROR: To execute a transaction, please use");
    });

    it("takes no more than 5 selects in a compound, 100 columns and 100 levels of an expression", {
      skip: !limits,
    }, async () => {
      const compound = (n: number) => all(Array(n).fill("select 1 as x").join(" union all "));
      expect(await compound(5)).toHaveLength(5);
      await expect(compound(6)).rejects.toThrow("too many terms in compound SELECT");
      const columns = (n: number) => all(`select ${Array.from({ length: n }, (_, i) => `1 as c${i}`).join(", ")}`);
      expect(await columns(100)).toHaveLength(1);
      await expect(columns(101)).rejects.toThrow("too many columns in result set");
      await expect(all(`select ${Array(102).fill("1").join(" + ")} as x`)).rejects.toThrow(
        "Expression tree is too large (maximum depth 100)",
      );
    });
  });
}

export function describeR2(bucket: () => R2Bucket): void {
  const SHA256_OF_LAMP = "0c6a3d2d4d0b0f3b5f5c0b0cf9f3a1a7f1a1d3a4c2f6b7a9e8d7c6b5a4f3e2d1";

  describe("R2", () => {
    it("keeps bytes and gives them back, whole or in part", async () => {
      expect(await bucket().put("lamp", "a lamp")).toMatchObject({ key: "lamp", size: 6 });
      const lamp = await bucket().get("lamp");
      expect(lamp).toMatchObject({ key: "lamp", size: 6, uploaded: expect.any(Date) });
      expect(await lamp!.text()).toBe("a lamp");
      const part = await bucket().get("lamp", { range: { offset: 2, length: 100 } });
      expect(part!.size).toBe(6);
      expect(new TextDecoder().decode(await part!.arrayBuffer())).toBe("lamp");
      expect(await new Response((await bucket().get("lamp"))!.body).text()).toBe("a lamp");
      expect(await bucket().head("lamp")).toMatchObject({ key: "lamp", size: 6 });
    });

    it("has nothing under other names", async () => {
      expect(await bucket().get("rope")).toBeNull();
      expect(await bucket().head("rope")).toBeNull();
      await bucket().delete("rope");
    });

    it("refuses a range past the end, which an empty object has nothing but", async () => {
      await bucket().put("nothing", new Uint8Array());
      await expect(bucket().get("nothing", { range: { offset: 0, length: 16 } })).rejects.toThrow("get: ");
      await expect(bucket().get("lamp", { range: { offset: 6 } })).rejects.toThrow(
        "get: The requested range is not satisfiable (10039)",
      );
      expect(await (await bucket().get("nothing"))!.text()).toBe("");
    });

    it("refuses bytes that are not those of the sha256", async () => {
      await expect(bucket().put("rope", "a rope", { sha256: SHA256_OF_LAMP })).rejects.toThrow(
        /^put: The SHA-256 checksum you specified did not match what we received\..*\(10037\)$/s,
      );
      expect(await bucket().head("rope")).toBeNull();
    });

    it("lists by prefix and in parts, and deletes one or many", async () => {
      await Promise.all(["pier/c", "pier/a", "pier/b", "pierce"].map((key) => bucket().put(key, key)));
      const first = await bucket().list({ prefix: "pier/", limit: 2 });
      expect(first.objects.map((o) => o.key)).toEqual(["pier/a", "pier/b"]);
      expect(first.truncated).toBe(true);
      const rest = await bucket().list({ prefix: "pier/", cursor: (first as { cursor: string }).cursor });
      expect(rest.objects.map((o) => [o.key, o.size])).toEqual([["pier/c", 6]]);
      expect(rest.truncated).toBe(false);
      await bucket().delete(["pier/a", "pier/b", "never there"]);
      await bucket().delete("pier/c");
      expect((await bucket().list({ prefix: "pier" })).objects.map((o) => o.key)).toEqual(["pierce"]);
    });
  });
}
