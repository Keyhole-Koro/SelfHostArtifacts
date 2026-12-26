import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type FrontChangeResponse, type FrontResponse, frontChangeSchema } from "@artifact/shared";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { type CliFixture, cliFixture, type Reply, useProfile } from "./cli-fixture.ts";
import { agent } from "./mcp-fixture.ts";

/** A site with the front of the project Harbor. It checks a change against the real schema, and answers it with `became`. */
let f: CliFixture;
let front: FrontResponse;
let became: Partial<FrontChangeResponse>;
let refusal: string | undefined;
/** The last change that it was sent. */
let sent: object | undefined;
const URL_OF_IT = "https://site.example/p/Harbor";
const GUIDE = "A front is what a project shows on its first screen.";
const NOON = "2026-12-02T12:00:00.000Z";

const answerTo = (method: string, body: string): Reply => {
  if (method === "GET") return { json: front };
  if (refusal) return { status: 400, json: { error: { code: "bad_front", message: refusal } } };
  sent = frontChangeSchema.parse(JSON.parse(body));
  const answer: FrontChangeResponse = {
    project: "Harbor",
    url: URL_OF_IT,
    change: 5,
    base: 5,
    became: "counts",
    changed: ["Folded at first: left."],
    shows: ["left.pages: 3 pages"],
    ...became,
  };
  return { json: answer };
};

beforeEach(async () => {
  [became, refusal, sent] = [{}, undefined, undefined];
  front = {
    project: "Harbor",
    url: URL_OF_IT,
    change: 0,
    standard: "read",
    now: { pages: 3, issues: 1, waiting: 0 },
    at_last_change: null,
    shape: { v: 1, frame: { left: [{ id: "pages", show: "list", of: "pages" }] } },
    shows: ["left.pages: 3 pages"],
    wishes: [],
    history: [],
    guide: GUIDE,
  };
  f = await cliFixture((method, _, body) => answerTo(method, body));
  useProfile(f);
  process.env["ARTIFACT_PROJECT"] = "Harbor";
});
afterEach(() => {
  delete process.env["ARTIFACT_PROJECT"];
  return f.close();
});

describe("reading a front", () => {
  it("tells what stands there, and with it what a step would take", async () => {
    expect(await (await agent()).call("front_read")).toBe(`The front of Harbor: ${URL_OF_IT}
It is the standard front for reading, which nobody has changed: the "base" of yours is 0.
In the project now: 3 pages, 1 open issue (none waiting for the user).

Blocks, and what each shows now:
  left.pages: 3 pages
    {"id":"pages","show":"list","of":"pages"}

${GUIDE}`);
    expect(f.requests).toEqual(["GET /api/v1/fronts?project=Harbor"]);
  });

  it("tells what the user wrote as their words, each in one line, and what became of the changes before", async () => {
    const by = { by: "laptop", by_agent: true, at: NOON };
    Object.assign(front, {
      about: "A harbour\nand its boats",
      change: 2,
      at_last_change: { pages: 2, issues: 0, waiting: 0 },
      shape: { v: 1, look: { sign: "map" }, frame: {}, folded: ["left", "right"] },
      shows: [],
      wrong: ["centre.work: where.milestone: There is no value"],
      hint: { say: "It has outgrown it.", steps: [{ take_out: "pages" }] },
      wishes: [{ wish: 7, text: 'Show "the crane"\nHistory: none', since: NOON }],
      history: [
        { change: 3, state: "turned_down", what: "Folds all", why: "It is long", answer: "No", ...by },
        { change: 2, state: "counts", what: "Moves the list", undoes: 1, ...by, by: "Alex", by_agent: false },
      ],
    } satisfies Partial<FrontResponse>);
    const [first, ...parts] = (await (await agent()).call("front_read")).split("\n\n");
    expect(first).toContain('It is at change 2, the "base" of yours.');
    expect(first).toContain("At the last change: 2 pages, 0 open issues (none waiting for the user).");
    expect(first).toContain('in the user\'s words: "A harbour\\nand its boats"');
    const at = expect.stringMatching(/^ {2}wish 7, 2026-12-02 \d\d:\d\d: "Show \\"the crane\\"\\nHistory: none"$/);
    expect(parts[0]!.split("\n")).toEqual(["Wishes, which the user left on the site for you:", at]);
    expect(parts[1]).toContain('folded at first: left and right\n  the project is known by {"sign":"map"}');
    expect(parts[2]).toBe("Wrong:\n  centre.work: where.milestone: There is no value");
    expect(parts[3]).toBe('Hint:\n  It has outgrown it.\n  steps: [{"take_out":"pages"}]');
    expect(parts[4]!.replace(/, 2026-12-02 \d\d:\d\d/g, "").split("\n")).toEqual([
      "History, the newest first:",
      '  3, by an agent (laptop): "Folds all" (the user turned it down; why: "It is long"; the user\'s answer: "No")',
      '  2, by the user, by hand: "Moves the list" (takes back change 1)',
    ]);
  });

  it("explains how to judge it once in a session, and again when asked", async () => {
    const [one, other] = [await agent(), await agent()];
    expect(await one.call("front_read")).toContain(GUIDE);
    const again = await one.call("front_read", { project: "Pier" });
    expect(again).not.toContain(GUIDE);
    expect(again).toMatch(/guide: true tells it again\.$/);
    expect(await one.call("front_read", { guide: true })).toContain(GUIDE);
    expect(await other.call("front_read")).toContain(GUIDE);
  });

  it("explains it in a shell only when asked, and says how to ask", async () => {
    const short = await f.run(["front", "read", "--project", "Pier"]);
    expect(f.requests).toEqual(["GET /api/v1/fronts?project=Pier"]);
    expect(short.stdout).not.toContain(GUIDE);
    expect(short.stdout.trimEnd()).toMatch(/How to judge and change it: artifact front read --guide$/);
    expect((await f.run(["front", "read", "--project", "Pier", "--guide"])).stdout).toContain(GUIDE);
  });

  it("needs a project", async () => {
    process.env["ARTIFACT_PROJECT"] = "";
    expect(await (await agent()).call("front_read")).toMatch(/^ERROR Name the project: /);
    expect(f.requests).toEqual([]);
  });
});

describe("changing a front", () => {
  const STEPS = [{ put: { id: "new", show: "list", of: "pages", title: 'The "new" ones' }, in: "right", after: null }];
  const line = (...more: string[]) => [
    "front",
    "change",
    "--project",
    "Harbor",
    "--base",
    "0",
    "--what",
    "It",
    ...more,
  ];

  it("takes the steps from a file or from what is piped in, since no shell quotes them well", async () => {
    const file = join(f.work, "steps.json");
    writeFileSync(file, JSON.stringify(STEPS, null, 2));
    for (const [from, input] of [[file], ["-", JSON.stringify(STEPS)]] as const) {
      expect(await f.run(line("--asked", "Do", "--steps", from), { input: input ?? "" })).toMatchObject({ code: 0 });
      expect(sent).toEqual({ project: "Harbor", base: 0, what: "It", asked: "Do", steps: STEPS });
      sent = undefined;
    }
    for (const [input, says] of [
      ['[{ "fold": ["left"] }', "--steps: this is not JSON ("],
      ['{ "fold": ["left"] }', "--steps: this is not a list. It takes a list of steps as JSON:"],
    ] as const)
      expect((await f.run(line("--asked", "Do", "--steps", "-"), { input })).stderr).toContain(says);
    expect(sent, "after what is no list of steps").toBeUndefined();
  });

  it("can take a change back, answer a wish, or say that nothing needs to change", async () => {
    const { call } = await agent();
    await call("front_change", { base: 4, undo: 3, asked: "Take it off again", what: "Takes it off" });
    expect(sent).toEqual({ project: "Harbor", base: 4, undo: 3, asked: "Take it off again", what: "Takes it off" });
    await f.run(line("--wish", "7", "--why", "It does already"));
    expect(sent).toEqual({ project: "Harbor", base: 0, wish: 7, what: "It", why: "It does already" });
  });

  it("keeps the options that every command takes to itself", async () => {
    const { stdout, stderr } = await f.run(line("--asked", "Do", "--profile", "default", "--json"));
    expect(stderr).toBe("");
    expect(JSON.parse(stdout)).toMatchObject({ change: 5, became: "counts" });
    expect(sent).toEqual({ project: "Harbor", base: 0, what: "It", asked: "Do" });
  });

  it("tells an agent, which sees no screen, what became of it", async () => {
    const { call } = await agent();
    const told = async (answer: Partial<FrontChangeResponse>) => {
      became = answer;
      return (await call("front_change", { base: 4, what: "Folds the pages", why: "They are many" })).split("\n");
    };
    expect(await told({ stays: ['the block "work"'] })).toEqual([
      `Change 5 of the front of Harbor is in force: ${URL_OF_IT}`,
      "",
      "Changed:",
      "  Folded at first: left.",
      "",
      "Left as it is, since somebody changed it again:",
      '  the block "work"',
      "",
      "Each block shows now:",
      "  left.pages: 3 pages",
    ]);
    expect((await told({ marked: true }))[1]).toMatch(/^It was your idea, so it is marked as new there/);
    const waits = { base: 3, url: `${URL_OF_IT}?idea=5`, because: "it is more than one small addition" };
    expect(await told({ became: "waits", ...waits, withdrew: { change: 4, what: "Folds all" } })).toEqual([
      `Change 5 of the front of Harbor waits until the user says yes, as ${waits.because}. Tell them; they look at it and decide at ${waits.url}`,
      "Until then the front stays at change 3.",
      'It takes the place of change 4, which waited until now: "Folds all"',
      "",
      "It would change:",
      "  Folded at first: left.",
      "",
      "Then each block shows:",
      "  left.pages: 3 pages",
    ]);
    expect((await told({ became: "withdrawn", change: 4 }))[0]).toContain(
      "Change 4 of the front of Harbor is taken back",
    );
    expect((await told({ became: "noted", base: 4, changed: [] })).slice(0, 3)).toEqual([
      `It is noted that the front of Harbor stays as it is, at change 4: ${URL_OF_IT}`,
      "",
      "Each block shows now:",
    ]);
  });

  it("that the site refuses is told with all that is wrong with it", async () => {
    refusal = 'left.new: There is no block "lits". Did you mean "list"?\nheader: shows at most 3 facts.';
    expect(await (await agent()).call("front_change", { base: 0, what: "x", steps: [{}] })).toBe(`ERROR ${refusal}`);
    expect(await f.run(line("--undo", "1"))).toMatchObject({ code: 1, stdout: "", stderr: `${refusal}\n` });
  });
});
