import { cpuTime, describe, expect, it } from "@artifact/testing";
import { commitIssues, issueCommentSchema, issueCreateSchema, issueRef, issueUpdateSchema, pageIdsIn, pullIssues, setBoxes, stateFrom, suggestKey, taskBoxes } from "../src/issues.ts";

const KEYS = ["MED", "ART"];
const pull = (title: string, body = "", branch = "work") => Object.fromEntries(pullIssues({ title, body, branch }, KEYS));

describe("states and keys", () => {
  it("reads a state however it is written", () => {
    expect(["In Progress", "in-progress", "IN_PROGRESS", "started"].map(stateFrom)).toEqual(Array(4).fill("in_progress"));
    expect(["Backlog", "To do", "In Review", "done", "Cancelled", "Duplicate"].map(stateFrom)).toEqual(["backlog", "todo", "in_review", "done", "canceled", "canceled"]);
    expect(stateFrom("someday")).toBeUndefined();
  });

  it("reads an issue's key and addresses that end in one", () => {
    expect(issueRef("med-12")).toEqual({ key: "MED", number: 12 });
    expect(issueRef("https://pages.example.com/issues/MED-12#c-1")).toEqual({ key: "MED", number: 12 });
    expect(issueRef("https://linear.app/some-team/issue/MED-7/some-title")).toEqual({ key: "MED", number: 7 });
    for (const no of ["12", "MED-", "MED-1x", "-12", "MED 12", "https://example.com/MED-12"]) expect(issueRef(no)).toBeUndefined();
  });

  it("suggests a key from a project's name", () => {
    expect(["MediShare", "PoliTopics", "self-host-artifacts", "SelfHostAgentDeck", "x", "日本語"].map(suggestKey)).toEqual(["MED", "POL", "SHA", "SHAD", "ISS", "ISS"]);
  });

  it("checks what is sent", () => {
    const ok = issueCreateSchema.parse({ project: "App", title: "  Two\n words ", state: "In Progress", priority: "high", labels: ["監視・運用", " Bug "], parent: "med-3" });
    expect(ok).toMatchObject({ title: "Two words", state: "in_progress", priority: 2, labels: ["監視・運用", "Bug"], parent: { key: "MED", number: 3 } });
    expect(issueCreateSchema.safeParse({ project: "App", title: " " }).success).toBe(false);
    expect(issueUpdateSchema.safeParse({ base: "x", take: true }).success).toBe(false);
    expect(issueUpdateSchema.safeParse({ links: [{ url: "javascript:alert(1)" }] }).success).toBe(false);
    expect(issueUpdateSchema.safeParse({ remove_links: ["javascript:alert(1)"] }).success).toBe(false);
  });

  it("keeps one kind of line end, wherever a text was written", () => {
    expect(issueUpdateSchema.parse({ body: "a\r\n- [ ] b\rc", base: "x\r\ny", decision: " ?\r\n!" })).toEqual({ body: "a\n- [ ] b\nc", base: "x\ny", decision: "?\n!" });
    expect(issueCreateSchema.parse({ project: "App", title: "x", body: "- [ ] a\r\n- [x] b" }).body).toBe("- [ ] a\n- [x] b");
    expect(issueCommentSchema.parse({ body: "a\r\nb" }).body).toBe("a\nb");
  });
});

describe("task boxes", () => {
  const md = "- [ ] Write **tests**\n  - [x] Nested\n```\n- [ ] not a box\n```\n1. [ ] Ship it\n- [ ] Ship the docs";
  it("finds them, but not in code", () => {
    expect(taskBoxes(md)).toEqual([
      { line: 0, text: "Write **tests**", done: false },
      { line: 1, text: "Nested", done: true },
      { line: 5, text: "Ship it", done: false },
      { line: 6, text: "Ship the docs", done: false },
    ]);
  });
  it("ticks them by their text", () => {
    const r = setBoxes(md, ["write tests", "ship it"], true);
    expect(r.problems).toEqual([]);
    expect(taskBoxes(r.md).map((b) => b.done)).toEqual([true, true, true, false]);
    expect(r.md.split("\n")[3]).toBe("- [ ] not a box");
    expect(setBoxes(md, ["nested"], false).md.split("\n")[1]).toBe("  - [ ] Nested");
    expect(setBoxes(md, ["ship"], true).problems[0]).toContain("fits 2 task boxes");
    expect(setBoxes(md, ["nothing like it"], true).problems[0]).toContain("no task box says");
  });
  it("takes no time over a hostile text", () => {
    const n = 100_000;
    for (const text of ["- [ ] " + " ".repeat(n) + "a\u2028b", " ".repeat(n) + "x", "- " + " ".repeat(n) + "x", "- [ ]" + " ".repeat(n), "- [ ] a\n".repeat(n / 8), "1".repeat(n), "`".repeat(n), "```\n~~~\n".repeat(n / 8)]) {
      const t = cpuTime();
      taskBoxes(text);
      expect(cpuTime() - t, JSON.stringify(text.slice(0, 12))).toBeLessThan(150);
    }
    const t = cpuTime();
    setBoxes("- [ ] a\n".repeat(12_000), Array.from({ length: 100 }, (_, i) => `x${i}`), true);
    expect(cpuTime() - t).toBeLessThan(500);
  });
});

describe("which issues a pull request is for", () => {
  it("takes the branch's and the title's: merging ends them", () => {
    expect(pull("Fix login", "", "kiho/med-12-fix-login")).toEqual({ "MED-12": "closes" });
    expect(pull("MED-12: Fix login")).toEqual({ "MED-12": "closes" });
    expect(pull("[MED-12][ART-3] Fix", "", "med-12_x")).toEqual({ "MED-12": "closes", "ART-3": "closes" });
  });
  it("takes a description's only with a word that says how", () => {
    expect(pull("Fix", "See MED-1 and MED-2")).toEqual({});
    expect(pull("Fix", "Closes MED-1, MED-2 and MED-3. Refs: ART-9")).toEqual({ "MED-1": "closes", "MED-2": "closes", "MED-3": "closes", "ART-9": "contributes" });
    expect(pull("Fix", "Part of MED-26\nRelated to MED-27")).toEqual({ "MED-26": "contributes", "MED-27": "relates" });
    expect(pull("Fix", "Fixes https://pages.example.com/issues/MED-5 and [MED-6](https://linear.app/t/issue/MED-6/a-b)")).toEqual({ "MED-5": "closes", "MED-6": "closes" });
    expect(pull("Fix", "resolves: med-8")).toEqual({ "MED-8": "closes" });
    expect(pull("Fix", "MED-1とMED-2。Closes MED-3、MED-4")).toEqual({ "MED-3": "closes", "MED-4": "closes" });
    expect(pull("Fix", "Fixes MED-3/MED-4, https://linear.app/t/issue/MED-5/a-b, [MED-6: c](https://linear.app/t/issue/MED-6/c) and MED-7・MED-8")).toEqual(Object.fromEntries([3, 4, 5, 6, 7, 8].map((n) => [`MED-${n}`, "closes"])));
  });
  it("reads an address for the issue it is of, not for those its title names", () => {
    expect(pull("Fix", "Fixes https://linear.app/w/issue/MED-6/follow-up-to-med-3")).toEqual({ "MED-6": "closes" });
    expect(pull("Fix", "Closes https://linear.app/w/issue/MED-6/fix（MED-7は別のPRで直す）")).toEqual({ "MED-6": "closes" });
    expect(pull("Fix", "Closes https://linear.app/w/issue/MED-6/fix-med-3, MED-8")).toEqual({ "MED-6": "closes", "MED-8": "closes" });
    expect(pull("Fix", "Closes [MED-6](https://linear.app/w/issue/MED-6/after-med-3)")).toEqual({ "MED-6": "closes" });
    expect(pull("Follow https://linear.app/w/issue/MED-6/after-med-3 up")).toEqual({ "MED-6": "closes" });
    expect(pull("Read https://example.com/med-3/notes")).toEqual({});
    expect(Object.fromEntries(commitIssues("x\n\nCloses https://linear.app/w/issue/MED-6/after-med-3", KEYS))).toEqual({ "MED-6": "closes" });
  });
  it("lets the description say otherwise about the branch's issue", () => {
    expect(pull("MED-12: first half", "Part of MED-12")).toEqual({ "MED-12": "contributes" });
    expect(pull("MED-12: x", "Skip MED-12", "med-12")).toEqual({});
    expect(pull("Part of MED-12: x", "", "med-12")).toEqual({ "MED-12": "contributes" });
  });
  it("is not taken in by what only looks like it", () => {
    expect(pull("Read UTF-8 and SHA-256, prefix MEDX-1", "", "fix-2")).toEqual({});
    expect(pull("Fix", "`Closes MED-1`\n```\nCloses MED-2\n```\n<!-- Closes MED-3 -->")).toEqual({});
    expect(pull("Fix", "It discloses MED-1. Uncloses MED-2")).toEqual({});
    expect(pull("amed-12 med-12x", "", "comed-12/med-12a")).toEqual({});
  });
  it("reads what people and agents write around a key", () => {
    for (const body of ["**Closes** MED-1", "**Closes:** MED-1", "Closes **MED-1**", "Closes #MED-1", "Closes：MED-1", "修正:Closes MED-1です"]) expect(pull("x", body), body).toEqual({ "MED-1": "closes" });
    expect(pull("x", "Closes MED-1，MED-2")).toEqual({ "MED-1": "closes", "MED-2": "closes" });
    for (const body of ["This does not close MED-1 yet", "It doesn't fix MED-1", "Merged without closing MED-1"]) expect(pull("x", body), body).toEqual({ "MED-1": "contributes" });
    expect(pull("x", "", "release/med-2.3.1")).toEqual({});
  });
  it("ends nothing with a pull request that takes another one back", () => {
    expect(pull('Revert "MED-12: Fix login"', "Reverts o/r#5", "revert-5-kiho/med-12-fix")).toEqual({ "MED-12": "relates" });
    expect(Object.fromEntries(commitIssues('Revert "Fix the bell (closes MED-1)"\n\nThis reverts commit abc.', KEYS))).toEqual({});
  });
  it("needs a word in a commit's message", () => {
    expect(Object.fromEntries(commitIssues("MED-1: do it\n\nFixes MED-2, part of MED-3", KEYS))).toEqual({ "MED-2": "closes", "MED-3": "contributes" });
  });
  it("takes no time over a hostile text", () => {
    const t = cpuTime();
    pull("Fix", "closes ".repeat(20_000) + "MED-1");
    pull("Fix", `closes MED-1${", MED-1".repeat(20_000)}`);
    pull("Fix", `closes ${"https://a".repeat(20_000)}`);
    pull("Fix", "<!--".repeat(50_000));
    pull("Fix", "```\n".repeat(20_001));
    pull("Fix", "closes:https://a.".repeat(17_000));
    pull("Fix", `closes https://a/issue/MED-1/${"MED-2/".repeat(40_000)}`);
    pull("Fix", "closes [MED-1](".repeat(18_000));
    pull(`${"https://a/issue/".repeat(60)}MED-1`, "", "med-".repeat(70));
    expect(cpuTime() - t).toBeLessThan(1500);
  });
});

it("finds the site's pages in a text", () => {
  const id = "0123456789abcdef";
  expect(pageIdsIn(`See https://p.example.com/a/${id}?v=2 and [it](/a/${id}) https://other.example.com/a/${"z".repeat(16)} /a/${"y".repeat(16)}`, "https://p.example.com")).toEqual([id]);
});
