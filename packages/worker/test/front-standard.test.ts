import { beforeAll, describe, expect, it } from "@artifact/testing";
import { STANDARD_SHAPES } from "../src/fronts/standard.ts";
import { begin, change, did, front, guest, issue, json, page, partOf, see, send, wordsOf } from "./support/project.ts";

// A project begins with one of the standard fronts, and keeps it. It can outgrow it.

const TO_WORK = "Switch to a screen for issues";
const TO_READ = "Switch to a screen for reading";
const panel = async (project: string) => wordsOf(partOf((await see(`/p/${project}?panel=ask`)).html, 'data-key="ask"'));
const switchTo = (project: string, to: string, who?: typeof guest) =>
  send(`/p/${project}/front/standard`, { to, back: `/p/${project}?panel=ask` }, who);

beforeAll(async () => {
  await begin();
  await page("Almanac", "Tides");
});

describe("the other front that a project could begin with", () => {
  it("is in the panel as soon as there is something for it to show", async () => {
    expect(await panel("Almanac")).not.toContain("Switch to");
    await issue("Almanac", "Print it", { key: "ALM" });
    expect(await panel("Almanac")).toContain(TO_WORK);
    await issue("Harbor", "Repair the crane", { key: "HAR" });
    expect(await panel("Harbor")).not.toContain("Switch to");
    await page("Harbor", "Map");
    expect(await panel("Harbor")).toContain(TO_READ);
  });

  it("comes into force like any other change, which can be undone", async () => {
    const { to } = await switchTo("Almanac", "work");
    expect(to).toBe(`/p/Almanac?panel=ask&${did("made.1")}`);
    expect(wordsOf(partOf((await see(to)).html, 'class="toast"'))).toBe("Switched to a screen for issues Undo");
    const { shape, standard, history } = await front("Almanac");
    expect(shape).toEqual(STANDARD_SHAPES.work);
    expect(standard, "the one that it began with").toBe("read");
    expect(history[0]).toMatchObject({
      change: 1,
      state: "counts",
      what: "Switched to a screen for issues",
      by: "Owner",
    });
    expect((await switchTo("Almanac", "work")).to).toContain("same");

    await send("/p/Almanac/front/changes/1/undo");
    expect((await front("Almanac")).shape).toEqual(STANDARD_SHAPES.read);
  });

  it("is the way back after a switch, however the blocks have been arranged since", async () => {
    await switchTo("Almanac", "work");
    expect(await panel("Almanac")).toContain(TO_READ);
    await send("/p/Almanac/front/arrange", { base: "3", block: "next", to: "right" });
    const offers = await panel("Almanac");
    expect(offers).toContain(TO_READ);
    expect(offers, "that would only undo what they arranged").not.toContain(TO_WORK);
    await switchTo("Almanac", "read");
    expect(await panel("Almanac")).toContain(TO_WORK);
  });

  it("is put there by the owner only, and is one of those that there are", async () => {
    expect((await switchTo("Almanac", "work", guest)).status).toBe(403);
    expect((await switchTo("Almanac", "play")).status).toBe(400);
    expect((await front("Almanac")).shape).toEqual(STANDARD_SHAPES.read);
  });

  it("is shown to agents when it would fit better, with the steps there, until somebody has judged the front", async () => {
    const outgrown = async (project: string, key: string) => {
      await page(project, "Tides");
      expect((await front(project)).hint, "it fits still").toBeUndefined();
      await issue(project, "Print it", { key });
      return (await front(project)).hint;
    };
    const hint = await outgrown("Chart", "CHA");
    expect(hint.say).toContain("It still has the front for reading");
    expect(await change("Chart", 0, hint.steps, { asked: "Yes, do" })).toMatchObject({ became: "counts" });
    const now = await front("Chart");
    expect(now.shape).toEqual(STANDARD_SHAPES.work);
    expect(now.hint, "it has one that somebody chose").toBeUndefined();

    expect(await outgrown("Cable", "CAB")).toEqual(hint);
    await json("POST", "/api/v1/fronts", { project: "Cable", base: 0, what: "Looked at it", why: "One reads it" });
    expect((await front("Cable")).hint, "it is good as it is").toBeUndefined();
  });
});
