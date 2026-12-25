/** What the blocks of a front say on a screen: what they are called, how many rows there are besides those that they show, and where to. */
import { type FrontKind, type FrontStep, OPEN_STATES, type Region, type Where } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { nameOfRows } from "../src/fronts/words.ts";
import { begin, change, issue, json, linkTo, partOf, see, wordsOf } from "./support/project.ts";

/** How often the front of a project was changed, for the next change. */
const changed = new Map<string, number>();
/** Puts the one block into a region of a project, or changes what it says there, as the user asked. */
async function put(project: string, says: object, region: Region = "right"): Promise<string> {
  const n = changed.get(project) ?? 0;
  await change(project, n, [{ put: { id: "one", ...says }, in: region } as FrontStep], { asked: "Do that, please" });
  changed.set(project, n + 1);
  return seen(`/p/${project}`, region);
}
const seen = async (path: string, region: Region = "right"): Promise<string> =>
  partOf((await see(path)).html, `data-region="${region}"`);
const milestone = (project: string, name: string, more: object = {}) =>
  json("POST", "/api/v1/issues/milestones", { project, name, ...more });

beforeAll(async () => {
  await begin();
});

describe("a block without words of its own", () => {
  it("is named after what narrows it, in the reader's language", () => {
    const names: [Where, string, string, FrontKind?][] = [
      [{}, "Issues", "課題"],
      [{ milestone: "Launch" }, "Launch", "Launch"],
      [{ label: ["leak", "rust"] }, "leak, rust", "leak、rust"],
      [{ label: "guide" }, "guide", "guide", "pages"],
      [{ priority: "high" }, "High priority", "優先度高"],
      [{ state: "todo" }, "Not begun", "未着手"],
      [{ state: ["in_review", "in_progress"], milestone: "Launch" }, "In flight: Launch", "動いている課題：Launch"],
      [{ state: ["todo", "backlog"], waiting: false }, "Next up", "次の課題"],
      [{ state: ["in_review", "todo"] }, "In review, Not begun", "レビュー待ち、未着手"],
      [{ state: OPEN_STATES }, "Issues", "課題"],
      [{ waiting: true, label: "rust" }, "Waiting for you: rust", "判断待ち：rust"],
      [{ waiting: false }, "Not waiting", "判断待ちでない"],
    ];
    for (const [where, en, ja, of = "issues"] of names)
      expect([nameOfRows("en", of, where), nameOfRows("ja", of, where)], JSON.stringify(where)).toEqual([en, ja]);
  });
});

describe("a number", () => {
  it("that names a milestone stays the same whichever is picked, and leads to as many", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Slip", key: "SLI" });
    for (const name of ["Launch", "Storm"]) await milestone("Slip", name);
    for (const state of ["todo", "done"]) await issue("Slip", `Rail, ${state}`, { milestone: "Launch", state });
    await issue("Slip", "Sandbags", { milestone: "Storm" });
    await put(
      "Slip",
      { show: "facts", items: [{ of: "issues", take: "count", where: { milestone: "Launch" } }] },
      "header",
    );
    const header = await seen("/p/Slip?issues.milestone=Storm", "header");
    expect(wordsOf(header)).toContain("Launch 1");
    expect(linkTo(header, "Launch 1")).toBe("/p/Slip/issues?issues.milestone=Launch");
    expect(linkTo(header, "In flight 0"), "the others are narrowed").toContain("issues.milestone=Storm");
  });

  it("of how many are done has no bar where there is nothing to do", async () => {
    const done = (milestone: string) => ({ of: "issues", take: "done", where: { milestone } });
    await milestone("Slip", "Some day");
    const header = await put("Slip", { items: [done("Launch"), done("Some day")] }, "header");
    expect(wordsOf(header)).toContain("Launch 1 of 2 Some day 0 of 0");
    expect(header.match(/class="bar"/g)).toHaveLength(1);
  });
});

describe("a list", () => {
  it("leads to all rows when it shows some of them, also when it has groups", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
    for (let n = 1; n <= 8; n++) {
      await milestone("Harbor", `Goal ${n}`);
      await issue("Harbor", `Thing ${n}`, { milestone: `Goal ${n}` });
    }
    for (const title of ["Loose rope", "Loose plank"]) await issue("Harbor", title);
    const goals = { show: "list", of: "issues", group: "milestone" };
    const some = await put("Harbor", { ...goals, limit: 5 });
    expect(wordsOf(some)).toMatch(/^Goal 1 1 Thing 1 .* Goal 5 1 Thing 5 [^G]* All 10$/);
    expect(linkTo(some, "All 10")).toBe("/p/Harbor/issues");
    // One of those that are in no milestone is left out.
    expect(linkTo(await put("Harbor", { limit: 9 }), "All 10")).toBe("/p/Harbor/issues");
    expect(linkTo(await put("Harbor", { limit: 10 }), "All")).toBeUndefined();
  });
});
