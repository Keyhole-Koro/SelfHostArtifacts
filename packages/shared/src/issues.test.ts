import { describe, expect, it } from "vitest";
import { commitIssues, issueCreateSchema, issueRef, issueUpdateSchema, pageIdsIn, pullIssues, setBoxes, stateFrom, suggestKey, taskBoxes } from "./issues.ts";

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
  it("needs a word in a commit's message", () => {
    expect(Object.fromEntries(commitIssues("MED-1: do it\n\nFixes MED-2, part of MED-3", KEYS))).toEqual({ "MED-2": "closes", "MED-3": "contributes" });
  });
  it("takes no time over a hostile text", () => {
    const t = Date.now();
    pull("Fix", "closes ".repeat(20_000) + "MED-1");
    pull("Fix", `closes MED-1${", MED-1".repeat(20_000)}`);
    pull("Fix", `closes ${"https://a".repeat(20_000)}`);
    pull("Fix", "<!--".repeat(50_000));
    pull("Fix", "```\n".repeat(20_001));
    expect(Date.now() - t).toBeLessThan(1500);
  });
});

it("finds the site's pages in a text", () => {
  const id = "0123456789abcdef";
  expect(pageIdsIn(`See https://p.example.com/a/${id}?v=2 and [it](/a/${id}) https://other.example.com/a/${"z".repeat(16)} /a/${"y".repeat(16)}`, "https://p.example.com")).toEqual([id]);
});
