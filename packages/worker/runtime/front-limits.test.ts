/** test/front-limits.test.ts on the real D1. */
import { describe, expect, it } from "@artifact/testing";
import { useRealD1 } from "./real-d1.ts";

useRealD1();

const { costs } = await import("../test/front-limits.test.ts");

describe("the real D1", () => {
  it("tells how many rows it reads", () => {
    expect(costs.length).toBeGreaterThan(10);
    expect(costs.every(({ read }) => read > 0)).toBe(true);
  });
});
