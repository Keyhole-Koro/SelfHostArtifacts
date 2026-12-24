import { describe, expect, it } from "@artifact/testing";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../src/core/app.ts";
import { forScript, Refusal, refuse } from "../src/core/refusal.ts";
import { checked, formFields, jsonBody, limitOf } from "../src/core/request.ts";
import { all, among, batch, first, run, sql } from "../src/core/sql.ts";
import { env } from "./support/runtime.ts";

const db = env.DB;
const EVIL = "x' or 1 = 1 --";

describe("sql`…`", () => {
  it("binds values, and never writes them into the text", () => {
    const query = sql`select * from labels where label = ${EVIL} and artifact_id is ${null} limit ${3}`;
    expect(query.text).toBe("select * from labels where label = ? and artifact_id is ? limit ?");
    expect(query.values).toEqual([EVIL, null, 3]);
  });

  it("takes in pieces made the same way, with their values where they belong", () => {
    const labelled = sql`label = ${"b"}`;
    const either = sql`(${labelled} or label = ${"c"})`;
    const query = sql`select ${"a"} where ${either} and ${"d"} is not null`;
    expect(query.text).toBe("select ? where (label = ? or label = ?) and ? is not null");
    expect(query.values).toEqual(["a", "b", "c", "d"]);
  });

  it("finds those of a list, however long it is", async () => {
    const many = Array.from({ length: 500 }, (_, i) => `n${i}`);
    expect(among(many).values).toHaveLength(1);
    const found = (values: string[]) =>
      all<{ n: string }>(db, sql`select n from (select 'n7' as n union select 'm7') where n in ${among(values)}`);
    expect(await found(many)).toEqual([{ n: "n7" }]);
    expect(await found([])).toEqual([]);
  });
});

describe("asking the database", () => {
  const add = (nonce: string) => sql`insert into nonces (nonce, expires_at) values (${nonce}, ${"2030-01-01"})`;
  const count = async (like: string) =>
    (await first<{ n: number }>(db, sql`select count(*) as n from nonces where nonce like ${like}`))?.n;

  it("gives nothing where there is no row", async () => {
    expect(await first(db, sql`select * from nonces where nonce = ${"none"}`)).toBeUndefined();
  });

  it("says how many rows it changed", async () => {
    await run(db, add("one:a"));
    await run(db, add("one:b"));
    expect(await run(db, sql`update nonces set expires_at = ${"2031-01-01"} where nonce like ${"one:%"}`)).toBe(2);
    expect(await run(db, sql`delete from nonces where nonce = ${"one:c"}`)).toBe(0);
  });

  it("writes all of a batch or nothing", async () => {
    expect(await batch(db, [add("two:a"), add("two:b"), sql`delete from nonces where nonce = ${"two:a"}`])).toEqual([
      1, 1, 1,
    ]);
    await expect(batch(db, [add("three:a"), add("three:a")])).rejects.toThrow("UNIQUE");
    expect(await count("three:%")).toBe(0);
  });
});

describe("a refusal", () => {
  const app = new Hono<AppEnv>();
  const no = () => {
    throw new Refusal(409, "taken", "Someone has it. Pick another.", { by: "Robin" });
  };
  app.onError((error, c) => (error instanceof Refusal ? refuse(c, error) : c.text("a fault", 500)));
  app.get("/api/v1/thing", no);
  app.get("/thing", no);
  app.post("/thing", forScript, no);

  it("tells a program its code, and how to go on", async () => {
    const answer = await app.request("/api/v1/thing");
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({
      error: { code: "taken", message: "Someone has it. Pick another." },
      by: "Robin",
    });
  });

  it("tells a script of our pages what to show", async () => {
    const answer = await app.request("/thing", { method: "POST" });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({ error: "Someone has it. Pick another.", by: "Robin" });
  });

  it("tells a person in plain text", async () => {
    const answer = await app.request("/thing");
    expect(answer.status).toBe(409);
    expect(answer.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await answer.text()).toBe("Someone has it. Pick another.");
  });
});

describe("what a request asks for", () => {
  const app = new Hono<AppEnv>();
  const schema = z.object({ size: z.number("size must be a number.") });
  app.onError((error, c) =>
    error instanceof Refusal ? c.text(`${error.code}: ${error.message}`, error.status) : c.text("a fault", 500),
  );
  app.post("/size", async (c) => c.json(await jsonBody(c, schema)));
  app.post("/words", async (c) => c.json(await jsonBody(c, schema, "Give a size.")));
  app.get("/list", (c) => c.text(String(limitOf(c, 25, 200))));
  app.post("/form", async (c) => {
    const { one, all } = await formFields(c);
    return c.json([one("label"), all("label"), one("note"), one("other") ?? "none", all("other")]);
  });
  const answerTo = async (path: string, body?: string) =>
    (await app.request(path, body === undefined ? {} : { method: "POST", body })).text();

  it("is read as the schema says, or refused", async () => {
    expect(await answerTo("/size", '{"size":3,"more":true}')).toBe('{"size":3}');
    expect(await answerTo("/size", "{size")).toBe("bad_request: The body must be JSON.");
    expect(await answerTo("/size", '{"size":"3"}')).toBe("bad_request: size: size must be a number.");
    expect(await answerTo("/words", "{}")).toBe("bad_request: Give a size.");
  });

  it("may be a form, whose lines end like everywhere else", async () => {
    const form = new URLSearchParams([
      ["label", "a"],
      ["label", "b"],
      ["note", "one\r\ntwo"],
    ]);
    const answer = await app.request("/form", { method: "POST", body: form });
    expect(await answer.json()).toEqual(["b", ["a", "b"], "one\ntwo", "none", []]);
  });

  it("is checked field by field too", () => {
    expect(checked(z.string().min(2, "Two letters."), "ab")).toBe("ab");
    expect(() => checked(z.string().min(2, "Two letters."), "a")).toThrow("Two letters.");
  });

  it("has a length within bounds", async () => {
    const lengths = await Promise.all(
      ["", "?limit=7", "?limit=2.9", "?limit=9999", "?limit=-1", "?limit=0", "?limit=many"].map((q) =>
        answerTo(`/list${q}`),
      ),
    );
    expect(lengths).toEqual(["25", "7", "2", "200", "1", "25", "25"]);
  });
});
