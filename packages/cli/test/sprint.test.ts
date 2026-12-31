/** `codesk sprint`: what a project does now, and what an agent proposes for the next time. The owner starts it on the site. */
import {
  type IssueSprint,
  type IssueSummary,
  type SprintPlanResponse,
  type SprintsResponse,
  type SprintView,
  sprintPlanSchema,
} from "@codesk/shared";
import { afterEach, beforeEach, describe, expect, it, mock } from "@codesk/testing";
import { helpOn, runCommand } from "../src/commands.ts";
import { formatIssue } from "../src/issues/format.ts";
import { type CliFixture, cliFixture, type Reply, useProfile } from "./cli-fixture.ts";
import { agent } from "./mcp-fixture.ts";

let f: CliFixture;
let sent: { method: string; path: string; body: unknown }[];
let sprints: SprintsResponse;
let notes: string[];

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
  sprint: null,
  doer: null,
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
const inSprint = (more: Partial<IssueSprint> = {}): IssueSprint => ({
  n: 4,
  goal: "One hears who is at the door",
  state: "running",
  why: null,
  ...more,
});
const running = (): SprintView => ({
  n: 4,
  goal: "One hears who is at the door",
  state: "running",
  ideas: [],
  started_at: "2026-12-02T00:00:00.000Z",
  ended_at: null,
  url: `${f.origin}/p/Deck/sprint`,
  issues: [
    summary({ state: "in_progress", sprint: inSprint({ why: "It wakes the cat" }) }),
    summary({ key: "DEC-2", title: "Hang it lower", doer: "Kim", sprint: inSprint() }),
  ],
});
const planned = (more: Partial<SprintView> = {}): SprintView => ({
  n: 5,
  goal: "",
  state: "planned",
  ideas: [],
  started_at: null,
  ended_at: null,
  url: `${f.origin}/p/Deck/plan`,
  issues: [],
  ...more,
});

function answer(method: string, path: string, json: unknown): Reply {
  if (path === "/issues/trackers") {
    const tracker = { url: "", open: 3, deciding: 1, milestones: [], labels: [] };
    return {
      json: {
        trackers: [
          { project: "Deck", key: "DEC", ...tracker },
          { project: "The Pier", key: "PIE", ...tracker },
        ],
      },
    };
  }
  if (method === "GET" && path.startsWith("/sprints?")) return { json: sprints };
  if (path === "/sprints/plan" && sprintPlanSchema.parse(json))
    return { json: { ...sprints, notes } satisfies SprintPlanResponse };
  return { status: 404, json: { error: { code: "not_found", message: `There is no ${path}` } } };
}

beforeEach(async () => {
  sent = [];
  notes = [];
  f = await cliFixture((method, url, body) => {
    const path = url.replace("/api/v1", "");
    const json = body ? JSON.parse(body) : undefined;
    sent.push({ method, path, body: json });
    return answer(method, path, json);
  });
  sprints = { project: "Deck", running: null, planned: null, candidates: [] };
  useProfile(f);
  process.env["CODESK_PROJECT"] = "Deck";
});
afterEach(() => {
  delete process.env["CODESK_PROJECT"];
  mock.restoreAll();
  return f.close();
});

/** Runs `codesk sprint …` and gives what it prints. */
async function run(...args: string[]): Promise<string> {
  const lines: string[] = [];
  const log = mock.method(console, "log", (line: string) => void lines.push(line));
  try {
    await runCommand(["sprint", ...args]);
  } finally {
    log.mock.restore();
  }
  return lines.join("\n");
}
const proposals = () => sent.filter(({ path }) => path === "/sprints/plan").map(({ body }) => body);

describe("codesk sprint", () => {
  it("tells what the repository's project does now, what is planned next, and what could go in", async () => {
    sprints = {
      project: "Deck",
      running: running(),
      planned: planned({ ideas: ["It rings once", "Nobody waits"] }),
      candidates: [summary({ key: "DEC-9", title: "Oil the hinge" })],
    };
    const said = await run();
    expect(sent.map(({ path }) => path)).toEqual(["/sprints?project=Deck"]);
    expect(said.replace(/since \S+ \S+\. /, "since then. ")).toBe(
      [
        "Deck is in sprint 4, since then. Goal: One hears who is at the door",
        "1. DEC-1 [In Progress] The bell rings twice — It wakes the cat",
        "2. DEC-2 [Todo] Hang it lower  (Kim does it)",
        `${f.origin}/p/Deck/sprint`,
        "",
        'Planned next: sprint 5. No goal yet. Proposed: "It rings once", "Nobody waits"',
        "No issue is in it yet.",
        `${f.origin}/p/Deck/plan  You start it there.`,
        "",
        "What could go in, first what was put by for it:",
        "DEC-9 [Todo] Oil the hinge",
      ].join("\n"),
    );
  });

  it("says so when nothing runs and nothing is planned", async () => {
    expect(await run("--project", "The Pier")).toBe("No sprint of Deck runs.\n\nNothing is planned for the next one.");
    expect(sent.at(-1)!.path).toBe("/sprints?project=The+Pier");
    expect(JSON.parse(await run("--json"))).toEqual(sprints);
  });

  it("starts none and ends none: only the owner does, on the site", async () => {
    for (const word of ["start", "end"])
      await expect(run(word)).rejects.toThrow(
        `There is no "codesk sprint ${word}": it is codesk sprint, sprint add or sprint goal. The owner starts one on the site.`,
      );
    process.env["CODESK_PROJECT"] = "";
    await expect(run()).rejects.toThrow("This is no git repository, so say of which project: --project <name>.");
    expect(sent).toEqual([]);
  });

  it("puts an issue into the plan of its own project, with why, and prints what the site says of it", async () => {
    sprints.planned = planned({
      issues: [summary({ sprint: inSprint({ n: 5, state: "planned", why: "It wakes the cat" }) })],
    });
    notes = ["DEC-1 is in the plan for sprint 5."];
    expect(await run("add", "DEC-1", "It", "wakes", "the cat")).toBe(
      [
        "DEC-1 is in the plan for sprint 5.",
        "Planned next: sprint 5. No goal yet.",
        "1. DEC-1 [Todo] The bell rings twice — It wakes the cat",
        `${f.origin}/p/Deck/plan  You start it there.`,
      ].join("\n"),
    );
    await run("add", "PIE-3");
    expect(proposals()).toEqual([
      { project: "Deck", add: [{ key: "DEC-1", why: "It wakes the cat" }] },
      { project: "The Pier", add: [{ key: "PIE-3" }] },
    ]);
    await expect(run("add", "NOP-1")).rejects.toThrow("No project has issues that begin with NOP.");
    await expect(run("add")).rejects.toThrow("Usage: codesk sprint add <key> [<why…>]");
  });

  it("proposes a goal", async () => {
    sprints.planned = planned({ goal: "The door is heard" });
    expect(await run("goal", "It", "rings once", "--project", "The Pier")).toContain("Goal: The door is heard");
    expect(proposals()).toEqual([{ project: "The Pier", goal: "It rings once" }]);
    await expect(run("goal")).rejects.toThrow("Usage: codesk sprint goal <text…>");
  });

  it("has a part of the help of its own", () => {
    const help = helpOn(["sprint"]);
    expect(help).toContain("codesk sprint [--project <name>]");
    expect(help).toContain("codesk sprint add <key> [<why…>]");
    expect(help).toContain("codesk sprint goal <text…> [--project <name>]");
  });
});

describe("an issue", () => {
  it("tells which sprint it is in and who does it, and nothing of a sprint that is over where it is listed", async () => {
    const detail = (more: Partial<IssueSummary>) =>
      formatIssue({
        ...summary(more),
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
    const now = detail({ sprint: inSprint({ why: "It wakes the cat" }), doer: "Kim" });
    expect(now).toContain("Sprint 4, runs now: One hears who is at the door (this issue, because: It wakes the cat)\n");
    expect(now).toContain("Done by: Kim\n");
    expect(detail({ sprint: inSprint({ state: "planned", goal: "" }) })).toContain("Sprint 4, planned next\n");

    sprints.candidates = [
      summary({ sprint: inSprint({ state: "ended" }) }),
      summary({ key: "DEC-2", sprint: inSprint({ state: "planned" }) }),
    ];
    expect(await run()).toContain(
      "DEC-1 [Todo] The bell rings twice\nDEC-2 [Todo] The bell rings twice  (planned next)",
    );
  });
});

describe("an agent with the tools", () => {
  it("reads the sprints, and proposes a goal and issues in one go; the user starts it", async () => {
    const { call } = await agent();
    sprints.running = running();
    expect(await call("sprint_read")).toMatch(/^Deck is in sprint 4, /);
    sprints.planned = planned({ goal: "It rings once" });
    notes = ["The plan has a goal already. Yours stands beside it as a proposal."];
    const said = await call("sprint_plan", {
      goal: "Nobody waits at the door",
      add: [{ issue: "DEC-1", why: "It wakes the cat" }, { issue: "DEC-2" }],
    });
    expect(said).toMatch(/^The plan has a goal already\. /);
    expect(said).toMatch(/\/p\/Deck\/plan {2}Only the user starts it, there\.$/);
    expect(proposals()).toEqual([
      {
        project: "Deck",
        goal: "Nobody waits at the door",
        add: [{ key: "DEC-1", why: "It wakes the cat" }, { key: "DEC-2" }],
      },
    ]);
  });
});
