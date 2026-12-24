/** That the stand-ins for D1 and R2 do what the real ones do, and refuse what those refuse. */
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "@artifact/testing";
import { describeD1, describeR2 } from "./support/contract.ts";
import type { D1 } from "./support/d1.ts";
import { env } from "./support/runtime.ts";

/** Whether this Node can tell its SQLite the limits of D1. */
const limits = "limits" in new DatabaseSync(":memory:");

describeD1(() => env.DB, limits);
describeR2(() => env.BLOBS);

describe("limits that the local runtime of Cloudflare does not have, but Cloudflare does", () => {
  const big = "x".repeat(2_000_000);

  it("takes no value over 2 MB", async () => {
    const length = (text: string) => env.DB.prepare("select length(?) as n").bind(text).first("n");
    expect(await length(big)).toBe(2_000_000);
    await expect(length(`${big}x`)).rejects.toThrow("D1_ERROR: string or blob too big: SQLITE_TOOBIG");
  });

  it("takes no row over 2 MB", { skip: !limits }, async () => {
    await env.DB.prepare("create table crate (a, b)").run();
    const row = env.DB.prepare("insert into crate values (?, ?)").bind(big, "a rope");
    await expect(row.run()).rejects.toThrow("D1_ERROR: string or blob too big: SQLITE_TOOBIG");
  });

  it("answers 1,000 queries of one request, where a batch counts once", async () => {
    const db = (env.DB as unknown as D1).forOneRequest();
    await db.batch([db.prepare("select 1"), db.prepare("select 2")]);
    for (let i = 1; i < 1000; i++) await db.prepare("select 1").run();
    await expect(db.prepare("select 1").run()).rejects.toThrow("D1_ERROR: Too many API requests");
    await expect(db.batch([db.prepare("select 1")])).rejects.toThrow("D1_ERROR: Too many API requests");
  });

  it("deletes 1,000 objects at once", async () => {
    const keys = Array.from({ length: 1001 }, (_, i) => `pier/${i}`);
    await env.BLOBS.delete(keys.slice(1));
    await expect(env.BLOBS.delete(keys)).rejects.toThrow("1000 keys");
  });
});
