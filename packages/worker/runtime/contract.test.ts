/** Asks the real D1 and R2 for what the stand-ins of the other tests promise. */
import { describe, expect, it } from "@artifact/testing";
import { describeD1, describeR2 } from "../test/support/contract.ts";
import { env } from "../test/support/runtime.ts";
import { useRealSite } from "./real.ts";

const standIn = { ...env };
useRealSite();

describeD1(() => env.DB);
describeR2(() => env.BLOBS);

describe("the environment of the other tests", () => {
  it("has the variables of wrangler.toml", () => {
    const { DB: _, BLOBS: __, PAIR_LIMITER: ___, ...variables } = env;
    expect(standIn).toMatchObject(variables);
  });

  it("lets as many pairings through as wrangler.toml says", async () => {
    const allowed = async (limiter: RateLimit, key: string) => {
      let n = 0;
      while (n < 50 && (await limiter.limit({ key })).success) n++;
      return n;
    };
    // The real one starts again with every minute of the clock, but that can only fall into one of the two.
    const real = Math.min(await allowed(env.PAIR_LIMITER!, "harbor"), await allowed(env.PAIR_LIMITER!, "lantern"));
    expect(await allowed(standIn.PAIR_LIMITER!, "harbor")).toBe(real);
  });
});
