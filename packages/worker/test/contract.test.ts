/** That the stand-ins for D1 and R2 do what the real ones do, and refuse what those refuse. */
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "@artifact/testing";
import { describeD1, describeR2 } from "./support/contract.ts";
import type { D1 } from "./support/d1.ts";
import { env } from "./support/runtime.ts";

describeD1(() => env.DB, "limits" in new DatabaseSync(":memory:"));
describeR2(() => env.BLOBS);

describe("limits that the local runtime of Cloudflare does not have, but Cloudflare does", () => {
  it("takes no value over 2 MB", async () => {
    const length = (bytes: number) => env.DB.prepare("select length(?) as n").bind("x".repeat(bytes)).first("n");
    expect(await length(2_000_000)).toBe(2_000_000);
    expect(() => length(2_000_001)).toThrow("string or blob too big: SQLITE_TOOBIG");
  });

  it("answers 1,000 queries of one request, where a batch counts once", async () => {
    const db = (env.DB as unknown as D1).forOneRequest();
    await db.batch([db.prepare("select 1"), db.prepare("select 2")]);
    for (let i = 1; i < 1000; i++) await db.prepare("select 1").run();
    await expect(db.prepare("select 1").run()).rejects.toThrow("D1_ERROR: Too many API requests");
    await expect(db.batch([db.prepare("select 1")])).rejects.toThrow("D1_ERROR: Too many API requests");
  });
});
