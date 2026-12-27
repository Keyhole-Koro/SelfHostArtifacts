/**
 * The command and the site together, as a program that shows conversations with agents (Agent Deck) uses them: it runs
 * `rolltop issue work … --json` on every change of a conversation, and reads what is printed.
 */
import type { IssueDetail, IssueListResponse, IssueWorkAllResponse, IssueWorkResponse } from "@rolltop/shared";
import { afterAll, beforeAll, describe, expect, it } from "@rolltop/testing";
import { type Computer, computer } from "./support/computer.ts";
import { serve } from "./support/runtime.ts";

let close: () => void;
let laptop: Computer;
let desk: Computer;
let key: string;
const DECK = "https://deck.example.com";

beforeAll(async () => {
  close = await serve();
  [laptop, desk] = [await computer("laptop"), await computer("desk")];
  const made = await laptop.api("POST", "/api/v1/issues", { project: "Harbor", key: "HAR", title: "Mend the crane" });
  key = made.body.issue.key;
});
afterAll(() => close());

/** What a command with --json printed, and how it ended. */
async function json<T>(on: Computer, args: string[], input?: string): Promise<{ code: number | null; said: T }> {
  const { code, stdout, stderr } = await on.run([...args, "--json"], input);
  try {
    return { code, said: JSON.parse(stdout) as T };
  } catch {
    throw new Error(`rolltop ${args.join(" ")} printed no JSON: ${stdout}\n${stderr}`);
  }
}

describe("a program that tells of its conversations with the command", () => {
  it("is answered what the issue has from then on, and every computer reads the same", async () => {
    const one = ["issue", "work", key, "--session", "claude:1a2b", "--state", "working", "--name", "Mend the crane"];
    const more = ["--agent", "claude", "--branch", "fix/har-1-crane", "--deck", `${DECK}/`, "--project", "harbor"];
    const first = await json<IssueWorkResponse>(laptop, [...one, ...more, "--at", String(Date.now())]);
    expect(first).toEqual({
      code: 0,
      said: {
        key,
        work: [
          expect.objectContaining({
            computer: "laptop",
            session: "claude:1a2b",
            name: "Mend the crane",
            agent: "claude",
            branch: "fix/har-1-crane",
            state: "working",
            stale: false,
            here: true,
            deck: DECK,
            url: `${DECK}/#s=claude%3A1a2b`,
          }),
        ],
        notes: [],
      },
    });
    const [record] = first.said.work;
    const [shown, listed, pulse, all] = await Promise.all([
      json<IssueDetail>(laptop, ["issue", "show", key]),
      json<IssueListResponse>(laptop, ["issue", "list", "--everywhere"]),
      json<{ v: string; w: string }>(laptop, ["issue", "pulse"]),
      json<{ w: string; work: object[] }>(desk, ["issue", "work"]),
    ]);
    expect(shown.said.work).toEqual([record]);
    expect(listed.said.issues.map((issue) => issue.work)).toEqual([[record]]);
    expect(pulse.said.w).toMatch(/^1\.\d{4}-/);
    expect(all.said).toEqual({ w: pulse.said.w, work: [{ key, ...record, here: false }] });
  });

  it("is told what is wrong as JSON too, with the words that a person gets", async () => {
    const issue = await laptop.run([
      "issue",
      "work",
      key,
      "--session",
      "claude:1a2b",
      "--state",
      "in_progress",
      "--json",
    ]);
    expect(issue.code).toBe(1);
    const { error } = JSON.parse(issue.stdout) as { error: { code: string; message: string } };
    expect(error.code).toBe("bad_state");
    expect(error.message).toContain(`\`rolltop issue start ${key}\``);
    expect(issue.stderr).toBe(`${error.message}\n`);
    const other = await json(laptop, ["issue", "work", key, "--session", "s", "--state", "idle", "--project", "Quay"]);
    expect(other).toMatchObject({ code: 1, said: { error: { code: "other_project" } } });
    const none = await json(laptop, ["issue", "work", "HAR-999", "--session", "s", "--state", "idle"]);
    expect(none).toMatchObject({ code: 1, said: { error: { code: "not_found" } } });
  });

  it("tells all of them at once, names its Deck, and ends one", async () => {
    const sessions = [
      { key, session: "claude:1a2b", state: "waiting" },
      { key, session: "codex:9z", state: "asking", agent: "codex", project: "Harbor" },
      { key: "HAR-999", session: "claude:gone", state: "idle" },
    ];
    const all = await json<IssueWorkAllResponse>(
      laptop,
      ["issue", "work", "--all", "--file", "-"],
      JSON.stringify({ deck: DECK, sessions }),
    );
    expect(all.code).toBe(0);
    expect(all.said.skipped).toEqual([{ key: "HAR-999", session: "claude:gone", code: "not_found" }]);
    expect(all.said.work.map((w) => [w.key, w.session, w.state, w.name, w.url])).toEqual([
      [key, "codex:9z", "asking", "", `${DECK}/#s=codex%3A9z`],
      [key, "claude:1a2b", "waiting", "Mend the crane", `${DECK}/#s=claude%3A1a2b`],
    ]);
    expect(await json(laptop, ["issue", "deck", `${DECK}/`])).toEqual({
      code: 0,
      said: { computer: "laptop", deck: DECK },
    });
    expect(await json(laptop, ["issue", "deck", "none"])).toEqual({
      code: 0,
      said: { computer: "laptop", deck: null },
    });
    const ended = await json<IssueWorkResponse>(laptop, [
      "issue",
      "work",
      key,
      "--session",
      "codex:9z",
      "--state",
      "ended",
    ]);
    expect(ended.said.work.map((w) => w.session)).toEqual(["claude:1a2b"]);
  });
});
