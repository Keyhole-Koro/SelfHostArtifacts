import { setTimeout as sleep } from "node:timers/promises";
import { beforeAll, cpuTime, describe, expect, it } from "../src/index.ts";

const order: string[] = [];
beforeAll(async () => {
  order.push(`first, ${LATER}`);
  await sleep(20);
  order.push("first is done");
});
beforeAll(() => void order.push("second"));
const LATER = "after the file was loaded";

describe("beforeAll", () => {
  beforeAll(() => void order.push("third"));

  it("runs one hook after the other, once the file is loaded", () => {
    expect(order).toEqual(["first, after the file was loaded", "first is done", "second", "third"]);
  });
});

describe("cpuTime", () => {
  it("goes on with work and not with waiting", async () => {
    const start = cpuTime();
    await sleep(300);
    const waited = cpuTime() - start;
    let x = 0;
    for (const until = Date.now() + 300; Date.now() < until; ) x += Math.sqrt(x + 1);
    expect(cpuTime() - start - waited).toBeGreaterThan(waited);
  });
});
