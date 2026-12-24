import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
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
} from "@artifact/shared";
import { afterEach, beforeEach, describe, expect, it, mock } from "@artifact/testing";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { runCommand } from "../src/commands.ts";
import { workingBranch } from "../src/git.ts";
import { withEdits } from "../src/issues/edit.ts";
import { formatIssue, issueLine } from "../src/issues/format.ts";
import { pullOf } from "../src/issues/sync.ts";
import { createServer as createMcp } from "../src/mcp.ts";
import { paths, saveConfig } from "../src/profile.ts";

/** A stand-in for the site: one project, Deck, with the issue DEC-1. It checks what it is sent against the real schemas and keeps it in `sent`. */
let server: Server;
let origin = "";
let sent: { method: string; path: string; body: Record<string, unknown> }[];
let detail: IssueDetail;
let refuse: { status: number; code: string; message: string } | undefined;
/** The site breaks off when a picture is asked for. */
let breaks = false;
const PICTURE = Buffer.from("89504e470d0a1a0a00", "hex");

const summary = (more: Partial<IssueSummary> = {}): IssueSummary => ({
  key: "DEC-1",
  url: `${origin}/issues/DEC-1`,
  project: "Deck",
  title: "The bell rings twice",
  state: "todo",
  priority: 0,
  labels: [],
  decision_since: null,
  questions: [],
  milestone: null,
  parent: null,
  branch: null,
  blocked_by: [],
  pulls: [],
  boxes: null,
  parts: null,
  comments: 0,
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
  body,
  choices,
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
  settled: false,
  answers: false,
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

beforeEach(async () => {
  process.env["XDG_CONFIG_HOME"] = mkdtempSync(join(tmpdir(), "artifact-issues-"));
  process.env["ARTIFACT_KEYRING"] = "file";
  process.env["ARTIFACT_PROJECT"] = "Deck";
  sent = [];
  refuse = undefined;
  breaks = false;
  server = createServer(async (req, res) => {
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const raw = Buffer.concat(parts);
    const url = req.url!.replace("/api/v1", "");
    const json =
      req.headers["content-type"] === "application/json" && raw.length
        ? (JSON.parse(raw.toString()) as Record<string, unknown>)
        : {};
    sent.push({ method: req.method!, path: url, body: json });
    const answer = (body: unknown, status = 200) => (
      (res.statusCode = status), res.setHeader("content-type", "application/json"), res.end(JSON.stringify(body))
    );
    const check = (schema: { safeParse(v: unknown): { success: boolean; error?: { message: string } } }) => {
      const r = schema.safeParse(json);
      if (!r.success) throw new Error(`The site would refuse this: ${r.error!.message}\n${JSON.stringify(json)}`);
    };
    try {
      if (refuse && req.method !== "GET")
        return answer({ error: { code: refuse.code, message: refuse.message } }, refuse.status);
      if (url === "/issues/trackers") return answer({ trackers: [deck] });
      if (url === "/issues/pulse") return answer({ v: "2026-12-24T01:02:03.004Z" });
      if (url === "/issues/milestones")
        return (
          check(milestoneSchema),
          answer(
            {
              project: "Deck",
              name: json["name"],
              due: json["due"] ?? null,
              closed: json["closed"] === true,
              created: true,
            },
            201,
          )
        );
      if (url === "/issues/files") return answer({ path: `/issues/files/${json["sha256"] as string}.png` }, 201);
      if (url.startsWith("/issues/files/") && breaks) return void req.socket.destroy();
      if (url === "/issues/pulls") {
        for (const p of json["pulls"] as unknown[]) pullSchema.parse(p);
        return answer({
          pulls: (json["pulls"] as { url: string; title: string }[]).map((p) => ({
            url: p.url,
            issues: p.title.includes("DEC-1") ? [{ key: "DEC-1", state: "done", relation: "closes" }] : [],
          })),
        });
      }
      if (url.startsWith("/issues/files/")) return (res.setHeader("content-type", "image/png"), res.end(PICTURE));
      if (url === "/blobs/check") return answer({ missing: json["hashes"] });
      if (url.startsWith("/blobs/")) return answer({});
      if (req.method === "GET" && /^\/issues(\?|$)/.test(url)) {
        const mine = ["Deck", null].includes(new URLSearchParams(url.split("?")[1] ?? "").get("project"));
        return answer({
          issues: mine ? [summary({ priority: 2, labels: ["Bug"], decision_since: "2026-12-02T00:00:00.000Z" })] : [],
          counts: { backlog: 0, todo: mine ? 1 : 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 },
          more: false,
        });
      }
      if (req.method === "GET" && url === "/issues/DEC-1") return answer(detail);
      if (req.method === "POST" && url === "/issues")
        return (
          check(issueCreateSchema), answer({ issue: summary({ title: json["title"] as string }), notes: [] }, 201)
        );
      if (req.method === "PATCH" && url === "/issues/DEC-1")
        return (
          check(issueUpdateSchema),
          answer({ issue: summary({ state: (json["state"] as "todo" | undefined) ?? "todo" }), notes: [] })
        );
      if (req.method === "PATCH" && url.startsWith("/issues/DEC-1/comments/"))
        return answer({ issue: summary(), notes: [] });
      if (req.method === "POST" && url === "/issues/DEC-1/comments")
        return (
          check(issueCommentSchema),
          answer(
            {
              id: "c1",
              url: `${origin}/issues/DEC-1#c-c1`,
              issue: summary(json["ask"] ? { decision_since: "2026-12-02T00:00:00.000Z" } : {}),
            },
            201,
          )
        );
      answer({ error: { code: "not_found", message: `There is no ${url}` } }, 404);
    } catch (e) {
      answer({ error: { code: "test", message: (e as Error).message } }, 500);
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  origin = `http://${host}`;
  detail = whole({ body: "It rings.\n\n- [ ] Look\n- [ ] Fix" });
  saveConfig({ host, device_id: "dev1" });
  mkdirSync(join(paths.key(), ".."), { recursive: true });
  writeFileSync(paths.key(), generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }));
});

afterEach(() => {
  delete process.env["ARTIFACT_PROJECT"];
  mock.restoreAll();
  return new Promise<void>((done) => server.close(() => done()));
});

const changes = () => sent.filter((x) => x.method !== "GET");
const picture = (name = "shot.png") => {
  const path = join(mkdtempSync(join(tmpdir(), "artifact-issues-picture-")), name);
  writeFileSync(path, PICTURE);
  return path;
};

/** Runs `artifact issue …` and gives what it prints. */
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

/** An agent's session with the MCP server. */
async function agent() {
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([createMcp().connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return `${r.isError ? "ERROR " : ""}${(r.content as { text: string }[])[0]!.text}`;
  };
  return { client, call };
}

describe("artifact issue", () => {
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
    for (const as of [["DEC-1"], ["dec-1"], ["1"], ["show", "#1"], [`${origin}/issues/DEC-1`]])
      expect(await run(...as)).toMatch(/^DEC-1 The bell rings twice\nTodo · Deck · /);
    await expect(run("wat")).rejects.toThrow('there is no "wat"');
    await expect(run("show")).rejects.toThrow("Usage: artifact issue show <key>");
    process.env["ARTIFACT_PROJECT"] = "";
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
        },
      },
    ]);
    process.env["ARTIFACT_PROJECT"] = "";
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

  it("refuses what it would not do, and says what does it", async () => {
    const refused = async (...args: string[]) =>
      run(...args).then(
        () => "nothing",
        (e: Error) => e.message,
      );
    const all: [string[], string][] = [
      [
        ["DEC-1", "--state", "done"],
        "`artifact issue show` does not take --state: `artifact issue edit DEC-1 --state …` changes it.",
      ],
      [["DEC-1", "done"], "Write what to do first: artifact issue done DEC-1"],
      [
        ["done", "DEC-1", "fixed", "it"],
        '`artifact issue done` takes one issue; what is "fixed it"? To say something under it: artifact issue comment DEC-1 <text…>',
      ],
      [
        ["edit", "DEC-1", "--label", "Bug"],
        "`artifact issue edit` does not take --label: --add-label adds one, --labels a,b sets them all.",
      ],
      [
        ["comment", "DEC-1", "x", "--ask", "Which?"],
        "`artifact issue comment` does not take --ask: `artifact issue ask <key> <question…> [--choice <c>]…` asks the owner.",
      ],
      [
        ["list", "--priority", "urgent"],
        "`artifact issue list` does not take --priority: it takes --project, --everywhere, --state, --all, --label, --labels, --milestone, --parent, --waiting, --since, --limit.",
      ],
      [["start", "DEC-1", "--state", "todo"], "`artifact issue start` does not take --state"],
      [["ask", "DEC-1", "Which?", "--as-me"], "`artifact issue ask` does not take --as-me"],
      [
        ["answer", "DEC-1", "A", "--reply-to", "c1"],
        "`artifact issue answer` does not take --reply-to: --question says which question it answers.",
      ],
      [["projects", "--project", "Deck"], "`artifact issue projects` does not take --project: it takes none."],
      [["edit", "DEC-1", "--state", "todo", "--state", "done"], "--state is there twice; give it once."],
      [["list", "--all", "--state", "done"], "list takes --state or --all"],
      [["comment", "DEC-1", "x", "--body", "y"], "Give the text once: as words, or with --body or --body-file."],
      [["new", "x", "--title", "y"], "Give the title once: as words, or with --title."],
      [["new", "x", "--body", "y", "--body-file", "z"], "Give the text with --body or with --body-file, not both."],
      [["comment", "DEC-1", " "], "Usage: artifact issue comment <key> <text…>."],
      [["comment", "DEC-1", "x", "--edit", "c1", "--as-me"], "An edit only replaces the comment's text"],
      [["milestone", "Beta", "--closed", "--reopen"], "Give --closed or --reopen, not both."],
      [["sync", "my/repo"], "Usage: artifact issue sync [--repo <owner/name>] [--limit n]."],
      [["import", "linear"], "Usage: artifact issue import linear --team <KEY>"],
      [["constructor"], 'there is no "constructor"'],
    ];
    for (const [args, why] of all) expect(await refused(...args), args.join(" ")).toContain(why);
    // Choices without a question the site refuses.
    expect(await refused("edit", "DEC-1", "--title", "x", "--choice", "A")).toContain(
      "choices are for a question; there is none",
    );
    expect(sent.filter((x) => x.path !== "/issues/DEC-1")).toEqual([]);
  });

  it("starts one on the branch one is on, but not on the main one", async () => {
    const repo = mkdtempSync(join(tmpdir(), "artifact-issues-repo-"));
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
    await run("ask", "DEC-1", "Which", "bell?", "--choice", "Brass", "--choice", "Tin");
    await run("comment", "DEC-1", "By", "me", "--as-me", "--reply-to", "c0");
    await run("comment", "DEC-1", "Kim", "takes", "brass.", "--settles", "--reply-to", "q1");
    await run("comment", "DEC-1", "Better", "--edit", "c1");
    await run("comment", "DEC-1", "![x](shot.png)", "--edit", "c1", "--picture", picture());
    expect(
      changes()
        .filter((x) => x.path.includes("/comments"))
        .map((x) => [x.path, x.body]),
    ).toEqual([
      ["/issues/DEC-1/comments", { body: "Which bell?", ask: true, choices: ["Brass", "Tin"] }],
      ["/issues/DEC-1/comments", { body: "By me", as_me: true, reply_to: "c0" }],
      ["/issues/DEC-1/comments", { body: "Kim takes brass.", settles: true, reply_to: "q1" }],
      ["/issues/DEC-1/comments/c1", { body: "Better" }],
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
      questions: [question("q1", "Which bell?", ["Brass", "Tin"]), question("q2", "Paint it?")],
    });
    await expect(run("answer", "DEC-1", "Yes")).rejects.toThrow(
      "DEC-1 asks 2 things. Say with --question which one this answers:\n  q1  Which bell?  (Brass / Tin)\n  q2  Paint it?",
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
    const bin = mkdtempSync(join(tmpdir(), "artifact-issues-gh-"));
    const pull = (number: number, more: object) => ({
      url: `https://github.com/o/r/pull/${number}`,
      title: `No. ${number}`,
      body: "",
      headRefName: "x",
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
    await run("edit", "DEC-1", "--picture", other);
    expect(changes().at(-1)!.body).toEqual({
      body: expect.stringMatching(
        /^It rings\.\n\n- \[ \] Look\n- \[ \] Fix\n\n!\[other\.png\]\(\/issues\/files\/[0-9a-f]{64}\.png\)$/,
      ),
      base: detail.body,
    });
    await expect(run("comment", "DEC-1", "x", "--picture", "/nope.png")).rejects.toThrow(
      "The picture /nope.png does not exist.",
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
        }),
      ],
    });
    const { call } = await agent();
    const text = await call("issue_read", { issue: "DEC-1" });
    expect(text).toMatch(/Waits for the user's decision since .*; the question is comment q1/);
    expect(text).toMatch(/\[q0\] laptop \(agent of Alex\), .* — asked the user to decide; settled\nAnd this\?/);
    expect(text).toMatch(
      /\[q1\] laptop \(agent of Alex\), .* — asks the user to decide\nWhich\?\nChoices:\n {2}1\. A\n {2}2\. B$/,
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
      /\.png {2}\(it could not be fetched; read the issue again for it\)\n[^]*A long text/,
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

  it("wait for the user when asked to, and no more once the user has decided", async () => {
    const { call } = await agent();
    expect(await call("issue_create", { title: "x", question: "Which?", choices: ["A", "B"] })).toMatch(/^Made: DEC-1/);
    expect(await call("issue_comment", { issue: "DEC-1", body: "Which?", ask: true, choices: ["A"] })).toContain(
      "waits for the user's decision",
    );
    expect(
      await call("issue_comment", { issue: "DEC-1", body: "The user takes A.", settles: true, reply_to: "q1" }),
    ).toMatch(/^Commented: /);
    await call("issue_comment", { issue: "DEC-1", body: "Typo", edit: "c1" });
    expect(changes().map((x) => [x.method, x.body])).toEqual([
      ["POST", { project: "Deck", title: "x", decision: "Which?", choices: ["A", "B"] }],
      ["POST", { body: "Which?", ask: true, choices: ["A"] }],
      ["POST", { body: "The user takes A.", settles: true, reply_to: "q1" }],
      ["PATCH", { body: "Typo" }],
    ]);
    expect(await call("issue_comment", { issue: "DEC-1", body: "x", choices: ["A"] })).toContain(
      "choices are for a question; there is none",
    );
    expect(await call("issue_comment", { issue: "DEC-1", body: "x", edit: "c1", ask: true })).toMatch(
      /^ERROR An edit only replaces/,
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

  it("a very long talk keeps its latest part", () => {
    const d = whole({
      body: "B".repeat(60_000),
      comment_list: [said("old", "O".repeat(30_000)), said("mid", "M".repeat(30_000)), said("new", "The last word")],
    });
    const text = formatIssue(d);
    expect(text).toContain("--- 3 comments ---\n(The 1 oldest are left out.)\n[mid]");
    expect(text.includes("B".repeat(60_000)) && text.endsWith("The last word") && !text.includes("[old]")).toBe(true);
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
