/** Sprints: what goes into a plan and who says so, what comes of the start, and in which order the issues are taken up. */
import type { IssueDetail, IssueNextResponse, SprintPlanResponse, SprintsResponse, SprintView } from "@codesk/shared";
import { beforeAll, beforeEach, describe, expect, it } from "@codesk/testing";
import type { Actor, Work } from "../src/core/work.ts";
import { start as startSprint } from "../src/sprints/sprints.ts";
import { type Moment, spentIn } from "../src/sprints/times.ts";
import { ORIGIN, sessionCookie, signedFetch, signedJson } from "./support/helpers.ts";
import { agent, begin, guest, issue, json, owner, see, send } from "./support/project.ts";
import { env, SELF } from "./support/runtime.ts";

type Who = typeof owner;
/** Invited to the site, and so somebody who can do something in a project. */
let robin: Who;
beforeAll(async () => {
  await begin();
  robin = await sessionCookie("viewer");
  await env.DB.batch([
    env.DB.prepare("update users set name = 'Robin' where id = ?").bind(robin.userId),
    env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id),
  ]);
});

let n = 0;
/** Each test has a project of its own. */
let project: string;
beforeEach(async () => {
  project = `Harbor${++n}`;
  await json("POST", "/api/v1/issues/trackers", { project, key: `H${String.fromCharCode(64 + n)}` });
});

const make = (title: string, more: object = {}) => issue(project, title, more);
const change = (key: string, update: object) => json("PATCH", `/api/v1/issues/${key}`, update);
const read = async (key: string): Promise<IssueDetail> =>
  (await signedFetch(agent, "GET", `/api/v1/issues/${key}`)).json() as Promise<IssueDetail>;
const sprints = async (): Promise<SprintsResponse> =>
  (await signedFetch(agent, "GET", `/api/v1/sprints?project=${project}`)).json() as Promise<SprintsResponse>;
const propose = (add: string[], more: object = {}): Promise<SprintPlanResponse> =>
  json("POST", "/api/v1/sprints/plan", { project, add: add.map((key) => ({ key })), ...more });
const refused = async (body: object): Promise<string> => {
  const res = await signedJson(agent, "POST", "/api/v1/sprints/plan", { project, ...body });
  const { error } = (await res.json()) as { error: { code: string } };
  return `${res.status} ${error.code}`;
};
const keysOf = (sprint: SprintView | null): string[] => (sprint?.issues ?? []).map(({ key }) => key);
const next = async (): Promise<string | undefined> =>
  ((await json("POST", "/api/v1/issues/next", { projects: [project] })) as IssueNextResponse).issue?.key;

const HTML = { accept: "text/html" };
const deed = (key: string, what: string, more: Record<string, string> = {}, who = owner) =>
  send(`/issues/${key}/sprint`, { what, ...more }, who, HTML);
const versionOf = async (key: string): Promise<string> => {
  const [, number] = key.split("-");
  const sql = "select version from issues where project = ? and number = ?";
  return String(await env.DB.prepare(sql).bind(project, Number(number)).first("version"));
};
const doNow = async (key: string) => deed(key, "now", { version: await versionOf(key) });
/** Sends what the button on the plan sends: `seen` once for each issue, as the screen has it. */
async function start(html?: string, who = owner) {
  const [, form = ""] = (html ?? (await see(`/p/${project}/plan`)).html).split(`action="/p/${project}/plan/start"`);
  const seen = [...form.split("</form>")[0]!.matchAll(/name="seen" value="([^"]+)"/g)].map(([, value]) => value!);
  const body = new URLSearchParams([["csrf", who.csrf], ...seen.map((one) => ["seen", one])]);
  const headers = { cookie: who.cookie, origin: ORIGIN, ...HTML };
  const res = await SELF.fetch(`${ORIGIN}/p/${project}/plan/start`, {
    ...{ method: "POST", headers, body, redirect: "manual" },
  });
  return { status: res.status, to: res.headers.get("location"), text: await res.text() };
}
const history = async (key: string): Promise<string[]> =>
  (
    await env.DB.prepare(
      `select e.actor_name || ' ' || e.kind || coalesce(' ' || nullif(e.detail, '{}'), '') as line from issue_events e
        join issues i on i.id = e.issue_id where i.project = ? and i.number = ? order by e.at, e.rowid`,
    )
      .bind(project, Number(key.split("-")[1]))
      .all<{ line: string }>()
  ).results.map(({ line }) => line);

describe("what an agent proposes", () => {
  it("goes to the end of the plan in the order that it gives, with why, and is begun by nobody yet", async () => {
    const [crane, hook, rope] = [await make("Crane"), await make("Hook"), await make("Rope", { state: "backlog" })];
    const answer = await json("POST", "/api/v1/sprints/plan", {
      project: project.toLowerCase(),
      goal: "A ship is unloaded in an hour",
      add: [{ key: rope, why: "It frays" }, { key: crane }],
    });
    expect(answer.notes).toEqual(["The goal is a proposal until the owner takes it."]);
    await propose([hook]);
    const { running, planned, candidates } = await sprints();
    expect(running).toBeNull();
    expect(planned).toMatchObject({ n: 1, goal: "", state: "planned", ideas: ["A ship is unloaded in an hour"] });
    expect(planned!.url).toMatch(new RegExp(`/p/${project}/plan$`));
    expect(keysOf(planned)).toEqual([rope, crane, hook]);
    expect(candidates).toEqual([]);
    expect(await read(rope)).toMatchObject({
      state: "backlog",
      sprint: { n: 1, state: "planned", why: "It frays", goal: "" },
    });
    expect(await next(), "nobody has started it").toBeUndefined();
    expect((await history(rope)).at(-1)).toBe('laptop sprint {"to":1}');
  });

  it("can say something else of why, and nothing of an issue that says the same twice", async () => {
    const key = await make("Crane");
    await propose([key]);
    const { length } = await history(key);
    await propose([key]);
    await json("POST", "/api/v1/sprints/plan", { project, add: [{ key, why: "It squeaks" }] });
    expect((await read(key)).sprint).toMatchObject({ why: "It squeaks" });
    expect(await history(key)).toHaveLength(length);
  });

  it("has to be an open issue of the project, and one that the owner has not decided about", async () => {
    const [done, reviewed, fine] = [await make("Done", { state: "done" }), await make("Reviewed"), await make("Fine")];
    await send(`/issues/${reviewed}/reviewed`, { version: await versionOf(reviewed) });
    await json("POST", "/api/v1/issues/trackers", { project: "Elsewhere", key: "ELS" });
    const elsewhere = await issue("Elsewhere", "Elsewhere");
    expect(await refused({ add: [{ key: done }] })).toBe("409 closed");
    expect(await refused({ add: [{ key: reviewed }] })).toBe("409 reviewed");
    expect(await refused({ add: [{ key: elsewhere }] })).toBe("400 other_project");
    expect(await refused({ add: [{ key: "ELS-99" }] })).toBe("404 not_found");
    expect(await refused({})).toBe("400 bad_request");
    expect(await refused({ goal: "x".repeat(201) })).toBe("400 bad_request");
    expect(await refused({ goal: "Yes", project: "Nowhere" })).toBe("404 no_tracker");
    // Of several, the good ones go in, and the answer says what is wrong with the others.
    const { notes, planned } = await propose([done, fine, reviewed]);
    expect(keysOf(planned)).toEqual([fine]);
    expect(notes).toEqual([
      `${done} is Done: nothing is to be done.`,
      `The owner has reviewed ${reviewed}: an agent takes it up without waiting for a sprint.`,
    ]);
  });

  it("does not take the place of a goal that the owner has written", async () => {
    for (const goal of ["One", "Two", "Three", "Two", "Four", "Five"]) await propose([], { goal });
    expect((await sprints()).planned!.ideas).toEqual(["Five", "Four", "Two", "Three"]);
    await send(`/p/${project}/plan/goal`, { n: "1", goal: "Mine" });
    expect((await propose([], { goal: "Six" })).notes).toEqual([
      'The goal is "Mine", as the owner wrote it. Yours stands beside it as a proposal.',
    ]);
    expect((await sprints()).planned!.goal).toBe("Mine");
    expect((await propose([], { goal: "Mine" })).notes).toEqual([]);
  });
});

describe("the plan", () => {
  it("is the owner's: they change the order, take out, and say who does what", async () => {
    const [a, b, c] = [await make("A"), await make("B"), await make("C")];
    await propose([a, b]);
    expect((await deed(c, "in")).status).toBe(303);
    await deed(c, "up");
    await deed(a, "down");
    expect(keysOf((await sprints()).planned)).toEqual([c, a, b]);
    await deed(c, "up"); // It is the first already.
    await deed(a, "out");
    expect(keysOf((await sprints()).planned)).toEqual([c, b]);
    expect(await read(a)).toMatchObject({ sprint: null, state: "todo" });
    expect((await send(`/issues/${b}/doer`, { doer: robin.userId })).status).toBe(303);
    expect(await read(b)).toMatchObject({ doer: "Robin" });
    expect((await history(b)).at(-1)).toBe('Owner doer {"to":"Robin"}');
    await send(`/issues/${b}/doer`, { doer: "" });
    expect((await read(b)).doer).toBeNull();
    for (const what of ["in", "out", "up", "by", "now", "leave"])
      expect((await deed(a, what, {}, guest)).status, what).toBe(403);
    expect((await deed(a, "constructor")).status).toBe(400);
    expect((await deed("HAR-999", "in")).status).toBe(404);
  });

  it("gives an issue only to somebody who sees the project", async () => {
    const key = await make("A");
    const members = "insert or replace into spaces (name, access, created_at) values (?, 'members', '2027-01-01')";
    await env.DB.prepare(members).bind(project).run();
    expect((await send(`/issues/${key}/doer`, { doer: robin.userId }, owner, HTML)).status).toBe(400);
    expect((await see(`/p/${project}/plan`, robin)).status).toBe(404);
    expect((await see(`/p/${project}/sprint`, robin)).status).toBe(404);
  });
});

describe("the start", () => {
  it("lets agents take up what they are to do, in the order of the plan, and leaves to people what is theirs", async () => {
    const urgent = await make("Not in it", { priority: "urgent" });
    await send(`/issues/${urgent}/reviewed`, { version: await versionOf(urgent) });
    const [a, b, c] = [await make("A", { state: "backlog" }), await make("B"), await make("C", { priority: "high" })];
    await propose([a, b, c]);
    await send(`/issues/${b}/doer`, { doer: robin.userId });
    expect(await start()).toMatchObject({ status: 303, to: `/p/${project}/sprint` });
    expect(await read(a)).toMatchObject({ state: "todo", reviewed_at: expect.any(String) });
    expect(await read(b)).toMatchObject({ state: "todo", reviewed_at: null, doer: "Robin" });
    expect(await history(a)).toEqual([
      "laptop created",
      'laptop sprint {"to":1}',
      "Owner reviewed",
      'Owner state {"from":"backlog","to":"todo"}',
    ]);
    expect([await next(), await next(), await next(), await next()]).toEqual([a, c, urgent, undefined]);
    const { running, planned } = await sprints();
    expect(running).toMatchObject({ n: 1, state: "running", ideas: [] });
    expect(running!.url).toMatch(new RegExp(`/p/${project}/sprint$`));
    expect(planned).toBeNull();
  });

  it("starts nothing when the plan is not the one that they have seen", async () => {
    const [a, b] = [await make("A"), await make("B")];
    expect((await start()).status, "nothing is in it").toBe(400);
    await propose([a]);
    const { html } = await see(`/p/${project}/plan`);
    await propose([b]);
    const answer = await start(html);
    expect(answer.status).toBe(409);
    expect(answer.text).toContain(b);
    await deed(b, "out");
    await change(a, { body: "Something else" });
    expect((await start(html)).status).toBe(409);
    expect((await read(a)).reviewed_at).toBeNull();
    expect((await start()).status).toBe(303);
    expect((await start(html)).status, "what they have seen has begun").toBe(409);
    expect((await sprints()).running!.n).toBe(1);
  });

  it("does not start what changes at that very moment", async () => {
    const a = await make("A");
    await propose([a]);
    const seen = new Map([[a, Number(await versionOf(a))]]);
    let first = true;
    const batch: D1Database["batch"] = async (statements) => {
      if (first) await change(a, { title: "Another" });
      first = false;
      return env.DB.batch(statements);
    };
    const db = { prepare: (text: string) => env.DB.prepare(text), batch } as D1Database;
    const actor: Actor = { type: "user", id: owner.userId, name: "Owner", role: "root" };
    await expect(startSprint({ db, actor } as Work, project, seen)).rejects.toThrow("The plan has changed");
    expect(first).toBe(false);
    expect((await sprints()).running).toBeNull();
    expect((await read(a)).reviewed_at).toBeNull();
  });

  it("ends the sprint that runs, whose open issues go on in the new one before the others", async () => {
    const [a, b, c, d] = [await make("A"), await make("B"), await make("C"), await make("D")];
    await propose([a, b, c]);
    await start();
    expect(await next()).toBe(a);
    await change(a, { state: "done" });
    expect(await next()).toBe(b);
    await propose([d]);
    // What an agent proposes may be done before the sprint begins: it was done in the one before.
    const e = await make("E");
    await propose([e]);
    await change(e, { state: "done" });
    expect(await refused({ add: [{ key: c }] })).toBe("409 in_sprint");
    await start();
    const { running } = await sprints();
    expect([running!.n, keysOf(running)]).toEqual([2, [b, c, d]]);
    expect((await read(b)).state).toBe("in_progress");
    expect((await read(a)).sprint).toMatchObject({ n: 1, state: "ended" });
    expect((await read(e)).sprint).toMatchObject({ n: 1, state: "ended" });
    expect((await history(c)).at(-1)).toBe('Owner sprint {"from":1,"to":2}');
    expect([await next(), await next()]).toEqual([c, d]);
  });
});

describe("what comes up on the way", () => {
  it("stays out of the sprint until the owner puts it by, or has it done now, before the others", async () => {
    const [a, b] = [await make("A"), await make("B")];
    await propose([a, b]);
    await start();
    const [later, now] = [await make("Later"), await make("Now")];
    expect(keysOf((await sprints()).running)).toEqual([a, b]);
    await deed(later, "by");
    expect((await doNow(now)).status).toBe(303);
    expect(keysOf((await sprints()).running)).toEqual([now, a, b]);
    expect(await next()).toBe(now);
    await make("Urgent", { priority: "urgent" });
    expect((await sprints()).candidates.map(({ title }) => title)).toEqual(["Later", "Urgent"]);
    expect((await history(later)).at(-1)).toBe("Owner put_by");
    expect((await history(now)).filter((line) => line.startsWith("Owner"))).toEqual([
      "Owner reviewed",
      'Owner sprint {"to":1,"now":true}',
    ]);
  });

  it("is where it was once they take that back", async () => {
    const a = await make("A");
    await propose([a]);
    await start();
    const [x, y] = [await make("X"), await make("Y")];
    await deed(x, "by");
    await deed(x, "leave");
    await doNow(y);
    await deed(y, "leave");
    expect(await read(y)).toMatchObject({ sprint: null, reviewed_at: null, state: "todo" });
    expect(keysOf((await sprints()).running)).toEqual([a]);
    await doNow(y);
    expect(await next()).toBe(y);
    expect((await deed(y, "leave")).status, "somebody has begun it").toBe(409);
  });

  it("is not done now when it says something else than what they have read, or when no sprint runs", async () => {
    const a = await make("A");
    expect((await doNow(a)).status).toBe(409);
    await propose([await make("B")]);
    await start();
    const before = await versionOf(a);
    await change(a, { body: "Something else" });
    expect((await deed(a, "now", { version: before })).status).toBe(409);
    expect((await read(a)).sprint).toBeNull();
  });
});

describe("an issue of the sprint that is given back", () => {
  const giveBack = (key: string, who: Who) => send(`/issues/${key}/return`, { body: "Not yet." }, who, HTML);
  const handedToRobin = async (key: string) => {
    await send(`/issues/${key}/receiver`, { receiver: robin.userId });
    await change(key, { report: "It is done." });
  };

  it("goes on by itself, also when it was not the owner who looked at it", async () => {
    const [a, b] = [await make("A"), await make("B")];
    await propose([a]);
    await start();
    await next();
    await handedToRobin(a);
    await handedToRobin(b);
    await giveBack(a, robin);
    await giveBack(b, robin);
    expect(await read(a)).toMatchObject({ state: "todo", reviewed_at: expect.any(String) });
    expect(await next()).toBe(a);
    // Of what is in no sprint the owner has not said that an agent does it.
    expect(await read(b)).toMatchObject({
      state: "todo",
      reviewed_at: null,
      decision_since: expect.any(String),
    });
  });

  it("goes on with the person who does it", async () => {
    const a = await make("A");
    await propose([a]);
    await send(`/issues/${a}/doer`, { doer: robin.userId });
    await start();
    await change(a, { report: "It is done." });
    await giveBack(a, owner);
    expect(await read(a)).toMatchObject({ state: "in_progress", doer: "Robin", reviewed_at: null });
  });
});

describe("what took the time", () => {
  const at = (hour: number, minute = 0) => new Date(Date.UTC(2027, 0, 1, hour, minute)).toISOString();
  const state = (hour: number, to: string, issue = "a"): Moment => ({ issue, at: at(hour), kind: "state", to });
  const HOUR = 36e5;

  it("is told apart, and only counted while the sprint ran", () => {
    const moments: Moment[] = [
      state(1, "in_progress"),
      { issue: "a", at: at(5), kind: "asked", to: "q" },
      { issue: "a", at: at(8), kind: "settled", to: "q" },
      state(9, "in_review"),
      { issue: "a", at: at(11), kind: "returned", to: null },
      state(11, "in_progress"),
      state(12, "in_review"),
      { issue: "a", at: at(13), kind: "accepted", to: null },
      state(20, "done"),
      state(3, "todo", "b"),
    ];
    expect(spentIn(moments, at(4), at(24))).toEqual({
      answers: 3 * HOUR,
      work: 3 * HOUR,
      review: 3 * HOUR,
      returned: 1,
    });
  });

  it("goes on until now for what is not done", () => {
    expect(spentIn([state(1, "in_progress")], at(0), at(3))).toMatchObject({ work: 2 * HOUR, returned: 0 });
    expect(spentIn([], at(0), at(3))).toEqual({ answers: 0, work: 0, review: 0, returned: 0 });
  });
});
