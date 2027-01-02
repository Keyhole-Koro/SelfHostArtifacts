import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type IssueCommentView,
  type IssueDetail,
  type IssueQuestion,
  type IssueSummary,
  issueCommentSchema,
  issueCreateSchema,
  issueUpdateSchema,
  milestoneSchema,
  pullSchema,
  type TrackerSummary,
} from "@codesk/shared";
import { afterEach, beforeEach, describe, expect, it, mock } from "@codesk/testing";
import { runCommand } from "../src/commands.ts";
import { workingBranch } from "../src/git.ts";
import { withEdits } from "../src/issues/edit.ts";
import { formatIssue, issueLine } from "../src/issues/format.ts";
import { pullOf } from "../src/issues/sync.ts";
import { type CliFixture, cliFixture, type Reply, useProfile } from "./cli-fixture.ts";
import { agent } from "./mcp-fixture.ts";

/** A site with one project, Deck, that has the issue DEC-1. It checks what it is sent against the real schemas and keeps it in `sent`. */
let f: CliFixture;
let sent: { method: string; path: string; body: Record<string, unknown> }[];
let detail: IssueDetail;
/** What it answers to a change, or only to one of this path, instead of making it. */
let refuse: { status: number; code: string; message: string; path?: string } | undefined;
/** The project keeps issues already. */
let begun = true;
/** The site breaks off when a picture is asked for. */
let breaks = false;
const PICTURE = Buffer.from("89504e470d0a1a0a00", "hex");

const summary = (more: Partial<IssueSummary> = {}): IssueSummary => ({
  key: "DEC-1",
  url: `${f.origin}/issues/DEC-1`,
  project: "Deck",
  title: "The bell rings twice",
  state: "todo",
  priority: 0,
  labels: [],
  decision_since: null,
  questions: [],
  reviewed_at: null,
  receiver: null,
  accepted_at: null,
  accepted_by: null,
  milestone: null,
  parent: null,
  branch: null,
  blocked_by: [],
  pulls: [],
  boxes: null,
  parts: null,
  comments: 0,
  work: [],
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-02T00:00:00.000Z",
  closed_at: null,
  ...more,
});
const whole = (more: Partial<IssueDetail> = {}): IssueDetail => ({
  ...summary(),
  body: "",
  author: "laptop",
  by_agent: true,
  started_at: null,
  parent_issue: null,
  parts_list: [],
  blocks: [],
  blocked_by_list: [],
  related: [],
  duplicate_of: [],
  duplicates: [],
  links: [],
  comment_list: [],
  ...more,
});
const NOON = "2026-12-02T12:00:00.000Z";
const question = (id: string, body: string, choices: string[] = []): IssueQuestion => ({
  id,
  to: null,
  body,
  choices,
  recommended: null,
  author: "laptop",
  asked_at: NOON,
  as_of: NOON,
});
const said = (id: string, body: string, more: Partial<IssueCommentView> = {}): IssueCommentView => ({
  id,
  reply_to: null,
  author: "x",
  by_agent: false,
  by_owner: true,
  via: null,
  agent_of: null,
  body,
  asks: false,
  choices: [],
  recommended: null,
  settled: false,
  answers: false,
  reports: false,
  created_at: NOON,
  edited_at: null,
  ...more,
});
const deck: TrackerSummary = {
  project: "Deck",
  key: "DEC",
  url: "https://site/issues?project=Deck",
  open: 1,
  deciding: 0,
  milestones: [
    { name: "Beta", due: "2027-01-31", closed: false, done: 1, total: 3 },
    { name: "Alpha", due: null, closed: true, done: 2, total: 2 },
  ],
  labels: ["Bug"],
};

/** What it says to a request: the path is that after /api/v1, and `json` what was sent. */
function answer(method: string, path: string, json: Record<string, unknown>): Reply | "hang up" {
  const check = (schema: { safeParse(v: unknown): { success: boolean; error?: { message: string } } }) => {
    const r = schema.safeParse(json);
    if (!r.success) throw new Error(`The site would refuse this: ${r.error!.message}\n${JSON.stringify(json)}`);
  };
  if (refuse && method !== "GET" && (refuse.path ?? path) === path)
    return { status: refuse.status, json: { error: { code: refuse.code, message: refuse.message } } };
  if (path === "/issues/trackers") return { json: { trackers: [deck] } };
  if (path === "/issues/pulse") return { json: { v: "2026-12-24T01:02:03.004Z" } };
  if (path === "/issues/milestones") {
    check(milestoneSchema);
    const { name, due = null, closed = false } = json;
    return { status: 201, json: { project: "Deck", name, due, closed, created: true } };
  }
  if (path === "/issues/files" && !begun)
    return { status: 404, json: { error: { code: "not_found", message: "The project Deck keeps no issues yet." } } };
  if (path === "/issues/files") return { status: 201, json: { path: `/issues/files/${json["sha256"] as string}.png` } };
  if (path.startsWith("/issues/files/")) return breaks ? "hang up" : { picture: PICTURE };
  if (path === "/issues/pulls") {
    const pulls = (json["pulls"] as unknown[]).map((p) => pullSchema.parse(p));
    const closes = [{ key: "DEC-1", state: "done", relation: "closes" }];
    return { json: { pulls: pulls.map((p) => ({ url: p.url, issues: p.title.includes("DEC-1") ? closes : [] })) } };
  }
  if (path === "/blobs/check") return { json: { missing: json["hashes"] } };
  if (path.startsWith("/blobs/")) return { json: {} };
  if (method === "GET" && /^\/issues(\?|$)/.test(path)) {
    const mine = ["Deck", null].includes(new URLSearchParams(path.split("?")[1] ?? "").get("project"));
    return {
      json: {
        issues: mine ? [summary({ priority: 2, labels: ["Bug"], decision_since: "2026-12-02T00:00:00.000Z" })] : [],
        counts: { backlog: 0, todo: mine ? 1 : 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 },
        more: false,
      },
    };
  }
  if (method === "GET" && path === "/issues/DEC-1") return { json: detail };
  if (method === "POST" && path === "/issues") {
    check(issueCreateSchema);
    begun ||= json["key"] !== undefined;
    return { status: 201, json: { issue: summary({ title: json["title"] as string }), notes: [] } };
  }
  if (method === "PATCH" && path === "/issues/DEC-1") {
    check(issueUpdateSchema);
    return { json: { issue: summary({ state: (json["state"] as "todo" | undefined) ?? "todo" }), notes: [] } };
  }
  if (method === "PATCH" && path.startsWith("/issues/DEC-1/comments/"))
    return { json: { issue: summary(), notes: [] } };
  if (method === "POST" && path === "/issues/DEC-1/comments") {
    check(issueCommentSchema);
    const issue = summary(json["ask"] ? { decision_since: "2026-12-02T00:00:00.000Z" } : {});
    return { status: 201, json: { id: "c1", url: `${f.origin}/issues/DEC-1#c-c1`, issue } };
  }
  return { status: 404, json: { error: { code: "not_found", message: `There is no ${path}` } } };
}

beforeEach(async () => {
  sent = [];
  refuse = undefined;
  begun = true;
  breaks = false;
  f = await cliFixture((method, url, body) => {
    const path = url.replace("/api/v1", "");
    // What is PUT is the bytes of a picture.
    const json = body && method !== "PUT" ? JSON.parse(body) : {};
    sent.push({ method, path, body: json });
    return answer(method, path, json);
  });
  detail = whole({ body: "It rings.\n\n- [ ] Look\n- [ ] Fix" });
  useProfile(f);
  process.env["CODESK_PROJECT"] = "Deck";
});

afterEach(() => {
  delete process.env["CODESK_PROJECT"];
  mock.restoreAll();
  return f.close();
});

const changes = () => sent.filter((x) => x.method !== "GET");
const picture = (name = "shot.png") => {
  const path = join(mkdtempSync(join(f.work, "picture-")), name);
  writeFileSync(path, PICTURE);
  return path;
};

/** Runs `codesk issue …` and gives what it prints. */
async function run(...args: string[]): Promise<string> {
  const lines: string[] = [];
  const log = mock.method(console, "log", (x: string) => void lines.push(x));
  try {
    await runCommand(["issue", ...args]);
  } finally {
    log.mock.restore();
  }
  return lines.join("\n");
}

describe("codesk issue", () => {
  it("lists the issues of the repository's project, or of all, by what is asked", async () => {
    expect(await run()).toBe(
      "DEC-1 [Todo] The bell rings twice  (waits for your decision; high; Bug)\n\nDeck: 1 Todo.",
    );
    await run(
      "list",
      "rings",
      "twice",
      "--state",
      "in_progress,todo",
      "--label",
      "Bug",
      "--label",
      "Infra",
      "--labels",
      "a,b",
      "--milestone",
      "none",
      "--waiting",
      "--limit",
      "5",
      "--parent",
      "7",
    );
    await run("list", "--everywhere", "--all");
    await run("list", "--everywhere");
    expect(sent.filter((x) => /^\/issues(\?|$)/.test(x.path)).map((x) => decodeURIComponent(x.path))).toEqual([
      "/issues?project=Deck",
      "/issues?project=Deck&state=in_progress,todo&label=Bug,Infra,a,b&milestone=none&parent=DEC-7&q=rings+twice&deciding=1&limit=5",
      "/issues?state=all",
      "/issues",
    ]);
    expect(await run("list", "--project", "Other")).toBe(
      "The project Other keeps no issues. These do: Deck (DEC, 1 open).",
    );
    expect(JSON.parse(await run("list", "--json"))).toMatchObject({
      project: "Deck",
      more: false,
      issues: [{ key: "DEC-1" }],
    });
    await expect(run("list", "--limit", "many")).rejects.toThrow("--limit takes a number.");
  });

  it("shows one by its key, its number or its address", async () => {
    for (const as of [["DEC-1"], ["dec-1"], ["1"], ["show", "#1"], [`${f.origin}/issues/DEC-1`]])
      expect(await run(...as)).toMatch(/^DEC-1 The bell rings twice\nTodo · Deck · /);
    await expect(run("wat")).rejects.toThrow('there is no "wat"');
    await expect(run("show")).rejects.toThrow("Usage: codesk issue show <key>");
    process.env["CODESK_PROJECT"] = "";
    await expect(run("1")).rejects.toThrow('"1" is not an issue; write one as HAR-12.');
  });

  it("makes one with all that belongs to it", async () => {
    expect(
      await run(
        "new",
        "A",
        "title",
        "--body",
        "Text",
        "--state",
        "backlog",
        "--priority",
        "low",
        "--labels",
        "Bug, 監視・運用",
        "--parent",
        "DEC-1",
        "--milestone",
        "Beta",
        "--blocked-by",
        "DEC-2",
        "--link",
        "https://a.example/x",
        "--ask",
        "Which?",
        "--choice",
        "A, or so",
        "--choice",
        "B",
        "--recommend",
        "B",
      ),
    ).toMatch(/^Made: DEC-1 \[Todo\] A title/);
    expect(changes()).toEqual([
      {
        method: "POST",
        path: "/issues",
        body: {
          project: "Deck",
          title: "A title",
          body: "Text",
          state: "backlog",
          priority: "low",
          labels: ["Bug", "監視・運用"],
          parent: "DEC-1",
          milestone: "Beta",
          blocked_by: ["DEC-2"],
          links: [{ url: "https://a.example/x" }],
          decision: "Which?",
          choices: ["A, or so", "B"],
          recommended: "B",
        },
      },
    ]);
    process.env["CODESK_PROJECT"] = "";
    await expect(run("new", "x")).rejects.toThrow("Name the project the issue belongs to");
  });

  it("sends only what is to change, and takes values away with none", async () => {
    await run(
      "edit",
      "DEC-1",
      "--state",
      "in_review",
      "--add-label",
      "Bug",
      "--add-label",
      "Infra",
      "--parent",
      "none",
      "--milestone",
      "none",
      "--check",
      "Look",
    );
    await run("done", "DEC-1");
    await run("done", "DEC-1", "--state", "canceled");
    // What edit takes can come along; one that says the same as another is given up, which the site does by itself.
    await run("done", "DEC-1", "--body", "Fixed by hand");
    await run("done", "DEC-1", "--duplicate-of", "DEC-2");
    expect(changes().map((x) => x.body)).toEqual([
      { state: "in_review", add_labels: ["Bug", "Infra"], parent: null, milestone: null, check: ["Look"] },
      { state: "done" },
      { state: "canceled" },
      { state: "done", body: "Fixed by hand" },
      { duplicate_of: "DEC-2" },
    ]);
    await expect(run("edit", "DEC-1")).rejects.toThrow("with what to change");
  });

  it("hands over what was made with a report, and finds what was received since", async () => {
    const file = join(mkdtempSync(join(f.work, "report-")), "report.md");
    writeFileSync(file, "It rings **once**.\n");
    await run("edit", "DEC-1", "--check", "Look", "--report", "It rings once.");
    await run("edit", "DEC-1", "--report-file", file);
    expect(changes().map((x) => x.body)).toEqual([
      { check: ["Look"], report: "It rings once." },
      { report: "It rings **once**.\n" },
    ]);
    await expect(run("edit", "DEC-1", "--report", "x", "--report-file", file)).rejects.toThrow(
      "Give the report with --report or with --report-file, not both.",
    );
    await run("list", "--accepted");
    expect(sent.at(-1)!.path).toBe("/issues?project=Deck&accepted=1");
  });

  it("says with it who has checked it, and names what only a person can tell", async () => {
    const file = join(mkdtempSync(join(f.work, "tries-")), "tries.json");
    const tries = [{ title: "Ring it", expect: "It is loud", device: "iPhone" }];
    writeFileSync(file, JSON.stringify(tries));
    await run("edit", "DEC-1", "--report", "It rings.", "--checked", "Sam heard it.", "--tries-file", file);
    expect(changes().at(-1)!.body).toEqual({ report: "It rings.", checked: "Sam heard it.", tries });
    for (const wrong of ["Ring it", '{"title": "Ring it"}']) {
      writeFileSync(file, wrong);
      await expect(run("edit", "DEC-1", "--tries-file", file)).rejects.toThrow(
        '--tries-file takes a file with JSON: [{"title"',
      );
    }
    writeFileSync(file, "[]");
    // The site in this test is as one before 1.2.0: it does not say what there is to try.
    expect(await run("edit", "DEC-1", "--tries-file", file)).toContain("This site is older than CoDesk 1.2.0");
    expect(changes().at(-1)!.body).toEqual({ tries: [] });
  });

  it("refuses what it would not do, and says what does it", async () => {
    const refused = async (...args: string[]) =>
      run(...args).then(
        () => "nothing",
        (e: Error) => e.message,
      );
    const all: [string[], string][] = [
      [
        ["DEC-1", "--state", "done"],
        "`codesk issue show` does not take --state: `codesk issue edit DEC-1 --state …` changes it.",
      ],
      [["DEC-1", "done"], "Write what to do first: codesk issue done DEC-1"],
      [
        ["done", "DEC-1", "fixed", "it"],
        '`codesk issue done` takes one issue; what is "fixed it"? To say something under it: codesk issue comment DEC-1 <text…>',
      ],
      [
        ["edit", "DEC-1", "--label", "Bug"],
        "`codesk issue edit` does not take --label: --add-label adds one, --labels a,b sets them all.",
      ],
      [
        ["comment", "DEC-1", "x", "--ask", "Which?"],
        "`codesk issue comment` does not take --ask: `codesk issue ask <key> <question…> [--choice <c>]…` asks the owner.",
      ],
      [["comment", "DEC-1", "x", "--recommend", "A"], "[--choice <c>]…` asks one."],
      [
        ["list", "--priority", "urgent"],
        "`codesk issue list` does not take --priority: it takes --project, --everywhere, --state, --all, --label, --labels, --milestone, --parent, --waiting, --reviewed, --accepted, --since, --limit.",
      ],
      [["start", "DEC-1", "--state", "todo"], "`codesk issue start` does not take --state"],
      [["ask", "DEC-1", "Which?", "--as-me"], "`codesk issue ask` does not take --as-me"],
      [
        ["answer", "DEC-1", "A", "--reply-to", "c1"],
        "`codesk issue answer` does not take --reply-to: --question says which question it answers.",
      ],
      [["projects", "--project", "Deck"], "`codesk issue projects` does not take --project: it takes none."],
      [["edit", "DEC-1", "--state", "todo", "--state", "done"], "--state is there twice; give it once."],
      [["list", "--all", "--state", "done"], "list takes --state or --all"],
      [["comment", "DEC-1", "x", "--body", "y"], "Give the text once: as words, or with --body or --body-file."],
      [["new", "x", "--title", "y"], "Give the title once: as words, or with --title."],
      [["new", "x", "--body", "y", "--body-file", "z"], "Give the text with --body or with --body-file, not both."],
      [["comment", "DEC-1", " "], "Usage: codesk issue comment <key> <text…>."],
      [["comment", "DEC-1", "x", "--edit", "c1", "--as-me"], "An edit only changes what the comment says"],
      [["comment", "--edit", "c1", "--recommend", "A"], "Usage: codesk issue comment <key> --edit <id> [<text…>]"],
      [["comment", "DEC-1", "--edit", "c1", "--picture", "x.png"], "give the whole text of the comment with them"],
      [["milestone", "Beta", "--closed", "--reopen"], "Give --closed or --reopen, not both."],
      [["sync", "my/repo"], "Usage: codesk issue sync [--repo <owner/name>] [--limit n]."],
      [["import", "linear"], "Usage: codesk issue import linear --team <KEY>"],
      [["constructor"], 'there is no "constructor"'],
    ];
    for (const [args, why] of all) expect(await refused(...args), args.join(" ")).toContain(why);
    // Choices without a question the site refuses, and advice that is none of them.
    expect(await refused("edit", "DEC-1", "--title", "x", "--choice", "A")).toContain(
      "choices are for a question; there is none",
    );
    expect(await refused("edit", "DEC-1", "--ask", "Which?", "--choice", "A", "--recommend", "B")).toContain(
      "recommended has to be one of the choices, word for word",
    );
    expect(sent.filter((x) => x.path !== "/issues/DEC-1")).toEqual([]);
  });

  it("starts one on the branch one is on, but not on the main one", async () => {
    const repo = mkdtempSync(join(f.work, "repo-"));
    const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { stdio: "ignore" });
    git("init", "-b", "main");
    expect(workingBranch(repo)).toBeUndefined();
    git("checkout", "-b", "feat/dec-1-bell");
    expect(workingBranch(repo)).toBe("feat/dec-1-bell");
    mock.method(process, "cwd", () => repo);
    await run("start", "DEC-1");
    await run("start", "DEC-1", "--branch", "x", "--take");
    await run("start", "DEC-1", "--priority", "high", "--branch", "none");
    git("checkout", "-b", "main");
    expect(await run("start", "DEC-1")).toContain("You are on no branch of its own");
    expect(changes().map((x) => x.body)).toEqual([
      { state: "in_progress", branch: "feat/dec-1-bell" },
      { state: "in_progress", branch: "x", take: true },
      { state: "in_progress", branch: null, priority: "high" },
      { state: "in_progress" },
    ]);
  });

  it("asks, answers in the person's name, and comments", async () => {
    await run("ask", "DEC-1", "Which", "bell?", "--choice", "Brass", "--choice", "Tin", "--recommend", "Tin");
    await run("edit", "DEC-1", "--ask", "Now?", "--choice", "Yes", "--choice", "No", "--recommend", "Yes");
    await run("comment", "DEC-1", "By", "me", "--as-me", "--reply-to", "c0");
    await run("comment", "DEC-1", "Kim", "takes", "brass.", "--settles", "--reply-to", "q1");
    await run("comment", "DEC-1", "Better", "--edit", "c1");
    await run("comment", "DEC-1", "Now?", "--edit", "q1", "--choice", "Yes", "--choice", "No", "--recommend", "No");
    await run("comment", "DEC-1", "--edit", "q1", "--recommend", "Yes");
    await run("comment", "DEC-1", "![x](shot.png)", "--edit", "c1", "--picture", picture());
    expect(
      changes()
        .filter((x) => x.path.startsWith("/issues/DEC-1"))
        .map((x) => [x.path, x.body]),
    ).toEqual([
      ["/issues/DEC-1/comments", { body: "Which bell?", ask: true, choices: ["Brass", "Tin"], recommended: "Tin" }],
      ["/issues/DEC-1", { decision: "Now?", choices: ["Yes", "No"], recommended: "Yes" }],
      ["/issues/DEC-1/comments", { body: "By me", as_me: true, reply_to: "c0" }],
      ["/issues/DEC-1/comments", { body: "Kim takes brass.", settles: true, reply_to: "q1" }],
      ["/issues/DEC-1/comments/c1", { body: "Better" }],
      ["/issues/DEC-1/comments/q1", { body: "Now?", choices: ["Yes", "No"], recommended: "No" }],
      ["/issues/DEC-1/comments/q1", { recommended: "Yes" }],
      ["/issues/DEC-1/comments/c1", { body: expect.stringMatching(/^!\[x\]\(\/issues\/files\/[0-9a-f]{64}\.png\)$/) }],
    ]);
  });

  it("answers the question that is asked, and never one that was not read", async () => {
    detail = whole({
      decision_since: NOON,
      questions: [question("q1", "Which bell?\nI would take brass.", ["Brass", "Tin"])],
    });
    expect(await run("answer", "DEC-1", "Brass.")).toMatch(/^Decided — Which bell\?: http/);
    detail = whole({
      decision_since: NOON,
      questions: [
        { ...question("q1", "Which bell?", ["Brass", "Tin"]), recommended: "Tin" },
        question("q2", "Paint it?"),
      ],
    });
    await expect(run("answer", "DEC-1", "Yes")).rejects.toThrow(
      "DEC-1 asks 2 things. Say with --question which one this answers:\n  q1  Which bell?  (Brass / Tin (recommended))\n  q2  Paint it?",
    );
    expect(await run("answer", "DEC-1", "Yes", "--question", "q2")).toMatch(/^Decided — Paint it\?: /);
    // One who has read it says when, and nothing has to be asked first.
    const before = sent.length;
    expect(
      JSON.parse(await run("answer", "DEC-1", "No", "--question", "q2@2026-12-01T00:00:00.000Z", "--json")),
    ).toMatchObject({ id: "c1", issue: { key: "DEC-1" } });
    expect(sent.length).toBe(before + 1);
    // Put on top by the owner, without a question; and one that is no more open, of which the site says why.
    detail = whole({ decision_since: NOON });
    await run("answer", "DEC-1", "Go.");
    await run("answer", "DEC-1", "Go.", "--question", "gone");
    const says = { as_me: true, decides: true };
    expect(changes().map((x) => x.body)).toEqual([
      { ...says, body: "Brass.", reply_to: "q1", as_of: NOON },
      { ...says, body: "Yes", reply_to: "q2", as_of: NOON },
      { ...says, body: "No", reply_to: "q2", as_of: "2026-12-01T00:00:00.000Z" },
      { ...says, body: "Go." },
      { ...says, body: "Go.", reply_to: "gone" },
    ]);
  });

  it("tells the site of what gh says about pull requests, but for those from forks", async () => {
    const bin = mkdtempSync(join(f.work, "bin-"));
    const pull = (number: number, more: object) => ({
      url: `https://github.com/o/r/pull/${number}`,
      title: `No. ${number}`,
      body: "",
      headRefName: "x",
      headRefOid: "4f1c2d3",
      changedFiles: 2,
      additions: 12,
      deletions: 4,
      baseRefName: "main",
      state: "OPEN",
      isDraft: false,
      isCrossRepository: false,
      createdAt: "2026-11-01T00:00:00Z",
      mergedAt: null,
      closedAt: null,
      updatedAt: `2026-12-0${number}T00:00:00Z`,
      author: { login: "octo" },
      ...more,
    });
    const pulls = [
      pull(3, {}),
      pull(2, {
        title: "DEC-1: x",
        state: "MERGED",
        mergedAt: "2026-11-05T00:00:00Z",
        closedAt: "2026-11-05T00:00:00Z",
      }),
      pull(4, { title: "DEC-1", isCrossRepository: true }),
      pull(1, { state: "CLOSED", closedAt: "2026-11-03T00:00:00Z" }),
    ];
    writeFileSync(
      join(bin, "gh"),
      `#!/bin/sh\ncase "$1" in repo) echo '{"nameWithOwner":"o/r","defaultBranchRef":{"name":"main"}}';; pr) cat <<'END'\n${JSON.stringify(pulls)}\nEND\n;; esac\n`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    const path = process.env["PATH"];
    process.env["PATH"] = `${bin}:${path}`;
    try {
      expect(await run("sync")).toBe(
        "Read 3 pull requests of o/r; belonging to issues: 1.\nhttps://github.com/o/r/pull/2  DEC-1 [Done]",
      );
    } finally {
      process.env["PATH"] = path;
    }
    const told = changes().flatMap((x) => x.body["pulls"] as { url: string; state: string; since: string }[]);
    expect(told.map((p) => [p.url.at(-1), p.state, p.since])).toEqual([
      ["1", "closed", "2026-11-03T00:00:00Z"],
      ["2", "merged", "2026-11-05T00:00:00Z"],
      ["3", "open", "2026-11-01T00:00:00Z"],
    ]);
  });

  it("makes milestones", async () => {
    expect(await run("milestone", "Winter", "storms", "--due", "2027-01-31")).toBe(
      'Made: the milestone "Winter storms" of Deck, due 2027-01-31.',
    );
    await run("milestone", "Beta", "--due", "none", "--reopen");
    expect(changes().map((x) => x.body)).toEqual([
      { name: "Winter storms", project: "Deck", due: "2027-01-31" },
      { name: "Beta", project: "Deck", due: null, closed: false },
    ]);
    expect(await run("projects")).toBe(
      "Deck (DEC-…): 1 open  https://site/issues?project=Deck\n  Milestones: Beta (1/3, due 2027-01-31)\n  Labels: Bug",
    );
  });

  it("tells whether anything changed since it was asked last", async () => {
    expect([await run("pulse"), JSON.parse(await run("pulse", "--json"))]).toEqual([
      "2026-12-24T01:02:03.004Z",
      { v: "2026-12-24T01:02:03.004Z" },
    ]);
  });

  it("shows pictures where the text has them, and sends no file that only the text names", async () => {
    const [shown, other] = [picture("a shot.png"), picture("other.png")];
    await run("new", "x", "--body", `![a](a shot.png) and ![b](${other}) and ![c](/etc/hostname)`, "--picture", shown);
    const at = /\/issues\/files\/[0-9a-f]{64}\.png/;
    const body = sent.find((x) => x.path === "/issues")!.body["body"] as string;
    expect(body.replace(at, "HERE")).toBe(`![a](HERE) and ![b](${other}) and ![c](/etc/hostname)`);
    expect(sent.filter((x) => x.path.startsWith("/blobs/") && x.method === "PUT")).toHaveLength(1);
    sent = [];
    // In the drawing of a diagram, too
    await run("comment", "DEC-1", '<image href="other.png" width="700"/>', "--picture", other);
    expect((changes().at(-1)!.body as { body: string }).body.replace(at, "HERE")).toBe(
      '<image href="HERE" width="700"/>',
    );
    sent = [];
    await run("edit", "DEC-1", "--picture", other);
    expect(changes().at(-1)!.body).toEqual({
      body: expect.stringMatching(
        /^It rings\.\n\n- \[ \] Look\n- \[ \] Fix\n\n!\[other\.png\]\(\/issues\/files\/[0-9a-f]{64}\.png\)$/,
      ),
      base: detail.body,
    });
    sent = [];
    await expect(run("comment", "DEC-1", "x", "--picture", shown, "--picture", "/nope.png")).rejects.toThrow(
      "The picture /nope.png does not exist.",
    );
    expect(changes()).toEqual([]);
  });

  it("starts the issues of a project with one that has a picture", async () => {
    begun = false;
    const first = ["new", "x", "--key", "DEC", "--body", "See ![it](shot.png)."];
    await expect(run(...first, "--picture", "/nope.png")).rejects.toThrow("The picture /nope.png does not exist.");
    expect(sent).toEqual([]);

    expect(await run(...first, "--picture", picture())).toMatch(/^Made: DEC-1 /);
    // The picture has to wait until there is an issue.
    const made = changes().filter((x) => x.path === "/issues" || x.path.startsWith("/issues/"));
    expect(made.map((x) => `${x.method} ${x.path}`)).toEqual([
      "POST /issues",
      "POST /issues/files",
      "PATCH /issues/DEC-1",
    ]);
    expect(made[0]!.body).toEqual({ project: "Deck", title: "x", key: "DEC", body: "See ![it](shot.png)." });
    expect(made[2]!.body).toEqual({
      body: expect.stringMatching(/^See !\[it\]\(\/issues\/files\/[0-9a-f]{64}\.png\)\.$/),
      base: "See ![it](shot.png).",
    });

    refuse = { status: 500, code: "internal", message: "Something went wrong.", path: "/issues/files" };
    await expect(run(...first, "--picture", picture())).rejects.toThrow(
      "DEC-1 is made, but its pictures are not in it yet: Something went wrong.",
    );
  });

  it("says what the site says when it refuses", async () => {
    refuse = { status: 409, code: "taken", message: "DEC-1 is already in progress on the branch feat/other." };
    await expect(run("start", "DEC-1", "--branch", "x")).rejects.toThrow(
      "DEC-1 is already in progress on the branch feat/other.",
    );
  });
});

describe("issues for agents", () => {
  it("come with how to work with them", async () => {
    const { client } = await agent();
    expect(client.getInstructions()).toMatch(/call issue_update with state in_progress and your branch/);
    const tools = (await client.listTools()).tools.filter((t) => t.name.startsWith("issue_"));
    expect(tools.map((t) => t.name)).toEqual([
      "issue_list",
      "issue_read",
      "issue_next",
      "issue_create",
      "issue_update",
      "issue_comment",
      "issue_milestone",
    ]);
  });

  it("are listed with what the project uses", async () => {
    const { call } = await agent();
    const text = await call("issue_list", { query: "bell", waiting: true });
    expect(text).toContain("DEC-1 [Todo] The bell rings twice  (waits for the user's decision; high; Bug)");
    expect(text).toContain("Milestones: Beta (1/3, due 2027-01-31)\n  Labels: Bug");
    expect(text).not.toContain("Alpha");
    expect(await call("issue_list", { project: "all" })).toContain("Deck (DEC): 1 open");
    expect(await call("issue_list", { project: "Other" })).toBe(
      "The project Other keeps no issues. These do: Deck (DEC, 1 open).",
    );
  });

  it("are read whole, with their pictures to open", async () => {
    const name = `${"a".repeat(64)}.png`;
    detail = whole({
      body: `See ![x](/issues/files/${name})`,
      decision_since: NOON,
      questions: [question("q1", "Which?", ["A", "B"])],
      comment_list: [
        said("q0", "And this?", {
          author: "laptop",
          by_agent: true,
          by_owner: false,
          agent_of: "Alex",
          asks: true,
          settled: true,
        }),
        said("q1", "Which?", {
          author: "laptop",
          by_agent: true,
          by_owner: false,
          agent_of: "Alex",
          asks: true,
          choices: ["A", "B"],
          recommended: "B",
        }),
      ],
    });
    const { call } = await agent();
    const text = await call("issue_read", { issue: "DEC-1" });
    expect(text).toMatch(/Waits for the user's decision since .*; the question is comment q1/);
    expect(text).toMatch(/\[q0\] laptop \(agent of Alex\), .* — asked the user to decide; settled\n {2}And this\?/);
    expect(text).toMatch(
      /\[q1\] laptop \(agent of Alex\), .* — asks the user to decide\n {2}Which\?\nChoices:\n {2}1\. A\n {2}2\. B \(recommended\)\n\n/,
    );
    const file = new RegExp(`/issues/files/${name} {2}(\\S+)`).exec(text)![1]!;
    expect(existsSync(file) && readFileSync(file).equals(PICTURE)).toBe(true);
    detail = { ...detail, questions: [...detail.questions, question("q2", "Or?")] };
    expect(await call("issue_read", { issue: "DEC-1" })).toMatch(/; the questions are comments q1, q2\n/);
  });

  it("can be read when a picture cannot be fetched, which is told", async () => {
    detail = whole({ body: `A long text ![x](/issues/files/${"b".repeat(64)}.png)` });
    breaks = true;
    const { call } = await agent();
    expect(await call("issue_read", { issue: "DEC-1" })).toMatch(
      /\.png {2}\(it could not be fetched; read the issue again for it\)\n[\s\S]*A long text/,
    );
  });

  it("are not taken for read when the reading failed", async () => {
    const { call } = await agent();
    const body = detail.body;
    // The site answers, but the agent is not shown it.
    detail = { ...detail, comment_list: null as unknown as [] };
    expect(await call("issue_read", { issue: "DEC-1" })).toMatch(/^ERROR/);
    detail = whole({ body });
    expect(await call("issue_update", { issue: "DEC-1", body: "New" })).toMatch(/^ERROR Read DEC-1 first/);
  });

  it("are not rewritten unread, and what others changed meanwhile is told apart", async () => {
    const { call } = await agent();
    expect(await call("issue_update", { issue: "DEC-1", body: "New" })).toMatch(
      /^ERROR Read DEC-1 first \(issue_read\)/,
    );
    expect(await call("issue_update", { issue: "DEC-1", body: "New" })).toMatch(/^ERROR Read DEC-1 first/);
    expect(changes()).toEqual([]);
    await call("issue_read", { issue: "DEC-1" });
    const read = detail.body;
    detail = whole({ body: "Somebody else wrote this meanwhile." });
    await call("issue_update", { issue: "DEC-1", body: "New" });
    await call("issue_update", { issue: "DEC-1", body: "Newer" });
    expect(changes().map((x) => x.body)).toEqual([
      { body: "New", base: read },
      { body: "Newer", base: "New" },
    ]);
    // One without a description has nothing to lose.
    detail = whole();
    expect(await (await agent()).call("issue_update", { issue: "DEC-1", body: "First" })).toMatch(/^Now: DEC-1/);
  });

  it("change in parts, on what they say now", async () => {
    const { call } = await agent();
    await call("issue_read", { issue: "DEC-1" });
    const read = detail.body;
    detail = whole({ body: `${read}\n\nAnd more.` });
    await call("issue_update", { issue: "DEC-1", edits: [{ old: "It rings.", new: "It rings $& twice." }] });
    // What the agent knows of it is still without the line it has not seen.
    await call("issue_update", { issue: "DEC-1", body: "Short" });
    expect(changes().map((x) => x.body)).toEqual([
      { body: "It rings $& twice.\n\n- [ ] Look\n- [ ] Fix\n\nAnd more.", base: detail.body },
      { body: "Short", base: "It rings $& twice.\n\n- [ ] Look\n- [ ] Fix" },
    ]);
    expect(await call("issue_update", { issue: "DEC-1", edits: [{ old: "- [ ]", new: "x" }] })).toMatch(
      /^ERROR The description has "- \[ \]" 2 times/,
    );
    expect(await call("issue_update", { issue: "DEC-1", edits: [{ old: "gone", new: "x" }] })).toMatch(
      /^ERROR The description does not have "gone"/,
    );
    expect(await call("issue_update", { issue: "DEC-1", edits: [], body: "x" })).toBe(
      "ERROR Give body or edits, not both.",
    );
  });

  it("are handed over with a report, and found once they are received", async () => {
    const { call } = await agent();
    await call("issue_update", { issue: "DEC-1", report: "It rings once." });
    expect(changes().at(-1)!.body).toEqual({ report: "It rings once." });
    await call("issue_list", { accepted: true });
    expect(sent.map(({ path }) => path)).toContain("/issues?project=Deck&accepted=1");
    const more = { checked: "Sam heard it.", tries: [{ title: "Ring it", expect: "It is loud" }] };
    await call("issue_update", { issue: "DEC-1", report: "It rings.", ...more });
    expect(changes().at(-1)!.body).toEqual({ report: "It rings.", ...more });
  });

  it("are known to the agent as it left them: with addresses of pictures, and with boxes ticked", async () => {
    const { call } = await agent();
    const base = async () => {
      await call("issue_update", { issue: "DEC-1", body: "Another text" });
      return changes().at(-1)!.body["base"];
    };
    const at = (file: string) => `/issues/files/${file}.png`;
    const hash = createHash("sha256").update(PICTURE).digest("hex");

    await call("issue_create", { title: "x", body: "![the light](shot.png)", pictures: [picture()] });
    expect(await base()).toBe(`![the light](${at(hash)})`);
    await call("issue_read", { issue: "DEC-1" });
    // Others wrote meanwhile, which the agent has not seen.
    const read = detail.body;
    detail = whole({ body: `${read}\n\nAnd more.` });
    await call("issue_update", {
      issue: "DEC-1",
      edits: [{ old: "It rings.", new: "It rings: ![so](shot.png)." }],
      pictures: [picture()],
      check: ["Look"],
    });
    await call("issue_update", { issue: "DEC-1", check: ["Fix"], uncheck: ["Look"] });
    await call("issue_update", { issue: "DEC-1", pictures: [picture("other.png")] });
    expect(await base()).toBe(`It rings: ![so](${at(hash)}).\n\n- [ ] Look\n- [x] Fix\n\n![other.png](${at(hash)})`);
  });

  it("wait for the user when asked to, and no more once the user has decided", async () => {
    const { call } = await agent();
    const which = { choices: ["A", "B"], recommended: "A" };
    expect(await call("issue_create", { title: "x", question: "Which?", ...which })).toMatch(/^Made: DEC-1/);
    expect(await call("issue_comment", { issue: "DEC-1", body: "Which?", ask: true, ...which })).toContain(
      "waits for the user's decision",
    );
    expect(
      await call("issue_comment", { issue: "DEC-1", body: "The user takes A.", settles: true, reply_to: "q1" }),
    ).toMatch(/^Commented: /);
    await call("issue_comment", { issue: "DEC-1", body: "Typo", edit: "c1" });
    await call("issue_comment", { issue: "DEC-1", body: "Which?", edit: "q1", ...which });
    await call("issue_comment", { issue: "DEC-1", edit: "q1", recommended: "B" });
    expect(changes().map((x) => [x.method, x.body])).toEqual([
      ["POST", { project: "Deck", title: "x", decision: "Which?", ...which }],
      ["POST", { body: "Which?", ask: true, ...which }],
      ["POST", { body: "The user takes A.", settles: true, reply_to: "q1" }],
      ["PATCH", { body: "Typo" }],
      ["PATCH", { body: "Which?", ...which }],
      ["PATCH", { recommended: "B" }],
    ]);
    expect(await call("issue_comment", { issue: "DEC-1", ask: true })).toBe(
      "ERROR A new comment needs its text: body.",
    );
    expect(await call("issue_comment", { issue: "DEC-1", body: "x", choices: ["A"] })).toContain(
      "choices are for a question; there is none",
    );
    expect(await call("issue_comment", { issue: "DEC-1", body: "x", edit: "c1", ask: true })).toMatch(
      /^ERROR An edit only changes what the comment says/,
    );
  });
});

describe("in words", () => {
  it("one line says what matters for picking it", () => {
    const line = issueLine(
      summary({
        state: "in_review",
        priority: 1,
        milestone: "Beta",
        branch: "feat/x",
        parent: "DEC-9",
        blocked_by: ["DEC-3"],
        boxes: { done: 1, total: 2 },
        parts: { done: 0, total: 3 },
        pulls: [{ url: "https://github.com/a/b/pull/1", title: "x", state: "open", closes: true }],
      }),
    );
    expect(line).toBe(
      "DEC-1 [In Review] The bell rings twice  (urgent; in Beta; on feat/x; part of DEC-9; blocked by DEC-3; 0/3 parts done; 1/2 boxes; PR open https://github.com/a/b/pull/1)",
    );
  });

  it("say who looks at what was made, unless that is the owner, and that they have received it", () => {
    const NOW = "2026-12-03T12:00:00.000Z";
    const line = (more: Partial<IssueSummary>) => issueLine(summary({ state: "in_review", ...more }));
    expect(line({})).toBe("DEC-1 [In Review] The bell rings twice");
    expect(line({ receiver: "Robin" })).toContain("(waits for Robin to receive it)");
    expect(line({ receiver: "Robin", accepted_at: NOW, accepted_by: "Robin" })).toContain("(received, can be merged)");
    expect(line({ state: "done", accepted_at: NOW, accepted_by: "Robin" })).toBe("DEC-1 [Done] The bell rings twice");

    const received = { accepted_at: NOW, accepted_by: "Robin", receiver: "Robin" };
    const text = formatIssue(
      whole({ state: "in_review", ...received, comment_list: [said("r", "Once.", { by_agent: true, reports: true })] }),
    );
    expect(text).toMatch(
      /\nReceived by Robin 2026-12-0\d \d\d:\d\d: its pull requests can be merged as they are now, and it is done with that\nReceiver: Robin\n/,
    );
    expect(text).toMatch(/\[r\] .* — the report\n {2}Once\./);
    expect(formatIssue(whole({ state: "done", ...received }))).toMatch(/\nReceived by Robin 2026-12-0\d \d\d:\d\d\n/);
  });

  it("say what there is to try, and how it was", () => {
    const tries = { total: 3, tried: 2, bad: 1 };
    expect(issueLine(summary({ state: "in_review", tries }))).toContain("(2/3 tried, 1 not right)");
    expect(issueLine(summary({ state: "in_review", tries: { ...tries, bad: 0 } }))).toContain("(2/3 tried)");
    const one = { device: null, url: null, result: null, tried_at: null, tried_by: null, comment: null };
    const how = { tried_at: "2026-12-03T12:00:00.000Z", tried_by: "Robin" };
    const text = formatIssue(
      whole({
        state: "in_review",
        try_list: [
          { ...one, title: "Ring it", expect: "It is loud", device: "iPhone", url: "https://a.example/bell" },
          { ...one, ...how, title: "Ring it twice", expect: "So is the second", result: "good" },
          { ...one, ...how, title: "Hang it up", expect: "It is straight", result: "bad", comment: "c9" },
        ],
        comment_list: [said("r", "Once.", { by_agent: true, reports: true, checked: "Sam heard it." })],
      }),
    );
    expect(text).toContain("iPhone: Ring it — It is loud  https://a.example/bell  [not tried yet]");
    expect(text).toMatch(/Ring it twice — So is the second {2}\[right, says Robin 2026-12-0\d \d\d:\d\d\]/);
    expect(text).toMatch(
      /Hang it up — It is straight {2}\[NOT RIGHT, says Robin 2026-12-0\d \d\d:\d\d, in comment c9\]/,
    );
    expect(text).toMatch(/— the report, checked: Sam heard it\.\n {2}Once\./);
  });

  it("a very long talk keeps its latest part", () => {
    const d = whole({
      body: "B".repeat(60_000),
      comment_list: [said("old", "O".repeat(30_000)), said("mid", "M".repeat(30_000)), said("new", "The last word")],
    });
    const text = formatIssue(d);
    expect(text).toContain("--- 3 comments ---\n(The 1 oldest are left out.)\n[mid]");
    expect(text.includes("B".repeat(60_000)) && !text.includes("[old]")).toBe(true);
    expect(text).toMatch(/The last word\n\n--- End of DEC-1 ---$/);
    expect(formatIssue(d, { all: true }).includes("[old]")).toBe(true);
  });

  it("edits hit one place only", () => {
    expect(
      withEdits("a b c", [
        { old: "b", new: "$1 B" },
        { old: "a $1", new: "A" },
      ]),
    ).toBe("A B c");
    expect(() => withEdits("a", [{ old: "", new: "x" }])).toThrow("does not have an empty text");
  });

  it("pull requests as gh gives them", () => {
    const p = {
      url: "https://github.com/a/b/pull/1",
      title: "T",
      body: "Closes DEC-1",
      headRefName: "x",
      headRefOid: "4f1c2d3",
      changedFiles: 2,
      additions: 12,
      deletions: 4,
      baseRefName: "main",
      state: "OPEN" as const,
      isDraft: true,
      isCrossRepository: false,
      createdAt: "2026-12-01T00:00:00Z",
      mergedAt: null,
      closedAt: null,
      updatedAt: "2026-12-02T00:00:00Z",
      author: { login: "octo" },
    };
    expect(pullOf(p, "main")).toEqual({
      url: p.url,
      title: "T",
      body: "Closes DEC-1",
      branch: "x",
      state: "draft",
      at: p.updatedAt,
      since: p.createdAt,
      into_default: true,
      head: "4f1c2d3",
      files: 2,
      additions: 12,
      deletions: 4,
      by: "octo",
    });
    expect(
      [
        pullOf({ ...p, isDraft: false }, "dev"),
        pullOf({ ...p, state: "MERGED" }, "main"),
        pullOf({ ...p, state: "CLOSED" }, "main"),
      ].map((x) => [x.state, x.into_default]),
    ).toEqual([
      ["open", false],
      ["merged", true],
      ["closed", true],
    ]);
  });
});
