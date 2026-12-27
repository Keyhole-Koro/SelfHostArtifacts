/** Where an issue is worked on just now: what a program such as Agent Deck tells of the conversations on its computer. */
import type { IssueDetail, IssueListResponse, IssueSummary, IssueWork } from "@rolltop/shared";
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { loadConfig } from "../src/core/env.ts";
import { all, sql } from "../src/core/sql.ts";
import type { Actor } from "../src/core/work.ts";
import { cleanup } from "../src/cron.ts";
import { type ListRow, shownOf } from "../src/fronts/blocks/list.ts";
import { findIssue } from "../src/issues/issues.ts";
import { summaries } from "../src/issues/summaries.ts";
import {
  browserGet,
  browserPost,
  createDevice,
  ORIGIN,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
} from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

let laptop: TestDevice;
let desk: TestDevice;
const HOUR = 36e5;
const DECK = "https://deck.example.com";

beforeAll(async () => {
  laptop = await createDevice("laptop");
  desk = await createDevice("desk");
  await call("POST", "/trackers", { project: "Harbor", key: "HAR" });
});

async function call(method: string, path: string, json?: unknown, by = laptop): Promise<{ status: number; body: any }> {
  const res =
    json === undefined
      ? await signedFetch(by, method, `/api/v1/issues${path}`)
      : await signedJson(by, method, `/api/v1/issues${path}`, json);
  return { status: res.status, body: await res.json() };
}
/** Files an issue in Harbor, and gives its key. */
async function issue(title: string, more: object = {}): Promise<string> {
  const { status, body } = await call("POST", "", { project: "Harbor", title, ...more });
  if (status !== 201) throw new Error(JSON.stringify(body));
  return body.issue.key;
}
/** A computer tells of a conversation. */
const tell = (key: string, report: object, by = laptop) => call("POST", `/${key}/work`, report, by);
/** The same, and what the issue has from then on. */
async function told(key: string, report: object, by = laptop): Promise<IssueWork[]> {
  const { status, body } = await tell(key, report, by);
  if (status !== 200) throw new Error(JSON.stringify(body));
  return body.work;
}
const read = async (key: string, by = laptop): Promise<IssueDetail> =>
  (await call("GET", `/${key}`, undefined, by)).body;
const pulse = async (): Promise<{ v: string; w: string }> => (await call("GET", "/pulse")).body;
const everything = async (by = laptop): Promise<{ w: string; work: (IssueWork & { key: string })[] }> =>
  (await call("GET", "/work", undefined, by)).body;
/** As if nothing had been heard of a conversation for so many hours. */
const silentFor = (session: string, hours: number) =>
  env.DB.prepare("update issue_work set heard_at = ? where session = ?")
    .bind(new Date(Date.now() - hours * HOUR).toISOString(), session)
    .run();
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

describe("the conversations that work on issues", () => {
  it("are none at first: the issue says so, and the pulse has a line for them", async () => {
    const key = await issue("Mend the crane");
    expect((await read(key)).work).toEqual([]);
    const list: IssueListResponse = (await call("GET", "?project=Harbor")).body;
    expect(list.issues.map((i) => i.work)).toEqual([[]]);
    expect(await pulse()).toEqual({ v: expect.stringMatching(/^\d{4}-/), w: "-" });
    expect(await everything()).toEqual({ w: "-", work: [] });
  });
});

describe("a conversation that works on an issue", () => {
  it("is told by its computer, and from then on the issue names it, with the way into its Deck", async () => {
    const key = await issue("Paint the pier");
    const report = {
      session: "claude:1a2b",
      state: "working",
      name: "Paint the pier white",
      agent: "claude",
      branch: "fix/har-2-paint",
      deck: DECK,
    };
    const answer = await tell(key, report);
    expect(answer).toEqual({
      status: 200,
      body: {
        key,
        work: [
          {
            computer: "laptop",
            session: "claude:1a2b",
            name: "Paint the pier white",
            agent: "claude",
            branch: "fix/har-2-paint",
            state: "working",
            since: expect.stringMatching(TIME),
            state_since: expect.stringMatching(TIME),
            updated_at: expect.stringMatching(TIME),
            stale: false,
            here: true,
            deck: DECK,
            url: `${DECK}/#s=claude%3A1a2b`,
          },
        ],
        notes: [],
      },
    });
    const [record] = answer.body.work as IssueWork[];
    expect((await read(key)).work).toEqual([record]);
    // Another computer reads the same, but for whose it is.
    expect((await read(key, desk)).work).toEqual([{ ...record, here: false }]);
    const list: IssueListResponse = (await call("GET", "?project=Harbor")).body;
    expect(list.issues.find((i) => i.key === key)!.work).toEqual([record]);
  });

  it("changes neither the issue nor what tells that an issue changed", async () => {
    const key = await issue("Count the boats");
    const before = { issue: await read(key), v: (await pulse()).v };
    await told(key, { session: "claude:count", state: "working", branch: "count-boats" });
    const { work, ...after } = await read(key);
    expect(after).toEqual({ ...before.issue, work: undefined });
    expect(after).toMatchObject({ state: "todo", branch: null });
    expect((await pulse()).v).toBe(before.v);
    expect(work).toHaveLength(1);
  });

  it("keeps what a report leaves out, and loses what a report gives as null", async () => {
    const key = await issue("Order paint");
    const session = "claude:order";
    const [first] = await told(key, {
      session,
      state: "working",
      name: "Order paint",
      agent: "claude",
      branch: "paint",
      deck: DECK,
    });
    const [second] = await told(key, { session, state: "waiting" });
    expect(second).toEqual({
      ...first,
      state: "waiting",
      state_since: expect.stringMatching(TIME),
      updated_at: expect.stringMatching(TIME),
    });
    expect(second!.since).toBe(first!.since);
    const [third] = await told(key, { session, state: "waiting", name: null, agent: null, branch: null, deck: null });
    expect(third).toMatchObject({ name: "", agent: null, branch: null, deck: null, url: null, state: "waiting" });
    // A name is one line of 120 letters at most: what is longer is cut, not refused.
    const [named] = await told(key, { session, state: "waiting", name: ` Two\nlines ${"é".repeat(200)}` });
    expect(named!.name).toBe(`Two lines ${"é".repeat(110)}`);
    // And one given again from empty is there again.
    expect((await told(key, { session, state: "waiting", agent: "codex" }))[0]).toMatchObject({ agent: "codex" });
  });

  it("asks, waits, works or lies idle, and says since when; one that has ended is gone at once", async () => {
    const key = await issue("Which rope?");
    const session = "codex:rope";
    const since: string[] = [];
    for (const state of ["asking", "waiting", "working", "idle"]) {
      const [record] = await told(key, { session, state, at: Date.now() - 60_000 + since.length * 1000 });
      expect(record!.state).toBe(state);
      since.push(record!.state_since);
    }
    expect([...since].sort()).toEqual(since);
    expect(new Set(since).size).toBe(4);
    // Told the same state again, it is in that state since the first time.
    const again = await told(key, { session, state: "idle" });
    expect(again[0]!.state_since).toBe(since[3]);
    expect(await told(key, { session, state: "ended" })).toEqual([]);
    expect((await read(key)).work).toEqual([]);
    // Nothing is wrong with ending what is not there, or not any more.
    expect((await tell(key, { session, state: "ended" })).status).toBe(200);
    expect((await tell(key, { session: "codex:never", state: "ended" })).status).toBe(200);
  });

  it("has no state of an issue: that is refused, with the command that takes an issue up", async () => {
    const key = await issue("Sand the hull");
    for (const state of ["in_progress", "In Progress", "done", "todo"]) {
      const no = await tell(key, { session: "claude:sand", state });
      expect(no, state).toMatchObject({ status: 400, body: { error: { code: "bad_state" } } });
      expect(no.body.error.message).toContain("the state of a conversation");
      expect(no.body.error.message).toContain(`\`rolltop issue start ${key}\``);
    }
    const unknown = await tell(key, { session: "claude:sand", state: "sleeping" });
    expect(unknown).toMatchObject({ status: 400, body: { error: { code: "bad_state" } } });
    expect(unknown.body.error.message).toContain("asking, waiting, working, idle or ended");
    expect((await tell(key, { session: "claude:sand" })).status).toBe(400);
    expect((await read(key)).work).toEqual([]);
  });

  it("names a Deck only by an address that other devices can open, and nothing but its origin", async () => {
    const key = await issue("Hang the lamps");
    const session = "claude:lamps";
    const refused = [
      "https://deck.example.com/path",
      "https://deck.example.com/?t=secret",
      "https://deck.example.com/#s=other",
      "https://sam@deck.example.com",
      "https://sam:word@deck.example.com",
      "https://deck.example.com\\@elsewhere.example",
      "ftp://deck.example.com",
      "javascript:alert(1)",
      "deck.example.com",
      "",
      `https://${"a".repeat(200)}.example.com`,
      "http://localhost:7842",
      "http://LOCALHOST",
      "http://127.0.0.1:7842",
      "http://127.8.9.1",
      "http://[::1]:7842",
      "http://0.0.0.0:7842",
      "http://[::]:7842",
      "http://[::ffff:127.0.0.1]:7842",
    ];
    for (const deck of refused) {
      const no = await tell(key, { session, state: "working", deck });
      expect(no, deck).toMatchObject({ status: 400, body: { error: { code: "bad_request" } } });
    }
    expect(
      (await tell(key, { session, state: "working", deck: "http://127.0.0.1:7842" })).body.error.message,
    ).toContain("only this computer");
    expect((await read(key)).work).toEqual([]);
    const taken = [
      ["HTTPS://Deck.Example.com:443/", "https://deck.example.com"],
      ["http://tower.tailnet.example:7844", "http://tower.tailnet.example:7844"],
      ["http://100.64.0.5:7844/", "http://100.64.0.5:7844"],
    ];
    for (const [given, kept] of taken) {
      const [record] = await told(key, { session, state: "working", deck: given });
      expect(record).toMatchObject({ deck: kept, url: `${kept}/#s=claude%3Alamps` });
    }
  });

  it("has a key that fits into an address, and an agent's name of one word", async () => {
    const key = await issue("Oil the winch");
    const bad = [
      { session: "a b" },
      { session: "" },
      { session: "x/y" },
      { session: "s&choose=1" },
      { session: "x".repeat(201) },
      { session: "ok", agent: "Claude Code" },
      { session: "ok", agent: "a/b" },
      { session: "ok", agent: "a".repeat(41) },
      { session: "ok", branch: "two words" },
      { session: "ok", at: "now" },
      { session: "ok", at: -1 },
      // Seconds, where milliseconds are meant: it would stand there as a day of January 1970.
      { session: "ok", at: 1766800000 },
    ];
    for (const report of bad)
      expect(await tell(key, { state: "working", ...report }), JSON.stringify(report)).toMatchObject({
        status: 400,
        body: { error: { code: "bad_request" } },
      });
    const good = await told(key, { session: `A.z_0:9-${"x".repeat(192)}`, state: "working", agent: "claude-code-2" });
    expect(good).toHaveLength(1);
  });

  it("is tied to an issue that is there, and of the project that its folder is in", async () => {
    const key = await issue("Tar the roof");
    const other = await tell(key, { session: "claude:tar", state: "working", project: "Lighthouse" });
    expect(other).toMatchObject({ status: 409, body: { error: { code: "other_project" } } });
    expect(other.body.error.message).toContain("Harbor");
    expect((await read(key)).work).toEqual([]);
    expect(await told(key, { session: "claude:tar", state: "working", project: "harbor" })).toHaveLength(1);
    // That it has ended is taken from any folder: the record would stay otherwise, and nothing is noted by it.
    expect(await told(key, { session: "claude:tar", state: "ended", project: "Lighthouse" })).toEqual([]);
    expect(await tell("HAR-9999", { session: "claude:tar", state: "working" })).toMatchObject({
      status: 404,
      body: { error: { code: "not_found" } },
    });
    expect(await tell("NOP-1", { session: "claude:tar", state: "working" })).toMatchObject({ status: 404 });
    expect(await tell("nothing", { session: "claude:tar", state: "working" })).toMatchObject({
      status: 400,
      body: { error: { code: "bad_issue" } },
    });
  });

  it("belongs to the computer that told it: no other one changes it or ends it", async () => {
    const key = await issue("Splice the rope");
    const session = "claude:same";
    await told(key, { session, state: "working", name: "On the laptop" });
    const both = await tell(key, { session, state: "asking", name: "On the desk" }, desk);
    expect(both.body.work.map((w: IssueWork) => [w.computer, w.state, w.name, w.here])).toEqual([
      ["desk", "asking", "On the desk", true],
      ["laptop", "working", "On the laptop", false],
    ]);
    expect(both.body.notes).toEqual(["A conversation on laptop works on this issue too."]);
    expect(await told(key, { session, state: "ended" }, desk)).toMatchObject([
      { computer: "laptop", state: "working" },
    ]);
  });

  it("is not set back by a report that was longer on its way", async () => {
    const key = await issue("Scrape the keel");
    const session = "claude:keel";
    const now = Date.now();
    await told(key, { session, state: "working", at: now - 2000 });
    const late = await tell(key, { session, state: "waiting", name: "Late", at: now - 3000 });
    expect(late.status).toBe(200);
    expect(late.body.work).toMatchObject([{ state: "working", name: "" }]);
    expect(await told(key, { session, state: "ended", at: now - 3000 })).toHaveLength(1);
    // A state is since when its computer saw it.
    const [asked] = await told(key, { session, state: "asking", at: now - 1000 });
    expect(asked).toMatchObject({ state: "asking", state_since: new Date(now - 1000).toISOString() });
    // A clock that is far ahead does not shut out what comes after: its time counts as now.
    const [ahead] = await told(key, { session, state: "working", at: now + 2 * HOUR });
    expect(Date.parse(ahead!.state_since) - now).toBeLessThan(60_000);
    expect(await told(key, { session, state: "idle" })).toMatchObject([{ state: "idle" }]);
    expect(await told(key, { session, state: "ended", at: Date.now() + 1 })).toEqual([]);
  });

  it("is one of 40 at most that a computer has, which shuts no other computer out", async () => {
    const [tower, other] = [await createDevice("tower"), await createDevice("other")];
    const key = await issue("Stack the crates");
    for (let n = 0; n < 40; n++) await told(key, { session: `claude:${n}`, state: "idle" }, tower);
    const full = await tell(key, { session: "claude:40", state: "working" }, tower);
    expect(full).toMatchObject({ status: 409, body: { error: { code: "too_many" } } });
    expect(full.body.error.message).toContain("40");
    // What it has can still change, and the others still tell theirs.
    expect((await told(key, { session: "claude:7", state: "working" }, tower))[0]).toMatchObject({
      session: "claude:7",
      state: "working",
    });
    expect((await tell(key, { session: "claude:40", state: "working" }, other)).status).toBe(200);
    await told(key, { session: "claude:0", state: "ended" }, tower);
    expect((await tell(key, { session: "claude:40", state: "working" }, tower)).status).toBe(200);
    expect((await read(key)).work).toHaveLength(41);
  });

  it("comes in the order of who needs the reader most, and is stale after 13 hours of silence", async () => {
    const key = await issue("Mark the channel");
    const states = { "s:idle": "idle", "s:working": "working", "s:asking": "asking", "s:waiting": "waiting" };
    for (const [session, state] of Object.entries(states)) await told(key, { session, state });
    await told(key, { session: "s:quiet", state: "asking" });
    await silentFor("s:quiet", 13.1);
    await silentFor("s:idle", 12.9);
    const work = (await read(key)).work;
    expect(work.map((w) => [w.session, w.stale])).toEqual([
      ["s:asking", false],
      ["s:waiting", false],
      ["s:working", false],
      ["s:idle", false],
      ["s:quiet", true],
    ]);
    // It is heard of again.
    const again = await told(key, { session: "s:quiet", state: "asking" });
    expect(again.map((w) => [w.session, w.stale]).slice(0, 2)).toEqual([
      ["s:asking", false],
      ["s:quiet", false],
    ]);
  });

  it("names its agent as its program does: in letters of either case, digits, dots, underscores and hyphens", async () => {
    const key = await issue("Caulk the seams");
    const agentOf = async (agent: string) =>
      (await told(key, { session: "claude:seams", state: "working", agent })).map((w) => w.agent);
    expect(await agentOf("gpt-5.1")).toEqual(["gpt-5.1"]);
    expect(await agentOf("claude_code")).toEqual(["claude_code"]);
    // It is one word, in small letters wherever it is shown.
    expect(await agentOf(" Claude ")).toEqual(["claude"]);
    // What is no such word is refused, and nothing changes. The answer says what an agent is.
    for (const agent of ["Claude Code", "クロード", "", "a".repeat(41)]) {
      const { status, body } = await tell(key, { session: "claude:seams", state: "idle", agent });
      expect([status, body.error.code], agent).toEqual([400, "bad_request"]);
      expect(body.error.message).toMatch(/^agent: an agent is 1 to 40 letters, digits, dots, underscores and hyphens/);
    }
    expect((await read(key)).work).toMatchObject([{ state: "working", agent: "claude" }]);
  });

  it("is still named with its Deck and the way into it when nothing was heard of it for 13 hours: only a screen leaves the way out", async () => {
    const key = await issue("Dredge the channel");
    await told(key, { session: "claude:dredge", state: "waiting", deck: DECK });
    await silentFor("claude:dredge", 13.1);
    const expected = { stale: true, state: "waiting", deck: DECK, url: `${DECK}/#s=claude%3Adredge` };
    expect((await read(key)).work).toMatchObject([expected]);
    const list: IssueListResponse = (await call("GET", "?project=Harbor")).body;
    expect(list.issues.find((one) => one.key === key)!.work).toMatchObject([expected]);
    expect((await everything()).work.find((w) => w.key === key)).toMatchObject(expected);
  });
});

describe("all conversations of a computer, told at once", () => {
  const A = "https://a.deck.example.com";
  const B = "https://b.deck.example.com";
  const mine = async (by: TestDevice) =>
    (await everything(by)).work.filter((w) => w.here).map((w) => `${w.key} ${w.session} ${w.state} ${w.deck ?? "-"}`);

  it("are what the computer has from then on, for the Deck that told them", async () => {
    const [tower, other] = [await createDevice("tower"), await createDevice("other")];
    const [one, two] = [await issue("Dredge the basin"), await issue("Lay the buoys")];
    await told(one, { session: "s1", state: "working", name: "Dredging", deck: A, at: Date.now() + 1000 }, tower);
    await told(one, { session: "s2", state: "working", deck: A }, tower);
    await told(two, { session: "s3", state: "working", deck: B }, tower);
    await told(two, { session: "s4", state: "working" }, tower);
    await told(one, { session: "s1", state: "working", deck: A }, other);
    const all = await call(
      "POST",
      "/work",
      {
        deck: `${A}/`,
        sessions: [
          { key: one, session: "s1", state: "idle", at: Date.now() - 5000 },
          { key: two.toLowerCase(), session: "s5", state: "asking", name: "Buoys", agent: "codex", branch: "buoys" },
        ],
      },
      tower,
    );
    expect(all.status).toBe(200);
    expect(all.body.skipped).toEqual([]);
    expect(all.body.w).toMatch(/^\d+\.\d{4}-/);
    expect(all.body).toEqual({ ...(await everything(tower)), skipped: [] });
    expect(await mine(tower)).toEqual([
      `${two} s5 asking ${A}`,
      `${two} s3 working ${B}`,
      `${two} s4 working -`,
      `${one} s1 idle ${A}`,
    ]);
    // What it does not say of one that was there stays.
    expect((await read(one, tower)).work.find((w) => w.here)).toMatchObject({ name: "Dredging", state: "idle" });
    expect(await mine(other)).toEqual([`${one} s1 working ${A}`]);
    // Without a Deck's address it is about those that have none. None at all is a report like any other.
    expect((await call("POST", "/work", { sessions: [] }, tower)).status).toBe(200);
    expect(await mine(tower)).toEqual([`${two} s5 asking ${A}`, `${two} s3 working ${B}`, `${one} s1 idle ${A}`]);
    expect((await call("POST", "/work", { deck: A, sessions: [] }, tower)).status).toBe(200);
    expect(await mine(tower)).toEqual([`${two} s3 working ${B}`]);
  });

  it("leave out what cannot be tied, and say so; the rest counts", async () => {
    const tower = await createDevice("tower");
    const key = await issue("Weld the rail");
    const session = { session: "s1", state: "working" };
    const all = await call(
      "POST",
      "/work",
      {
        deck: A,
        sessions: [
          { ...session, key: "HAR-9999" },
          { ...session, key: "NOP-1" },
          { ...session, key, project: "Lighthouse" },
          { ...session, key, session: "s2", project: "Harbor" },
        ],
      },
      tower,
    );
    expect(all.body.skipped).toEqual([
      { key: "HAR-9999", session: "s1", code: "not_found" },
      { key: "NOP-1", session: "s1", code: "not_found" },
      { key, session: "s1", code: "other_project" },
    ]);
    expect(await mine(tower)).toEqual([`${key} s2 working ${A}`]);
  });

  it("leave out one that is not as a single report has to be, and say what is wrong with it; the rest counts", async () => {
    const tower = await createDevice("tower");
    const key = await issue("Splice the hawser");
    await told(key, { session: "s1", state: "working", deck: A }, tower);
    await told(key, { session: "s2", state: "working", deck: A }, tower);
    const all = await call(
      "POST",
      "/work",
      {
        deck: A,
        sessions: [
          { key, session: "s1", state: "idle", agent: "GPT-5.1" },
          { key, session: "s2", state: "idle", agent: "Claude Code" },
          { key, session: "s 3", state: "idle" },
          { key, session: "s4", state: "in_progress" },
          { key, session: "s5", state: "resting" },
          { key, session: "s6", state: "idle", at: "now" },
          { key: "the hawser", session: "s7", state: "idle" },
          { key, session: "s8", state: "asking" },
        ],
      },
      tower,
    );
    expect(all.status).toBe(200);
    const left = (session: string, code: string, says: RegExp, of = key) => ({
      key: of,
      session,
      code,
      message: expect.stringMatching(says),
    });
    expect(all.body.skipped).toEqual([
      left("s2", "bad_request", /^agent: an agent is 1 to 40 letters/),
      left("s 3", "bad_request", /^session: a session is 1 to 200/),
      left("s4", "bad_state", /is a state of the issue/),
      left("s5", "bad_state", /no state "resting" of a conversation/),
      left("s6", "bad_request", /^at: /),
      left("s7", "bad_request", /^key: .*is not an issue/, "the hawser"),
    ]);
    // Those of the right form are what the Deck has from then on. One that was left out is not among them.
    expect(await mine(tower)).toEqual([`${key} s8 asking ${A}`, `${key} s1 idle ${A}`]);
    expect((await read(key, tower)).work.find((w) => w.session === "s1")).toMatchObject({ agent: "gpt-5.1" });
  });

  it("are 40 at most, in a file that is as it has to be", async () => {
    const tower = await createDevice("tower");
    const key = await issue("Rig the mast");
    const sessions = (n: number) => Array.from({ length: n }, (_, i) => ({ key, session: `s${i}`, state: "idle" }));
    expect((await call("POST", "/work", { deck: A, sessions: sessions(41) }, tower)).status).toBe(400);
    // A file is refused as a whole when it is no such file, or when one of them does not say which conversation it is.
    for (const wrong of [
      { sessions: [{ session: "s1", state: "idle" }] },
      { sessions: [{ key, state: "idle" }] },
      { sessions: [{ key, session: 1, state: "idle" }] },
      { sessions: ["s1"] },
      { sessions: { key, session: "s1", state: "idle" } },
      { deck: "http://localhost:7842", sessions: [] },
      { deck: A },
      {},
    ])
      expect((await call("POST", "/work", wrong, tower)).status, JSON.stringify(wrong)).toBe(400);
    expect(await mine(tower)).toEqual([]);
    // Those of another Deck on the same computer count for its 40: what does not fit is left out, and said.
    await told(key, { session: "trial", state: "idle", deck: B }, tower);
    const full = await call("POST", "/work", { deck: A, sessions: sessions(40) }, tower);
    expect(full.body.skipped).toEqual([{ key, session: "s39", code: "too_many" }]);
    expect(await mine(tower)).toHaveLength(40);
    // One that has ended is not told any more, and is gone.
    const less = await call("POST", "/work", { deck: A, sessions: sessions(39) }, tower);
    expect(less.body.skipped).toEqual([]);
    expect(await mine(tower)).toHaveLength(40);
  });
});

describe("all conversations of the site", () => {
  it("are read at once, each with the key of its issue, by any paired computer", async () => {
    const key = await issue("Paint the bollards");
    await told(key, { session: "claude:bollards", state: "asking", name: "Bollards", deck: DECK });
    const all = await call("GET", "/work", undefined, desk);
    expect(all.status).toBe(200);
    expect(all.body.w).toBe((await pulse()).w);
    expect(all.body.work.find((w: IssueWork) => w.session === "claude:bollards")).toEqual({
      key,
      computer: "laptop",
      session: "claude:bollards",
      name: "Bollards",
      agent: null,
      branch: null,
      state: "asking",
      since: expect.stringMatching(TIME),
      state_since: expect.stringMatching(TIME),
      updated_at: expect.stringMatching(TIME),
      stale: false,
      here: false,
      deck: DECK,
      url: `${DECK}/#s=claude%3Abollards`,
    });
    // Those that need the reader come first, whatever issue they are on.
    const ranks = all.body.work.map((w: IssueWork) =>
      w.stale ? 4 : ["asking", "waiting", "working", "idle"].indexOf(w.state),
    );
    expect([...ranks].sort()).toEqual(ranks);
  });
});

describe("the pulse", () => {
  it("has a value of its own for the conversations, which changes when what is shown of them does", async () => {
    const key = await issue("Clear the slipway");
    const session = "claude:slip";
    const { v } = await pulse();
    let { w: before } = await pulse();
    const changes = async (report: object): Promise<boolean> => {
      await told(key, { session, ...report });
      const { w } = await pulse();
      const changed = w !== before;
      before = w;
      return changed;
    };
    expect(await changes({ state: "working", name: "Slipway" })).toBe(true);
    expect(before).toMatch(/^\d+\.\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    const count = Number(before.split(".")[0]);
    // The same again, as every six hours, is no news.
    expect(await changes({ state: "working", name: "Slipway" })).toBe(false);
    expect(await changes({ state: "working" })).toBe(false);
    expect(await changes({ state: "waiting" })).toBe(true);
    expect(await changes({ state: "waiting", name: "Slipway, again" })).toBe(true);
    expect(await changes({ state: "waiting", agent: "claude" })).toBe(true);
    expect(await changes({ state: "waiting", branch: "slip" })).toBe(true);
    expect(await changes({ state: "waiting", deck: DECK })).toBe(true);
    expect(await changes({ state: "waiting", deck: DECK, branch: "slip", agent: "claude" })).toBe(false);
    expect(await changes({ state: "waiting", branch: null })).toBe(true);
    // One that was stale and is heard of again shows differently.
    await silentFor(session, 14);
    expect(await changes({ state: "waiting" })).toBe(true);
    expect(await changes({ state: "ended" })).toBe(true);
    expect(Number(before.split(".")[0])).toBe(count - 1);
    // None of that is a change of an issue: who shows issues does not read them again.
    expect((await pulse()).v).toBe(v);
  });
});

describe("the Deck of a computer, where one starts work on an issue", () => {
  const deckOf = async (device: TestDevice) =>
    (await env.DB.prepare("select deck from devices where id = ?").bind(device.id).first<{ deck: string | null }>())!
      .deck;

  it("is named by that computer, by its origin, and taken away by it", async () => {
    const tower = await createDevice("tower");
    expect(await deckOf(tower)).toBeNull();
    expect(await call("POST", "/deck", { url: "https://Deck.example.com/" }, tower)).toEqual({
      status: 200,
      body: { computer: "tower", deck: DECK },
    });
    expect([await deckOf(tower), await deckOf(laptop)]).toEqual([DECK, null]);
    for (const url of ["http://localhost:7842", "https://deck.example.com/x", "deck", 5])
      expect(await call("POST", "/deck", { url }, tower), String(url)).toMatchObject({
        status: 400,
        body: { error: { code: "bad_request" } },
      });
    expect((await call("POST", "/deck", {}, tower)).status).toBe(400);
    expect(await deckOf(tower)).toBe(DECK);
    // What a conversation says of its Deck is about that conversation alone.
    const key = await issue("Test the horn");
    await told(key, { session: "claude:horn", state: "working", deck: "https://trial.example.com" }, tower);
    expect(await deckOf(tower)).toBe(DECK);
    expect(await call("POST", "/deck", { url: null }, tower)).toEqual({
      status: 200,
      body: { computer: "tower", deck: null },
    });
    expect(await deckOf(tower)).toBeNull();
  });
});

describe("what is left of conversations", () => {
  const left = async (session: string) =>
    (await env.DB.prepare("select count(*) as n from issue_work where session = ?")
      .bind(session)
      .first<{ n: number }>())!.n;

  it("goes with the daily cleanup after 7 days of silence", async () => {
    const key = await issue("Empty the bilge");
    await told(key, { session: "s:week", state: "working" });
    await told(key, { session: "s:days", state: "working" });
    await silentFor("s:week", 7 * 24 + 1);
    await silentFor("s:days", 6 * 24);
    await cleanup(env, loadConfig(env));
    expect([await left("s:week"), await left("s:days")]).toEqual([0, 1]);
    expect((await read(key)).work.map((w) => [w.session, w.stale])).toEqual([["s:days", true]]);
  });

  it("goes at once with a computer that is revoked, and so does the address of its Deck", async () => {
    const tower = await createDevice("tower");
    const owner = await sessionCookie("root");
    const key = await issue("Lock the shed");
    await call("POST", "/deck", { url: DECK }, tower);
    await told(key, { session: "s:tower", state: "asking", deck: DECK }, tower);
    await told(key, { session: "s:laptop", state: "working" });
    const before = (await pulse()).w;
    const revoked = await browserPost(`/settings/devices/${tower.id}/revoke`, owner.cookie, { csrf: owner.csrf });
    expect(revoked.status).toBe(303);
    expect((await read(key)).work.map((w) => w.session)).toEqual(["s:laptop"]);
    expect(await left("s:tower")).toBe(0);
    expect((await pulse()).w).not.toBe(before);
    const row = await env.DB.prepare("select deck, revoked_at from devices where id = ?").bind(tower.id).first();
    expect(row).toMatchObject({ deck: null, revoked_at: expect.stringMatching(TIME) });
  });

  it("is not shown of an issue in the trash, and goes when the issue is forgotten", async () => {
    const owner = await sessionCookie("root");
    const key = await issue("Burn the old nets");
    await told(key, { session: "s:nets", state: "working" });
    expect((await browserPost(`/issues/${key}/delete`, owner.cookie, { csrf: owner.csrf })).status).toBe(303);
    expect((await everything()).work.filter((w) => w.key === key)).toEqual([]);
    expect((await tell(key, { session: "s:nets", state: "waiting" })).status).toBe(404);
    const gone = await call("POST", "/work", { sessions: [{ key, session: "s:other", state: "idle" }] }, desk);
    expect(gone.body.skipped).toEqual([{ key, session: "s:other", code: "not_found" }]);
    expect(await left("s:nets")).toBe(1);
    await env.DB.prepare("update issues set deleted_at = ? where deleted_at is not null")
      .bind(new Date(Date.now() - 31 * 24 * HOUR).toISOString())
      .run();
    await cleanup(env, loadConfig(env));
    expect(await left("s:nets")).toBe(0);
  });
});

describe("who is no paired computer", () => {
  const asked = (cookie?: string) =>
    Promise.all(
      (
        [
          ["GET", "/work"],
          ["POST", "/work"],
          ["POST", "/HAR-1/work"],
          ["POST", "/deck"],
          ["GET", "/pulse"],
        ] as const
      ).map(async ([method, path]) => {
        const res = await SELF.fetch(`${ORIGIN}/api/v1/issues${path}`, {
          method,
          headers: { ...(cookie && { cookie }), origin: ORIGIN, "content-type": "application/json" },
          ...(method === "POST" && { body: JSON.stringify({ sessions: [], session: "s", state: "idle", url: null }) }),
        });
        return res.status;
      }),
    );

  it("is told nothing by these addresses and changes nothing through them, signed in or not", async () => {
    const [owner, guest] = [await sessionCookie("root"), await sessionCookie("viewer")];
    const before = await everything();
    expect(await asked()).toEqual([401, 401, 401, 401, 401]);
    expect(await asked(guest.cookie)).toEqual([401, 401, 401, 401, 401]);
    expect(await asked(owner.cookie)).toEqual([401, 401, 401, 401, 401]);
    expect(await everything()).toEqual(before);
    // A computer that was revoked is none, and nothing that it told is shown.
    const gone = await createDevice("gone");
    const key = await issue("Raise the flag");
    await told(key, { session: "s:gone", state: "working" }, gone);
    await env.DB.prepare("update devices set revoked_at = ? where id = ?")
      .bind(new Date().toISOString(), gone.id)
      .run();
    expect((await call("GET", "/work", undefined, gone)).status).toBe(401);
    expect((await tell("HAR-1", { session: "s", state: "idle" }, gone)).status).toBe(401);
    expect((await read(key)).work).toEqual([]);
    expect((await everything()).work.filter((w) => w.session === "s:gone")).toEqual([]);
  });

  it("who is invited learns where an issue is worked on, but not what waits for the owner, nor the way in", async () => {
    const key = await issue("Caulk the deck", { branch: "caulk" });
    const now = Date.now();
    await told(key, {
      session: "claude:caulk",
      state: "asking",
      name: "Caulking, and a private word",
      agent: "claude",
      branch: "caulk",
      deck: DECK,
      at: now - 5000,
    });
    await told(key, { session: "claude:calm", state: "idle", name: "Later", deck: DECK, at: now - 9000 });
    await told(key, { session: "claude:wait", state: "waiting", name: "Your turn" }, desk);
    const [number] = [Number(key.split("-")[1])];
    const as = async (actor: Actor): Promise<IssueSummary> => {
      const reader = { db: env.DB, actor };
      const row = (await findIssue(reader, { key: "HAR", number }))!;
      return (await summaries({ ...reader, config: loadConfig(env) } as Parameters<typeof summaries>[0], [row]))[0]!;
    };
    const guest: Actor = { type: "user", id: "u-guest", name: "Sam", role: "viewer" };
    const owner: Actor = { type: "user", id: "u-owner", name: "Alex", role: "root" };
    const since = new Date(now - 5000).toISOString();
    expect((await as(guest)).work).toEqual([
      {
        computer: "laptop",
        session: "",
        name: "",
        agent: "claude",
        branch: "caulk",
        state: "working",
        since,
        state_since: since,
        updated_at: expect.stringMatching(TIME),
        stale: false,
        here: false,
        deck: null,
        url: null,
      },
      expect.objectContaining({ computer: "desk", session: "", name: "", state: "working", url: null }),
      expect.objectContaining({ computer: "laptop", session: "", name: "", state: "idle", deck: null, url: null }),
    ]);
    // The owner in a browser sees all of it; it is no computer, so none is "here".
    expect((await as(owner)).work.map((w) => [w.session, w.state, w.name, w.here, w.url])).toEqual([
      ["claude:caulk", "asking", "Caulking, and a private word", false, `${DECK}/#s=claude%3Acaulk`],
      ["claude:wait", "waiting", "Your turn", false, null],
      ["claude:calm", "idle", "Later", false, `${DECK}/#s=claude%3Acalm`],
    ]);
    // The screen of the issue still opens for both.
    const session = await sessionCookie("viewer");
    expect((await browserGet(`/issues/${key}`, session.cookie)).status).toBe(200);
  });
});

describe("the lists and the board of a project", () => {
  it("get the conversations with every row of an issue, as much as the reader may know", async () => {
    const key = await issue("Grease the davits");
    await told(key, { session: "claude:davits", state: "waiting", name: "Davits", agent: "claude", deck: DECK });
    const rows = async (actor: Actor): Promise<ListRow[]> => {
      const look = { reader: { db: env.DB, actor }, project: "Harbor", picked: {} };
      const chosen = sql`select i.n as "row" from issues i where i.number = ${Number(key.split("-")[1])}`;
      return all(env.DB, shownOf({ id: "b1", show: "list", of: "issues" }, look, chosen));
    };
    const [forOwner] = await rows({ type: "user", id: "u-owner", name: "Alex", role: "root" });
    expect(JSON.parse(forOwner!["work"] as string)).toEqual([
      expect.objectContaining({ computer: "laptop", session: "claude:davits", state: "waiting", name: "Davits" }),
    ]);
    const [forGuest] = await rows({ type: "user", id: "u-guest", name: "Sam", role: "viewer" });
    expect(JSON.parse(forGuest!["work"] as string)).toEqual([
      expect.objectContaining({ computer: "laptop", session: "", state: "working", name: "", deck: null }),
    ]);
  });
});
