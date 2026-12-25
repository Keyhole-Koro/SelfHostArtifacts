/** test/front-limits.test.ts on the real D1. */
import { describe, expect, it } from "@artifact/testing";
import { env } from "../test/support/runtime.ts";
import { useRealD1 } from "./real-d1.ts";

useRealD1();

await import("../test/front-limits.test.ts");

describe("the real D1", () => {
  it("tells how many rows it reads", async () => {
    const { results, meta } = await env.DB.prepare("select id from issues").all();
    expect(results.length).toBeGreaterThan(1000);
    expect(meta.rows_read).toBeGreaterThanOrEqual(results.length);
  });
});
