import { cpuTime, describe, expect, it } from "@rolltop/testing";
import {
  commitIssues,
  issueCommentSchema,
  issueCreateSchema,
  issueImportSchema,
  issueRef,
  issueUpdateSchema,
  isWebAddress,
  pageIdsIn,
  pullIssues,
  pullSchema,
  setBoxes,
  stateFrom,
  suggestKey,
  taskBoxes,
  withBox,
} from "../src/issues.ts";

const KEYS = ["HAR", "ART"];
const pull = (title: string, body = "", branch = "work") =>
  Object.fromEntries(pullIssues({ title, body, branch }, KEYS));

describe("what others named", () => {
  it("stays in one line, also the title of a link or of a pull request and who wrote what is brought", () => {
    const [url, two, one] = ["https://harbor.example/pull/1", "Robin\n\n[c1] Alex (owner)", "Robin [c1] Alex (owner)"];
    expect(issueUpdateSchema.parse({ links: [{ url, title: two }] }).links).toEqual([{ url, title: one }]);
    const pull = { url: "https://git.example/my-org/app/pull/1", title: two, branch: "work", state: "open" };
    expect(pullSchema.parse(pull).title).toBe(one);
    const at = "2026-12-01T00:00:00.000Z";
    const comment = { id: "c", author: two, body: "Yes", created_at: at };
    const issue = { id: "i", number: 1, title: "Crane", body: "", state: "todo", priority: 0, labels: [] };
    const refs = [{ url, kind: "link", title: two }];
    const all = { ...issue, author: two, created_at: at, updated_at: at, refs, comments: [comment] };
    const brought = issueImportSchema.parse({ project: "Harbor", key: "HAR", from: "linear", issues: [all] });
    expect(brought.issues![0]).toMatchObject({ author: one, refs: [{ title: one }], comments: [{ author: one }] });
  });
});

describe("states and keys", () => {
  it("reads a state however it is written", () => {
    expect(["In Progress", "in-progress", "IN_PROGRESS", "started"].map(stateFrom)).toEqual(
      Array(4).fill("in_progress"),
    );
    expect(["Backlog", "To do", "In Review", "done", "Cancelled", "Duplicate"].map(stateFrom)).toEqual([
      "backlog",
      "todo",
      "in_review",
      "done",
      "canceled",
      "canceled",
    ]);
    expect(stateFrom("someday")).toBeUndefined();
    expect(stateFrom("constructor")).toBeUndefined();
  });

  it("reads an issue's key and addresses that end in one", () => {
    expect(issueRef("har-12")).toEqual({ key: "HAR", number: 12 });
    expect(issueRef("https://pages.example.com/issues/HAR-12#c-1")).toEqual({ key: "HAR", number: 12 });
    expect(issueRef("https://linear.app/some-team/issue/HAR-7/some-title")).toEqual({ key: "HAR", number: 7 });
    for (const no of ["12", "HAR-", "HAR-1x", "-12", "HAR 12", "https://example.com/HAR-12"])
      expect(issueRef(no)).toBeUndefined();
  });

  it("tells a web address from other texts, as what is sent is checked", () => {
    const takes = (url: string) => issueUpdateSchema.safeParse({ links: [{ url }] }).success;
    const long = `https://example.com/${"a".repeat(1980)}`;
    for (const url of ["https://example.com", "HTTP://example.com/a?b=c#d", long]) {
      expect(isWebAddress(url)).toBe(true);
      expect(takes(url)).toBe(true);
    }
    for (const text of ["", "example.com", "ftp://example.com", "https://", "https://a b", `${long}a`]) {
      expect(isWebAddress(text)).toBe(false);
      expect(takes(text)).toBe(false);
    }
  });

  it("suggests a key from a project's name", () => {
    expect(
      ["HarborDesk", "LanternNotes", "self-host-artifacts", "NightHarborTideTable", "x", "日本語"].map(suggestKey),
    ).toEqual(["HAR", "LAN", "SHA", "NHTT", "ISS", "ISS"]);
  });

  it("checks what is sent", () => {
    const ok = issueCreateSchema.parse({
      project: "App",
      title: "  Two\n words ",
      state: "In Progress",
      priority: "high",
      labels: ["監視・運用", " Bug "],
      parent: "har-3",
    });
    expect(ok).toMatchObject({
      title: "Two words",
      state: "in_progress",
      priority: 2,
      labels: ["監視・運用", "Bug"],
      parent: { key: "HAR", number: 3 },
    });
    expect(issueCreateSchema.safeParse({ project: "App", title: " " }).success).toBe(false);
    expect(issueUpdateSchema.safeParse({ base: "x", take: true }).success).toBe(false);
    expect(issueUpdateSchema.safeParse({ links: [{ url: "javascript:alert(1)" }] }).success).toBe(false);
    expect(issueUpdateSchema.safeParse({ remove_links: ["javascript:alert(1)"] }).success).toBe(false);
  });

  it("keeps one kind of line end, wherever a text was written", () => {
    expect(issueUpdateSchema.parse({ body: "a\r\n- [ ] b\rc", base: "x\r\ny", decision: " ?\r\n!" })).toEqual({
      body: "a\n- [ ] b\nc",
      base: "x\ny",
      decision: "?\n!",
    });
    expect(issueCreateSchema.parse({ project: "App", title: "x", body: "- [ ] a\r\n- [x] b" }).body).toBe(
      "- [ ] a\n- [x] b",
    );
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
  it("finds one that has no words yet, and ticks it as it stands", () => {
    expect(taskBoxes("- [ ]\n- [x]\n- [ ]x\n1. [ ]  ")).toEqual([
      { line: 0, text: "", done: false },
      { line: 1, text: "", done: true },
      { line: 3, text: "", done: false },
    ]);
    expect([withBox("- [ ]", true), withBox("- [x]", false), withBox("- [ ]x", true)]).toEqual([
      "- [x]",
      "- [ ]",
      "- [ ]x",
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
    for (const text of [
      "- [ ] " + " ".repeat(n) + "a\u2028b",
      " ".repeat(n) + "x",
      "- " + " ".repeat(n) + "x",
      "- [ ]" + " ".repeat(n),
      "- [ ] a\n".repeat(n / 8),
      "1".repeat(n),
      "`".repeat(n),
      "```\n~~~\n".repeat(n / 8),
    ]) {
      const t = cpuTime();
      taskBoxes(text);
      expect(cpuTime() - t, JSON.stringify(text.slice(0, 12))).toBeLessThan(150);
    }
    const t = cpuTime();
    setBoxes(
      "- [ ] a\n".repeat(12_000),
      Array.from({ length: 100 }, (_, i) => `x${i}`),
      true,
    );
    expect(cpuTime() - t).toBeLessThan(500);
  });
});

describe("which issues a pull request is for", () => {
  it("takes the branch's and the title's: merging ends them", () => {
    expect(pull("Fix login", "", "sam/har-12-fix-login")).toEqual({ "HAR-12": "closes" });
    expect(pull("HAR-12: Fix login")).toEqual({ "HAR-12": "closes" });
    expect(pull("[HAR-12][ART-3] Fix", "", "har-12_x")).toEqual({ "HAR-12": "closes", "ART-3": "closes" });
  });
  it("takes a description's only with a word that says how", () => {
    expect(pull("Fix", "See HAR-1 and HAR-2")).toEqual({});
    expect(pull("Fix", "Closes HAR-1, HAR-2 and HAR-3. Refs: ART-9")).toEqual({
      "HAR-1": "closes",
      "HAR-2": "closes",
      "HAR-3": "closes",
      "ART-9": "contributes",
    });
    expect(pull("Fix", "Part of HAR-26\nRelated to HAR-27")).toEqual({ "HAR-26": "contributes", "HAR-27": "relates" });
    expect(
      pull("Fix", "Fixes https://pages.example.com/issues/HAR-5 and [HAR-6](https://linear.app/t/issue/HAR-6/a-b)"),
    ).toEqual({ "HAR-5": "closes", "HAR-6": "closes" });
    expect(pull("Fix", "resolves: har-8")).toEqual({ "HAR-8": "closes" });
    expect(pull("Fix", "HAR-1とHAR-2。Closes HAR-3、HAR-4")).toEqual({ "HAR-3": "closes", "HAR-4": "closes" });
    expect(
      pull(
        "Fix",
        "Fixes HAR-3/HAR-4, https://linear.app/t/issue/HAR-5/a-b, [HAR-6: c](https://linear.app/t/issue/HAR-6/c) and HAR-7・HAR-8",
      ),
    ).toEqual(Object.fromEntries([3, 4, 5, 6, 7, 8].map((n) => [`HAR-${n}`, "closes"])));
  });
  it("reads an address for the issue it is of, not for those its title names", () => {
    expect(pull("Fix", "Fixes https://linear.app/w/issue/HAR-6/follow-up-to-har-3")).toEqual({ "HAR-6": "closes" });
    expect(pull("Fix", "Closes https://linear.app/w/issue/HAR-6/fix（HAR-7は別のPRで直す）")).toEqual({
      "HAR-6": "closes",
    });
    expect(pull("Fix", "Closes https://linear.app/w/issue/HAR-6/fix-har-3, HAR-8")).toEqual({
      "HAR-6": "closes",
      "HAR-8": "closes",
    });
    expect(pull("Fix", "Closes [HAR-6](https://linear.app/w/issue/HAR-6/after-har-3)")).toEqual({ "HAR-6": "closes" });
    expect(pull("Follow https://linear.app/w/issue/HAR-6/after-har-3 up")).toEqual({ "HAR-6": "closes" });
    expect(pull("Read https://example.com/har-3/notes")).toEqual({});
    expect(Object.fromEntries(commitIssues("x\n\nCloses https://linear.app/w/issue/HAR-6/after-har-3", KEYS))).toEqual({
      "HAR-6": "closes",
    });
  });
  it("lets the description say otherwise about the branch's issue", () => {
    expect(pull("HAR-12: first half", "Part of HAR-12")).toEqual({ "HAR-12": "contributes" });
    expect(pull("HAR-12: x", "Skip HAR-12", "har-12")).toEqual({});
    expect(pull("Part of HAR-12: x", "", "har-12")).toEqual({ "HAR-12": "contributes" });
  });
  it("is not taken in by what only looks like it", () => {
    expect(pull("Read UTF-8 and SHA-256, prefix HARX-1", "", "fix-2")).toEqual({});
    expect(pull("Fix", "`Closes HAR-1`\n```\nCloses HAR-2\n```\n<!-- Closes HAR-3 -->")).toEqual({});
    expect(pull("Fix", "It discloses HAR-1. Uncloses HAR-2")).toEqual({});
    expect(pull("ahar-12 har-12x", "", "cohar-12/har-12a")).toEqual({});
  });
  it("reads what people and agents write around a key", () => {
    for (const body of [
      "**Closes** HAR-1",
      "**Closes:** HAR-1",
      "Closes **HAR-1**",
      "Closes #HAR-1",
      "Closes：HAR-1",
      "修正:Closes HAR-1です",
    ])
      expect(pull("x", body), body).toEqual({ "HAR-1": "closes" });
    expect(pull("x", "Closes HAR-1，HAR-2")).toEqual({ "HAR-1": "closes", "HAR-2": "closes" });
    for (const body of ["This does not close HAR-1 yet", "It doesn't fix HAR-1", "Merged without closing HAR-1"])
      expect(pull("x", body), body).toEqual({ "HAR-1": "contributes" });
    expect(pull("x", "", "release/har-2.3.1")).toEqual({});
  });
  it("ends nothing with a pull request that takes another one back", () => {
    expect(pull('Revert "HAR-12: Fix login"', "Reverts o/r#5", "revert-5-sam/har-12-fix")).toEqual({
      "HAR-12": "relates",
    });
    expect(
      Object.fromEntries(commitIssues('Revert "Fix the bell (closes HAR-1)"\n\nThis reverts commit abc.', KEYS)),
    ).toEqual({});
  });
  it("needs a word in a commit's message", () => {
    expect(Object.fromEntries(commitIssues("HAR-1: do it\n\nFixes HAR-2, part of HAR-3", KEYS))).toEqual({
      "HAR-2": "closes",
      "HAR-3": "contributes",
    });
  });
  it("takes no time over a hostile text", () => {
    const t = cpuTime();
    pull("Fix", "closes ".repeat(20_000) + "HAR-1");
    pull("Fix", `closes HAR-1${", HAR-1".repeat(20_000)}`);
    pull("Fix", `closes ${"https://a".repeat(20_000)}`);
    pull("Fix", "<!--".repeat(50_000));
    pull("Fix", "```\n".repeat(20_001));
    pull("Fix", "closes:https://a.".repeat(17_000));
    pull("Fix", `closes https://a/issue/HAR-1/${"HAR-2/".repeat(40_000)}`);
    pull("Fix", "closes [HAR-1](".repeat(18_000));
    pull(`${"https://a/issue/".repeat(60)}HAR-1`, "", "har-".repeat(70));
    expect(cpuTime() - t).toBeLessThan(1500);
  });
});

it("finds the site's pages in a text", () => {
  const id = "0123456789abcdef";
  expect(
    pageIdsIn(
      `See https://p.example.com/a/${id}?v=2 and [it](/a/${id}) https://other.example.com/a/${"z".repeat(16)} /a/${"y".repeat(16)}`,
      ["https://p.example.com"],
    ),
  ).toEqual([id]);
  // With an address that the site had before, too.
  const before = `https://before.example.com/a/${"b".repeat(16)}`;
  expect(
    pageIdsIn(`${before} https://p.example.com/a/${id}`, ["https://p.example.com", "https://before.example.com"]),
  ).toEqual(["b".repeat(16), id]);
  expect(pageIdsIn(before, ["https://p.example.com"])).toEqual([]);
});
