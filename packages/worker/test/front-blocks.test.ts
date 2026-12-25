/** What the blocks of a front say on a screen: what they are called, how many rows there are in all, and where they lead. */
import {
  type FrontBlock,
  type FrontKind,
  type FrontStep,
  OPEN_STATES,
  type Region,
  type Where,
} from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { nameOf } from "../src/fronts/names.ts";
import { nameOfRows } from "../src/fronts/row-names.ts";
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

  it("is named after the headings in it, or after what its groups are when only its rows can tell", () => {
    const state = ["in_review", "in_progress"];
    const names: [FrontKind, string, Where, string, string][] = [
      ["issues", "state", { state }, "In review / In progress", "レビュー待ち・進行中"],
      ["issues", "state", { state, label: "rust" }, "In review / In progress: rust", "レビュー待ち・進行中：rust"],
      ["issues", "milestone", {}, "Issues by milestone", "課題（マイルストーン別）"],
      ["issues", "priority", { state }, "In flight by priority", "動いている課題（優先度別）"],
      ["pages", "created", {}, "Pages by month", "ページ（月別）"],
    ];
    for (const [of, group, where, en, ja] of names) {
      const list = { id: "one", show: "list", of, group, where } as FrontBlock;
      expect([nameOf(list, "en"), nameOf(list, "ja")]).toEqual([en, ja]);
    }
    const page = (which: string) => nameOf({ id: "one", show: "page", page: which } as FrontBlock, "en");
    expect(["newest", "stopped", "0123456789abcdef"].map(page)).toEqual([
      "The newest page",
      "The page to read next",
      "Page",
    ]);
  });
});

describe("a number", () => {
  it("that names a milestone stays the same whichever is picked, and leads to as many", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Slip", key: "SLI" });
    for (const name of ["Launch", "Storm"]) await milestone("Slip", name);
    for (const state of ["todo", "done"]) await issue("Slip", `Rail, ${state}`, { milestone: "Launch", state });
    for (const title of ["Sandbags", "Pumps"]) await issue("Slip", title, { milestone: "Storm" });
    await put(
      "Slip",
      { show: "facts", items: [{ of: "issues", take: "count", where: { milestone: "Launch" } }] },
      "header",
    );
    const header = await seen("/p/Slip?issues.milestone=Storm", "header");
    expect(wordsOf(header)).toContain("Launch 1");
    expect(linkTo(header, "Launch 1")).toBe("/p/Slip/issues?issues.milestone=Launch");
    expect(linkTo(header, "In flight 0"), "the others are narrowed").toContain("issues.milestone=Storm");
    const heavy = await seen("/p/Slip?issues.label=heavy", "header");
    expect(linkTo(heavy, "Launch 0"), "and by what is picked in other fields, this one too").toBe(
      "/p/Slip/issues?issues.label=heavy&issues.milestone=Launch",
    );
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

describe("a choice", () => {
  /** Its values with how many have each: those that stand there, and those that open under them. In brackets: picked. */
  const values = (html: string): string[][] =>
    html
      .split("<details")
      .map((part) =>
        [...part.matchAll(/<a class="row"([^>]*)>([\s\S]*?)<\/a>/g)].map(([, about, inner]) =>
          about!.includes("aria-current") ? `[${wordsOf(`>${inner}`)}]` : wordsOf(`>${inner}`),
        ),
      );

  it("begins with what leads to something, and has more than thirty values under a button", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Quay", key: "QUA" });
    const goals = Array.from({ length: 34 }, (_, i) => `Goal ${i + 1}`);
    for (const [i, name] of goals.entries())
      await milestone("Quay", name, { due: new Date(Date.UTC(2027, 0, i + 1)).toISOString().slice(0, 10) });
    await issue("Quay", "Thing", { milestone: "Goal 34", labels: ["gear"] });
    const html = await put("Quay", { show: "pick", of: "issues", field: "milestone" });
    const empty = goals.slice(0, 33).map((name) => `${name} 0`);
    expect(values(html)).toEqual([["[All]", "Goal 34 1", ...empty.slice(0, 29)], empty.slice(29)]);
    expect(wordsOf(html)).toContain("Goal 29 0 4 more Goal 30 0");
    expect(html).toContain('<details class="others"><summary');

    const picked = await seen("/p/Quay?issues.milestone=Goal 32");
    expect(values(picked)[1]).toEqual(["Goal 30 0", "Goal 31 0", "[Goal 32 0]", "Goal 33 0"]);
    expect(picked, "it is in sight").toContain('<details class="others" open><summary');
  });

  it("keeps what is picked in sight when nothing has it any more", async () => {
    await put("Quay", { field: "label" });
    expect(values(await seen("/p/Quay?issues.label=gear"))).toEqual([["All", "[gear 1]"]]);
    expect(values(await seen("/p/Quay?issues.label=rope"))).toEqual([["All", "gear 1", "[rope]"]]);
  });

  it("says how many the other values lead to, also while one looks for words", async () => {
    await issue("Quay", "Another thing", { labels: ["paint"] });
    const list = await seen("/p/Quay/issues?q=thing&issues.label=gear", "centre");
    expect(wordsOf(list)).toContain("Label All gear 1 paint 1");
  });
});
