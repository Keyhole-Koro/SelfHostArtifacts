/** `codesk issue next` and `issue takes`: an agent works through what the owner has reviewed, and nobody hands it out. */
import {
  type IssueDetail,
  type IssueNextResponse,
  type IssueSummary,
  issueNextSchema,
  issueTakesSchema,
} from "@codesk/shared";
import { afterEach, beforeEach, describe, expect, it, mock } from "@codesk/testing";
import { helpOn, runCommand } from "../src/commands.ts";
import { type CliFixture, cliFixture, type Reply, useProfile } from "./cli-fixture.ts";
import { agent } from "./mcp-fixture.ts";

let f: CliFixture;
let sent: { method: string; path: string; body: unknown }[];
let given: IssueNextResponse;

const summary = (more: Partial<IssueSummary> = {}): IssueSummary => ({
  key: "DEC-1",
  url: `${f.origin}/issues/DEC-1`,
  project: "Deck",
  title: "The bell rings twice",
  state: "in_progress",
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
  branch: "dec-1-the-bell-rings-twice",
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
const whole = (): IssueDetail => ({
  ...summary(),
  body: "Once is enough.",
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
});
const waits = () => [
  summary({ key: "DEC-2", title: "Which bell?", state: "todo", decision_since: "2026-12-02T00:00:00.000Z" }),
  summary({ key: "DEC-3", title: "Hang it", state: "todo", branch: null, blocked_by: ["DEC-1"] }),
];

function answer(method: string, path: string, json: unknown): Reply {
  if (path === "/issues/trackers") {
    const deck = { project: "Deck", key: "DEC", url: "", open: 3, deciding: 1, milestones: [], labels: [] };
    return { json: { trackers: [deck] } };
  }
  if (path === "/issues/next") return issueNextSchema.parse(json) && { json: given };
  if (path === "/issues/takes") return { json: { computer: "laptop", ...issueTakesSchema.parse(json) } };
  if (path.startsWith("/issues?")) return { json: { issues: waits(), counts: { todo: 2 }, more: false } };
  if (method === "PATCH" && path === "/issues/DEC-1") return { json: { issue: summary(), notes: [] } };
  return { status: 404, json: { error: { code: "not_found", message: `There is no ${path}` } } };
}

beforeEach(async () => {
  sent = [];
  f = await cliFixture((method, url, body) => {
    const path = url.replace("/api/v1", "");
    const json = body ? JSON.parse(body) : undefined;
    sent.push({ method, path, body: json });
    return answer(method, path, json);
  });
  given = { issue: whole(), waiting: [] };
  useProfile(f);
  process.env["CODESK_PROJECT"] = "Deck";
});
afterEach(() => {
  delete process.env["CODESK_PROJECT"];
  mock.restoreAll();
  return f.close();
});

/** Runs `codesk issue …` and gives what it prints. */
async function run(...args: string[]): Promise<string> {
  const lines: string[] = [];
  const log = mock.method(console, "log", (line: string) => void lines.push(line));
  try {
    await runCommand(["issue", ...args]);
  } finally {
    log.mock.restore();
  }
  return lines.join("\n");
}
const asked = () => sent.filter(({ path }) => path === "/issues/next").map(({ body }) => body);

describe("codesk issue next", () => {
  it("takes up the next one of the repository's project, shows it whole, and then says how to go about it", async () => {
    const said = await run("next");
    expect(asked()).toEqual([{ projects: ["Deck"] }]);
    expect(said).toMatch(/^DEC-1 The bell rings twice\nIn Progress · Deck · .*\n[\s\S]*Once is enough\.\n/);
    const [, how] = said.split("--- End of DEC-1 ---\n\n");
    expect(how).toMatch(/^The owner has reviewed DEC-1, .* on the branch dec-1-the-bell-rings-twice, /);
    expect(how).toContain('codesk issue ask DEC-1 "…" --choice "…" --choice "…" --recommend "…"');
    expect(how).toContain('codesk issue edit DEC-1 --check "…" --check "…" --report "…"');
    expect(how).toContain("codesk issue edit DEC-1 --state todo");
    expect(how).toContain('make an issue of: codesk issue new "…" --related DEC-1. Do not begin it');
    expect(how).not.toContain("sprint");
  });

  it("says what the sprint that runs is to lead to", async () => {
    const goal = "One hears who is at the door";
    given.issue = { ...whole(), sprint: { n: 4, goal, state: "running", why: null } };
    expect(await run("next")).toContain(`It is in the sprint that runs, which is to lead to this: ${goal}\n`);
    for (const sprint of [
      { n: 4, goal: "", state: "running", why: null },
      { n: 4, goal, state: "ended", why: null },
    ] as const) {
      given.issue = { ...whole(), sprint };
      expect(await run("next")).not.toContain("It is in the sprint that runs");
    }
  });

  it("gives a program the issue, how to go about it, and those that are not ready", async () => {
    given.waiting = waits();
    const args = ["next", "--project", "Deck", "--project", "Pier", "--request", "deck:7", "--json"];
    const { issue, how, waiting } = JSON.parse(await run(...args));
    expect(asked()).toEqual([{ projects: ["Deck", "Pier"], request: "deck:7" }]);
    expect([issue.key, issue.body, waiting.map(({ key }: IssueSummary) => key)]).toEqual([
      "DEC-1",
      "Once is enough.",
      ["DEC-2", "DEC-3"],
    ]);
    expect(how).toMatch(/^The owner has reviewed DEC-1, /);
    given = { issue: null, waiting: [] };
    expect(JSON.parse(await run("next", "--everywhere", "--json"))).toEqual({ issue: null, how: null, waiting: [] });
    expect(asked().at(-1)).toEqual({});
  });

  it("says what is reviewed and not ready, or that the project has no issues, when there is none to begin", async () => {
    given = { issue: null, waiting: waits() };
    expect(await run("next")).toBe(
      [
        "No reviewed issue of Deck can be begun now.",
        "Reviewed, but not ready:",
        "DEC-2 [Todo] Which bell?  (waits for the owner's decision; on dec-1-the-bell-rings-twice)",
        "DEC-3 [Todo] Hang it  (blocked by DEC-1)",
      ].join("\n"),
    );
    given.waiting = [];
    expect(await run("next")).toBe("No reviewed issue of Deck can be begun now.");
    expect(await run("next", "--everywhere")).toBe("No reviewed issue can be begun now.");
    expect(await run("next", "--project", "Dekc")).toBe(
      "The project Dekc keeps no issues. These do: Deck (DEC, 3 open).",
    );
  });

  it("begins no certain issue, and none of just any project when nobody said so", async () => {
    await expect(run("next", "DEC-1")).rejects.toThrow("`codesk issue start <key>` begins a certain one");
    await expect(run("next", "--everywhere", "--project", "Deck")).rejects.toThrow("--project or --everywhere");
    process.env["CODESK_PROJECT"] = "";
    await expect(run("next")).rejects.toThrow(
      "This is no git repository, so say of which project the next issue may be: --project <name>, or --everywhere.",
    );
    expect(sent).toEqual([]);
  });
});

describe("what is reviewed", () => {
  it("is listed on its own, and marked where an issue is told of", async () => {
    await run("list", "--reviewed");
    expect(sent[0]!.path).toBe("/issues?project=Deck&reviewed=1");
    given = {
      issue: null,
      waiting: [summary({ state: "todo", reviewed_at: "2026-12-02T00:00:00.000Z", branch: null })],
    };
    expect(await run("next")).toContain("DEC-1 [Todo] The bell rings twice  (reviewed)");
  });

  it("is only the owner's to say", async () => {
    for (const line of [
      ["edit", "DEC-1"],
      ["new", "A title"],
      ["start", "DEC-1"],
    ])
      await expect(run(...line, "--reviewed")).rejects.toThrow(
        "does not take --reviewed: only the owner says so, on the page of the issue.",
      );
    expect(sent).toEqual([]);
  });
});

describe("codesk issue takes", () => {
  it("tells the site for which projects a program on this computer takes issues up", async () => {
    expect(await run("takes", "Deck", "The Pier")).toBe(
      "Agents on laptop take up reviewed issues of Deck, The Pier by themselves.",
    );
    expect(await run("takes", "none")).toBe("Agents on laptop no longer take up issues by themselves.");
    expect(JSON.parse(await run("takes", "Deck", "--json"))).toEqual({ computer: "laptop", projects: ["Deck"] });
    expect(sent.map(({ body }) => body)).toEqual([
      { projects: ["Deck", "The Pier"] },
      { projects: null },
      { projects: ["Deck"] },
    ]);
    await expect(run("takes")).rejects.toThrow("Usage: codesk issue takes <project>…|none");
    await expect(run("takes", "Deck", "none")).rejects.toThrow("Usage: codesk issue takes <project>…|none");
  });

  it("stands with the other commands for programs at the end of the help", () => {
    const help = helpOn(["issue"]);
    expect(help.indexOf("codesk issue takes <project>")).toBeGreaterThan(help.indexOf("codesk issue deck <url>|none"));
    expect(help.indexOf("codesk issue next ")).toBeLessThan(help.indexOf("codesk issue comment "));
  });
});

describe("an agent with the tools", () => {
  it("reads the next issue whole, may then rewrite it, and is told how to go on by the names of its tools", async () => {
    const { call } = await agent();
    const said = await call("issue_next");
    expect(asked()).toEqual([{ projects: ["Deck"] }]);
    const [text, how] = said.split("--- End of DEC-1 ---\n\n");
    expect(text).toContain("Once is enough.");
    expect(how).toMatch(/^The user has reviewed DEC-1, /);
    expect(how).toContain("issue_update with check and report");
    expect(how).toContain("make an issue of: issue_create with related.");
    expect(how).not.toContain("codesk");
    expect(await call("issue_update", { issue: "DEC-1", body: "Twice is one too many." })).toMatch(/^Now: DEC-1/);
    expect(sent.at(-1)!.body).toEqual({ body: "Twice is one too many.", base: "Once is enough." });
  });

  it("takes one of any project only when it says so, and hears when there is none", async () => {
    given = { issue: null, waiting: waits() };
    const { call } = await agent();
    expect(await call("issue_next", { project: "all" })).toMatch(
      /^No reviewed issue can be begun now\.\n[\s\S]*waits for the user's decision/,
    );
    await call("issue_next", { project: "Pier" });
    expect(asked()).toEqual([{}, { projects: ["Pier"] }]);
    process.env["CODESK_PROJECT"] = "";
    expect(await call("issue_next")).toMatch(/^ERROR This is no git repository, .*: project, or "all"\.$/);
  });

  it("lists what is reviewed", async () => {
    const { call } = await agent();
    await call("issue_list", { reviewed: true });
    expect(sent.map(({ path }) => path)).toContain("/issues?project=Deck&reviewed=1");
  });
});
