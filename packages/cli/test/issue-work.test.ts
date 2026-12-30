/**
 * `codesk issue work` and `codesk issue deck`: what a program that shows the conversations with agents on a computer
 * (Agent Deck) tells the site of them. The program runs the command as a person would, and reads what it prints.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type IssueWork,
  type IssueWorkAllResponse,
  type IssueWorkList,
  type IssueWorkResponse,
  issueDeckSchema,
  issueWorkAllSchema,
  issueWorkSchema,
} from "@codesk/shared";
import { afterEach, beforeEach, describe, expect, it, mock } from "@codesk/testing";
import { helpOn, runCommand } from "../src/commands.ts";
import { CommandError } from "../src/error.ts";
import { ISSUE_COMMANDS, ISSUE_TOOLS } from "../src/issues/commands.ts";
import { type CliFixture, cliFixture, type Reply, useProfile } from "./cli-fixture.ts";

let f: CliFixture;
let sent: { method: string; path: string; body: unknown }[];
/** What the site answers to everything, instead of taking it. */
let refuse: { status: number; code: string; message: string } | undefined;
/** The site does not answer at all. */
let silent = false;

const DECK = "https://deck.example.com";
const record = (more: Partial<IssueWork> = {}): IssueWork => ({
  computer: "laptop",
  session: "claude:1a2b",
  name: "Mend the bell",
  agent: "claude",
  branch: "fix/dec-1-bell",
  state: "working",
  since: "2026-12-27T01:00:00.000Z",
  state_since: "2026-12-27T01:02:03.456Z",
  updated_at: "2026-12-27T01:02:03.456Z",
  stale: false,
  here: true,
  deck: DECK,
  url: `${DECK}/#s=claude%3A1a2b`,
  ...more,
});
const onDesk = record({
  computer: "desk",
  session: "codex:9z",
  name: "",
  agent: "codex",
  state: "asking",
  here: false,
  deck: null,
  url: null,
});
const ONE: IssueWorkResponse = {
  key: "DEC-1",
  work: [onDesk, record()],
  notes: ["A conversation on desk works on this issue too."],
};
const LIST: IssueWorkList = {
  w: "2.2026-12-27T01:02:03.456Z",
  work: [
    { key: "DEC-1", ...onDesk },
    { key: "DEC-1", ...record() },
  ],
};
const ALL: IssueWorkAllResponse = {
  ...LIST,
  skipped: [
    { key: "DEC-999", session: "claude:gone", code: "not_found" },
    { key: "DEC-1", session: "claude:5e6f", code: "bad_request", message: "agent: an agent is one word" },
  ],
};

function answer(method: string, path: string, json: unknown): Reply | "wait" {
  if (silent) return "wait";
  if (refuse) return { status: refuse.status, json: { error: { code: refuse.code, message: refuse.message } } };
  const taken = (schema: { parse(value: unknown): unknown }) => void schema.parse(json);
  if (method === "POST" && path === "/issues/DEC-1/work") return taken(issueWorkSchema) ?? { json: ONE };
  if (method === "POST" && path === "/issues/work") return taken(issueWorkAllSchema) ?? { json: ALL };
  if (method === "GET" && path === "/issues/work") return { json: LIST };
  if (method === "GET" && path === "/issues/pulse") return { json: { v: "2026-12-24T01:02:03.004Z -", w: LIST.w } };
  if (method === "POST" && path === "/issues/deck")
    return taken(issueDeckSchema) ?? { json: { computer: "laptop", deck: (json as { url: string | null }).url } };
  return { status: 404, json: { error: { code: "not_found", message: `There is no ${path}` } } };
}

beforeEach(async () => {
  sent = [];
  refuse = undefined;
  silent = false;
  f = await cliFixture((method, url, body) => {
    const path = url.replace("/api/v1", "");
    const json = body ? JSON.parse(body) : undefined;
    sent.push({ method, path, body: json });
    return answer(method, path, json);
  });
  useProfile(f);
});
afterEach(() => {
  mock.restoreAll();
  mock.timers.reset();
  return f.close();
});

/** Runs `codesk issue …` here, as the program does it in a process of its own, and gives what it prints. */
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
const work = (...args: string[]) => run("work", ...args);
/** What it says when it does not do it. */
const refused = async (...args: string[]): Promise<string> => {
  const done = await run(...args).then(
    () => undefined,
    (e: unknown) => (e as Error).message,
  );
  return done ?? "it did not fail";
};
const told = () => sent.map(({ method, path, body }) => ({ to: `${method} ${path}`, ...(body as object) }));

describe("codesk issue work <key>", () => {
  it("tells the site of a conversation with one request, and prints the answer as it came", async () => {
    const all = [
      "DEC-1",
      "--session",
      "claude:1a2b",
      "--state",
      "working",
      "--name",
      "Mend the bell",
      "--agent",
      "claude",
      "--branch",
      "fix/dec-1-bell",
      "--deck",
      "https://Deck.example.com/",
      "--project",
      "Deck",
      "--at",
      "1766800000000",
    ];
    const r = await f.run(["issue", "work", ...all, "--json"]);
    expect(r).toMatchObject({ code: 0, stderr: "" });
    expect(JSON.parse(r.stdout)).toEqual(ONE);
    expect(told()).toEqual([
      {
        to: "POST /issues/DEC-1/work",
        session: "claude:1a2b",
        state: "working",
        name: "Mend the bell",
        agent: "claude",
        branch: "fix/dec-1-bell",
        deck: DECK,
        project: "Deck",
        at: 1766800000000,
      },
    ]);
    // For a person it is a few lines.
    expect(await work(...all)).toBe(
      [
        "DEC-1 is worked on in 2 conversations:",
        "  asking   desk · codex:9z (codex, fix/dec-1-bell)",
        `  working  laptop · Mend the bell (claude, fix/dec-1-bell)  ${DECK}/#s=claude%3A1a2b`,
        "A conversation on desk works on this issue too.",
      ].join("\n"),
    );
  });

  it("sends only what it is given: the rest stays as it was told before, and none takes it away", async () => {
    await work("dec-1", "--session", "claude:1a2b", "--state", "waiting");
    await work(
      "DEC-1",
      "--session",
      "claude:1a2b",
      "--state",
      "idle",
      "--name",
      "",
      "--agent",
      "none",
      "--branch",
      "none",
      "--deck",
      "none",
    );
    await work(`${f.origin}/issues/DEC-1`, "--session", "claude:1a2b", "--state", "ended", "--name", "none");
    expect(told()).toEqual([
      { to: "POST /issues/DEC-1/work", session: "claude:1a2b", state: "waiting" },
      {
        to: "POST /issues/DEC-1/work",
        session: "claude:1a2b",
        state: "idle",
        name: null,
        agent: null,
        branch: null,
        deck: null,
      },
      // A conversation can be called "none".
      { to: "POST /issues/DEC-1/work", session: "claude:1a2b", state: "ended", name: "none" },
    ]);
  });

  it("is not how an issue is taken up, and says so to whoever tries", async () => {
    const tries = [
      ["DEC-1"],
      ["DEC-1", "--state", "working"],
      ["DEC-1", "--session", "claude:1a2b"],
      ["DEC-1", "extra", "--session", "claude:1a2b", "--state", "working"],
    ];
    for (const args of tries) {
      const said = await refused("work", ...args);
      expect(said, args.join(" ")).toContain(
        "Usage: codesk issue work <key> --session <id> --state asking|waiting|working|idle|ended",
      );
      expect(said).toContain("To take an issue up: codesk issue start DEC-1");
    }
    expect(await refused("work", "--state", "working", "--session", "claude:1a2b")).toContain(
      "Usage: codesk issue work <key>",
    );
    const one = ["work", "DEC-1", "--session", "s", "--state", "idle"];
    expect(await refused(...one, "--at", "now")).toBe("--at takes a number.");
    expect(await refused(...one, "--deck", "http://127.0.0.1:7842/#t=secret")).toContain(
      "--deck: the address of a Deck is its origin and no more",
    );
    expect(await refused(...one, "--deck", "http://localhost:7842")).toContain(
      "--deck: only this computer can open http://localhost:7842",
    );
    // Told by a program that failed so, it is one line on each of its outputs.
    const r = await f.run(["issue", ...one, "--deck", "http://localhost:7842"]);
    expect(r).toMatchObject({ code: 1, stdout: "" });
    expect(r.stderr.trimEnd().split("\n")).toHaveLength(1);
    expect(sent).toEqual([]);
  });
});

describe("codesk issue work --all", () => {
  const all = {
    deck: DECK,
    sessions: [
      {
        key: "DEC-1",
        session: "claude:1a2b",
        state: "working",
        name: "Mend the bell",
        project: "Deck",
        at: 1766800000000,
      },
      { key: "DEC-999", session: "claude:gone", state: "idle" },
    ],
  };

  it("tells all conversations of the computer at once, from what is piped in or from a file", async () => {
    const piped = await f.run(["issue", "work", "--all", "--file", "-", "--json"], { input: JSON.stringify(all) });
    expect(piped).toMatchObject({ code: 0, stderr: "" });
    expect(JSON.parse(piped.stdout)).toEqual(ALL);
    const file = join(f.work, "sessions.json");
    writeFileSync(file, JSON.stringify({ sessions: [] }));
    expect(await work("--all", "--file", file)).toBe(
      "2 conversations work on issues.\nLeft out: DEC-999 claude:gone (not_found), DEC-1 claude:5e6f (bad_request: agent: an agent is one word).",
    );
    expect(told()).toEqual([
      { to: "POST /issues/work", ...all },
      { to: "POST /issues/work", sessions: [] },
    ]);
  });

  it("needs both words, and JSON; what is wrong with it is said before the site is asked", async () => {
    const usage = "Usage: codesk issue work --all --file <path>|-";
    expect(await refused("work", "--all")).toContain(usage);
    expect(await refused("work", "--file", "-")).toContain(usage);
    expect(await refused("work", "DEC-1", "--all", "--file", "-")).toContain(usage);
    expect(await refused("work", "--all", "--file", "-", "--state", "idle")).toContain(usage);
    expect(await refused("work", "--all", "--file", join(f.work, "missing.json"))).toContain("cannot be read");
    const broken = await f.run(["issue", "work", "--all", "--file", "-", "--json"], { input: "{ sessions:" });
    expect(broken.code).toBe(1);
    expect(broken.stderr).toContain("--file takes JSON");
    expect(JSON.parse(broken.stdout)).toMatchObject({ error: { code: "bad_args" } });
    expect(sent).toEqual([]);
  });
});

describe("codesk issue work", () => {
  it("alone reads all conversations that work on issues", async () => {
    expect(JSON.parse(await work("--json"))).toEqual(LIST);
    expect(await work()).toBe(
      [
        "DEC-1  asking   desk · codex:9z (codex, fix/dec-1-bell)",
        `DEC-1  working  laptop · Mend the bell (claude, fix/dec-1-bell)  ${DECK}/#s=claude%3A1a2b`,
      ].join("\n"),
    );
    expect(told()).toEqual([{ to: "GET /issues/work" }, { to: "GET /issues/work" }]);
  });

  it("is read anew when the pulse has another w: that value is beside the one for the issues, which stays as it was", async () => {
    expect(JSON.parse(await run("pulse", "--json"))).toEqual({ v: "2026-12-24T01:02:03.004Z -", w: LIST.w });
    expect(await run("pulse")).toBe("2026-12-24T01:02:03.004Z -");
  });

  it("gives up when the site has not answered within 15 seconds", async () => {
    silent = true;
    mock.timers.enable({ apis: ["setTimeout"] });
    let failed: unknown;
    const running = runCommand(["issue", "work", "DEC-1", "--session", "claude:1a2b", "--state", "working"]).catch(
      (e: unknown) => (failed = e),
    );
    const moment = () => new Promise((done) => setImmediate(done));
    while (!sent.length) await moment();
    mock.timers.tick(14_900);
    for (let n = 0; n < 20; n++) await moment();
    expect(failed).toBeUndefined();
    mock.timers.tick(100);
    await running;
    expect(failed).toBeInstanceOf(CommandError);
    const { code, message } = failed as CommandError;
    expect([code, message]).toEqual(["network", `${f.origin} did not answer within 15 seconds.`]);
  });
});

describe("codesk issue deck", () => {
  it("names the Deck of this computer by its origin, or takes it away", async () => {
    expect(JSON.parse(await run("deck", "https://Deck.example.com/", "--json"))).toEqual({
      computer: "laptop",
      deck: DECK,
    });
    expect(await run("deck", "none")).toBe("Work on an issue is no longer started in a Deck on laptop.");
    expect(await run("deck", DECK)).toBe(`Work on an issue can be started on laptop: ${DECK}`);
    expect(told()).toEqual([
      { to: "POST /issues/deck", url: DECK },
      { to: "POST /issues/deck", url: null },
      { to: "POST /issues/deck", url: DECK },
    ]);
  });

  it("takes an address that other devices can open, and nothing else", async () => {
    expect(await refused("deck")).toBe("Usage: codesk issue deck <url>|none. Run `codesk issue --help`.");
    expect(await refused("deck", DECK, "more")).toContain("Usage: codesk issue deck <url>|none");
    expect(await refused("deck", `${DECK}/sessions`)).toContain("the address of a Deck is its origin and no more");
    expect(await refused("deck", "http://[::1]:7842")).toContain("only this computer can open");
    expect(sent).toEqual([]);
  });
});

describe("what a program such as Agent Deck runs", () => {
  it("is no tool of agents, and stands at the end of the help, with what takes an issue up", async () => {
    expect(ISSUE_TOOLS.map((tool) => tool.name).filter((name) => /work|deck|takes/.test(name))).toEqual([]);
    expect(ISSUE_COMMANDS.slice(-3).map((command) => command.name)).toEqual([
      "issue work",
      "issue deck",
      "issue takes",
    ]);
    const help = helpOn(["issue", "work"]);
    expect(help).toContain("  codesk issue work <key> --session <id> --state asking|waiting|working|idle|ended");
    expect(help).toContain("  codesk issue work --all --file <path>|-");
    expect(help).toContain("To take an issue up: codesk issue start <key>");
    // Its --name and --agent are its own, and not those of `codesk setup`.
    expect(help).not.toContain("What setup and login call this computer");
    expect(help).not.toContain("Limit setup/install-skills/uninstall");
    expect(help).toContain("  --json ");
    const whole = helpOn(["issue"]);
    expect(whole.indexOf("codesk issue work <key>")).toBeGreaterThan(whole.indexOf("codesk issue import"));
    expect(whole.indexOf("codesk issue deck <url>|none")).toBeGreaterThan(whole.indexOf("codesk issue work <key>"));
    expect(sent).toEqual([]);
  });

  it("answers to both names of the program", () => {
    const { bin } = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8")) as {
      bin: Record<string, string>;
    };
    expect(bin).toEqual({ artifact: "dist/cli.js", codesk: "dist/cli.js" });
  });
});

describe("a command on issues with --json that fails", () => {
  const failure = (r: { stdout: string }) => JSON.parse(r.stdout) as { error: { code: string; message: string } };

  it("prints one line of JSON with a code for programs, and on standard error the same words as without", async () => {
    refuse = { status: 409, code: "too_many", message: "This computer has 40 conversations on issues." };
    const args = ["DEC-1", "--session", "claude:1a2b", "--state", "working"];
    const [plain, json] = await Promise.all([
      f.run(["issue", "work", ...args]),
      f.run(["issue", "work", ...args, "--json"]),
    ]);
    expect(plain).toMatchObject({ code: 1, stdout: "", stderr: `${refuse.message}\n` });
    expect(json).toMatchObject({ code: 1, stderr: `${refuse.message}\n` });
    expect(json.stdout).toBe(`${JSON.stringify({ error: { code: "too_many", message: refuse.message } })}\n`);
  });

  it("does so whichever command of the issues it is, and whatever went wrong", async () => {
    refuse = { status: 404, code: "not_found", message: "There is no issue DEC-1." };
    const commands = [
      ["list"],
      ["DEC-1"],
      ["show", "DEC-1"],
      ["new", "A title", "--project", "Deck"],
      ["edit", "DEC-1", "--state", "done"],
      ["start", "DEC-1", "--branch", "fix"],
      ["done", "DEC-1"],
      ["next", "--everywhere"],
      ["comment", "DEC-1", "Seen."],
      ["ask", "DEC-1", "Which?"],
      ["answer", "DEC-1", "This."],
      ["projects"],
      ["pulse"],
      ["milestone", "Beta", "--project", "Deck"],
      ["work"],
      ["work", "--all", "--file", "-"],
      ["deck", DECK],
      ["takes", "Deck"],
    ];
    const ran = await Promise.all(
      commands.map((args) => f.run(["issue", ...args, "--json"], { input: '{"sessions":[]}' })),
    );
    ran.forEach((r, n) => {
      const what = commands[n]!.join(" ");
      expect(r.code, what).toBe(1);
      expect(r.stdout.trimEnd().split("\n"), what).toHaveLength(1);
      expect(failure(r), what).toEqual({ error: { code: "not_found", message: "There is no issue DEC-1." } });
      expect(r.stderr, what).toBe("There is no issue DEC-1.\n");
    });
    // A line that makes no sense, a site that cannot be reached, a computer that is not paired.
    refuse = undefined;
    const senseless = [["edit"], ["frobnicate", "DEC-1"], ["list", "--no-such-option"]];
    for (const r of await Promise.all(senseless.map((args) => f.run(["issue", ...args, "--json"]))))
      expect(failure(r).error.code).toBe("bad_args");
    await f.close();
    expect(failure(await f.run(["issue", "work", "--json"]))).toEqual({
      error: { code: "network", message: expect.stringContaining(`Could not reach ${f.origin}`) },
    });
    // The other commands are as they were: what they print on standard output is what they were asked for, or nothing.
    expect(await f.run(["projects", "--json"])).toMatchObject({ code: 1, stdout: "" });
    expect((await f.run(["issue", "work", "--", "--json"])).stdout).toBe("");
    const nobody = await f.run(["issue", "work", "--json"], { env: { XDG_CONFIG_HOME: join(f.work, "empty") } });
    expect(failure(nobody).error.code).toBe("not_logged_in");
    expect(nobody.stderr).toContain("Not logged in.");
  });
});
