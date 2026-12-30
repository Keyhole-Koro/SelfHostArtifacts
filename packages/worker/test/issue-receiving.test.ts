/** Somebody receives what was made for an issue, or gives it back: who can, what it leads to, and when it ends. */
import type { IssueDetail, IssueListResponse, IssueSummary } from "@codesk/shared";
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { sessionCookie, signedFetch, signedJson } from "./support/helpers.ts";
import { agent, begin, guest, hiddenIn, issue, json, owner, see, send } from "./support/project.ts";
import { env } from "./support/runtime.ts";

type Who = typeof owner;
/** Invited to this site, and to a project that is only for its members. */
let robin: Who;
const HTML = { accept: "text/html" };

beforeAll(async () => {
  await begin();
  robin = await sessionCookie("viewer");
  await env.DB.batch([
    env.DB.prepare("update users set name = 'Robin' where id = ?").bind(robin.userId),
    env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id),
  ]);
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  await json("POST", "/api/v1/issues/trackers", { project: "Vault", key: "VAU" });
  await env.DB.batch([
    env.DB.prepare(
      "insert or replace into spaces (name, access, created_at) values ('Vault', 'members', '2027-01-01')",
    ),
    env.DB.prepare("insert into space_members (space, user_id, role) values ('Vault', ?, 'viewer')").bind(robin.userId),
  ]);
});

const read = async (key: string): Promise<IssueDetail> =>
  (await signedFetch(agent, "GET", `/api/v1/issues/${key}`)).json() as Promise<IssueDetail>;
const change = (key: string, update: object) => json("PATCH", `/api/v1/issues/${key}`, update);
/** An issue whose work an agent has handed over. */
const handed = async (title: string, report = "It is done.", project = "Harbor"): Promise<string> => {
  const key = await issue(project, title);
  await change(key, { report });
  return key;
};

const versionOf = async (key: string, who: Who): Promise<string> => {
  const review = (await see(`/p/${key.startsWith("VAU") ? "Vault" : "Harbor"}/review?issue=${key}`, who)).html;
  return hiddenIn(review, `/issues/${key}/accept`)["version"]!;
};
const accept = async (key: string, who = owner) =>
  send(`/issues/${key}/accept`, { version: await versionOf(key, who) }, who, HTML);
const takeBack = (key: string, who = owner) => send(`/issues/${key}/accept`, { take_back: "1" }, who, HTML);
const giveBack = (key: string, body: string, who = owner) => send(`/issues/${key}/return`, { body }, who, HTML);
const name = (key: string, who: Who | null) => send(`/issues/${key}/receiver`, { receiver: who?.userId ?? "" });

let pulls = 100;
/** What GitHub tells of a pull request, by the agent that has asked for it: each time a minute later. */
async function pull(key: string, more: object = {}, n = ++pulls): Promise<number> {
  const about = { title: `${key}: x`, branch: "work", body: "", into_default: true, by: "kim", head: "a".repeat(40) };
  const at = new Date(Date.now() + ++minutes * 60_000).toISOString();
  const url = `https://github.com/o/harbor/pull/${n}`;
  await json("POST", "/api/v1/issues/pulls", { pulls: [{ url, state: "open", at, ...about, ...more }] });
  return n;
}
let minutes = 0;

const history = async (key: string): Promise<string[]> =>
  (
    await env.DB.prepare(
      `select e.actor_name || ' ' || e.kind || coalesce(' ' || json_extract(e.detail, '$.to'), '') as line
        from issue_events e join issues i on i.id = e.issue_id join issue_trackers t on t.project = i.project
        where t.key || '-' || i.number = ? order by e.at, e.rowid`,
    )
      .bind(key)
      .all<{ line: string }>()
  ).results.map(({ line }) => line);

describe("what was made is handed over", () => {
  it("with a report, which puts the issue in review and is kept as a comment", async () => {
    const key = await issue("Harbor", "Mend the crane", { state: "in_progress" });
    const { issue: now } = await change(key, { report: "It turns again.", check: [] });
    expect(now).toMatchObject({ state: "in_review", accepted_at: null, receiver: null });
    expect((await read(key)).comment_list).toMatchObject([{ body: "It turns again.", reports: true, asks: false }]);
    await json("POST", `/api/v1/issues/${key}/comments`, { body: "And back." });
    await change(key, { report: "It turns both ways." });
    expect((await read(key)).comment_list.map(({ reports }) => reports)).toEqual([true, false, true]);
  });

  it("only while there is somebody to read it", async () => {
    const [open, closed] = [await issue("Harbor", "Mend the hook"), await issue("Harbor", "x", { state: "done" })];
    for (const [key, update, state] of [
      [closed, {}, "Done"],
      [open, { state: "todo" }, "Todo"],
      [open, { state: "done" }, "Done"],
    ] as const) {
      const refused = await signedJson(agent, "PATCH", `/api/v1/issues/${key}`, { report: "Done.", ...update });
      expect(refused.status).toBe(400);
      expect(((await refused.json()) as any).error).toMatchObject({
        code: "not_in_review",
        message: expect.stringContaining(`${key} is ${state}`),
      });
    }
    expect((await read(open)).comment_list).toEqual([]);
  });
});

describe("it is received", () => {
  it("and the issue is done with that, where nothing is left to merge", async () => {
    const key = await handed("Mend the winch");
    const merged = await pull(key, { state: "merged", title: `Part of ${key}` });
    await change(key, { state: "in_review" });
    expect(await accept(key)).toMatchObject({ status: 303, to: `/issues/${key}` });
    const { state, accepted_at, accepted_by, closed_at } = await read(key);
    expect([state, accepted_by]).toEqual(["done", "Owner"]);
    expect(accepted_at).toBe(closed_at);
    expect((await history(key)).slice(-2)).toEqual(["Owner accepted", "Owner state done"]);
    // What GitHub tells once more of what was merged does not matter any more.
    await pull(key, { state: "merged", title: `Part of ${key}`, head: "b".repeat(40) }, merged);
    expect(await read(key)).toMatchObject({ state: "done", accepted_at });
  });

  it("and waits for its pull requests to be merged, which is what an agent looks for", async () => {
    const [key, other] = [await issue("Harbor", "Mend the pier"), await handed("Mend the sail")];
    // They only say that they are a part of it. Whoever received the issue has seen all that there is.
    const part = { title: `Part of ${key}` };
    const [first, second] = [await pull(key, part), await pull(key, { ...part, state: "draft" })];
    await change(key, { report: "Two of them." });
    await accept(key);
    expect(await read(key)).toMatchObject({ state: "in_review", accepted_at: expect.stringMatching(/^2/) });
    const found = async () => {
      const res = await signedFetch(agent, "GET", "/api/v1/issues?project=Harbor&accepted=1");
      return ((await res.json()) as IssueListResponse).issues.map((one: IssueSummary) => one.key);
    };
    expect(await found()).toEqual([key]);
    expect(await found()).not.toContain(other);

    await pull(key, { ...part, state: "merged" }, first);
    expect((await read(key)).state).toBe("in_review");
    await pull(key, { ...part, state: "merged" }, second);
    expect(await read(key)).toMatchObject({ state: "done", accepted_by: "Owner" });
    expect(await found()).toEqual([]);
  });

  it("once, however often they press", async () => {
    const key = await issue("Harbor", "Mend the net");
    await pull(key);
    const version = await versionOf(key, owner);
    await send(`/issues/${key}/accept`, { version });
    const { updated_at } = await read(key);
    expect((await send(`/issues/${key}/accept`, { version })).status).toBe(303);
    expect((await read(key)).updated_at).toBe(updated_at);
    expect((await history(key)).filter((line) => line === "Owner accepted")).toHaveLength(1);
  });

  it("as they have seen it, and not when something has changed by then", async () => {
    const key = await handed("Mend the lamp");
    const version = await versionOf(key, owner);
    await change(key, { report: "And the wick." });
    const refused = await send(`/issues/${key}/accept`, { version }, owner, HTML);
    expect(refused.status).toBe(409);
    expect(refused.text).toContain(`${key} changed while you were looking at it. Look at it again`);
    expect(await read(key)).toMatchObject({ state: "in_review", accepted_at: null });
  });

  it("only while it is in review", async () => {
    const key = await issue("Harbor", "Mend the bell", { state: "in_progress" });
    for (const answer of [
      await send(`/issues/${key}/accept`, { version: "1" }, owner, HTML),
      await giveBack(key, "Louder."),
    ]) {
      expect(answer.status).toBe(409);
      expect(answer.text).toContain(`${key} is “In progress”, so there is nothing to receive.`);
    }
    expect((await read(key)).comment_list).toEqual([]);
  });

  it("and what they had put on their list to look at is off it, but not what an agent asks", async () => {
    const [onList, asked] = [await issue("Harbor", "Look at the buoys"), await issue("Harbor", "Paint the buoys")];
    for (const key of [onList, asked]) await pull(key);
    await send(`/issues/${onList}`, { waiting: "1" });
    await json("POST", `/api/v1/issues/${asked}/comments`, { body: "Red?", ask: true });
    for (const key of [onList, asked]) await accept(key);
    expect((await read(onList)).decision_since).toBeNull();
    expect((await read(asked)).decision_since).not.toBeNull();
  });
});

describe("that it is received ends", () => {
  it("when something is pushed that they have not seen, but not when GitHub tells of it once more", async () => {
    const key = await issue("Harbor", "Mend the roof");
    const n = await pull(key);
    await accept(key);
    await pull(key, { title: `${key}: the roof` }, n);
    expect((await read(key)).accepted_at).not.toBeNull();
    await pull(key, { head: undefined }, n);
    expect((await read(key)).accepted_at, "of which no commit is told").not.toBeNull();

    await pull(key, { head: "b".repeat(40) }, n);
    expect(await read(key)).toMatchObject({ state: "in_review", accepted_at: null, accepted_by: null });
    expect((await history(key)).at(-1)).toBe("kim unaccepted");
    // Merged without being looked at again, it is as with any other: the pull request says that it ends the issue.
    await pull(key, { head: "b".repeat(40), state: "merged" }, n);
    expect(await read(key)).toMatchObject({ state: "done", accepted_at: null });
  });

  it("when the issue is worked on again", async () => {
    const key = await issue("Harbor", "Mend the gutter");
    await pull(key);
    await accept(key);
    await change(key, { state: "in_progress" });
    expect(await read(key)).toMatchObject({ accepted_at: null, accepted_by: null });
  });

  it("when they take it back, also when the issue was done with it", async () => {
    const [waits, isDone] = [await issue("Harbor", "Mend the oar"), await handed("Mend the mast")];
    await pull(waits);
    for (const key of [waits, isDone]) {
      await accept(key);
      expect(await takeBack(key)).toMatchObject({ status: 303, to: `/issues/${key}` });
      expect(await read(key)).toMatchObject({ state: "in_review", accepted_at: null, closed_at: null });
    }
    expect((await history(isDone)).slice(-2)).toEqual(["Owner unaccepted", "Owner state in_review"]);
    // There is nothing to take back a second time.
    expect((await takeBack(isDone)).status).toBe(303);
    expect((await history(isDone)).filter((line) => line === "Owner unaccepted")).toHaveLength(1);
  });
});

describe("it is given back", () => {
  it("with what is to be other, and is up next for whichever agent is free", async () => {
    const key = await handed("Paint the hull");
    expect(await giveBack(key, "Blue, not green.")).toMatchObject({ status: 303, to: `/issues/${key}` });
    const { state, reviewed_at, comment_list } = await read(key);
    expect(state).toBe("todo");
    expect(reviewed_at).toMatch(/^2/);
    expect(comment_list.at(-1)).toMatchObject({ body: "Blue, not green.", reports: false });
    expect((await history(key)).slice(-2)).toEqual(["Owner returned", "Owner state todo"]);
  });

  it("to the conversation that still works on it", async () => {
    const [working, silent] = [await handed("Paint the deck"), await handed("Paint the mast")];
    for (const [key, session] of [
      [working, "claude:deck"],
      [silent, "claude:mast"],
    ])
      await json("POST", `/api/v1/issues/${key}/work`, { session, state: "waiting", agent: "claude" });
    await env.DB.prepare(
      "update issue_work set heard_at = '2026-01-01T00:00:00.000Z' where session = 'claude:mast'",
    ).run();
    for (const key of [working, silent]) await giveBack(key, "Once more.");
    expect(await read(working)).toMatchObject({ state: "in_progress", reviewed_at: null });
    expect(await read(silent), "which nobody hears of any more").toMatchObject({ state: "todo" });
  });

  it("not without a word", async () => {
    const key = await handed("Paint the oars");
    const refused = await giveBack(key, "  \n");
    expect(refused.status).toBe(400);
    expect(refused.text).toContain("Write something first.");
    expect((await read(key)).state).toBe("in_review");
  });
});

describe("whoever receives it", () => {
  it("is the owner in person: no agent, nobody else, and no browser that only looks", async () => {
    const key = await handed("Mend the boat");
    const api = `/api/v1/issues/${key}`;
    const now = new Date().toISOString();
    await signedJson(agent, "PATCH", api, { accepted: true, accepted_at: now, receiver: robin.userId, priority: 1 });
    for (const path of ["accept", "return", "receiver"])
      expect((await signedJson(agent, "POST", `${api}/${path}`, { version: 1, body: "x" })).status).toBe(404);
    const version = await versionOf(key, owner);
    for (const who of [guest, robin])
      for (const answer of [
        await send(`/issues/${key}/accept`, { version }, who, HTML),
        await takeBack(key, who),
        await giveBack(key, "No.", who),
      ]) {
        expect(answer.status).toBe(403);
        expect(answer.text).toContain(`Somebody else receives ${key}.`);
      }
    const looking = await sessionCookie({ userId: owner.userId });
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
    expect((await send(`/issues/${key}/accept`, { version }, looking)).to).toMatch(/^\/auth\/login/);
    expect(await read(key)).toMatchObject({ state: "in_review", accepted_at: null, receiver: null, comments: 1 });
  });

  it("is whom the owner names, who is not asked for more than to look at it", async () => {
    const key = await handed("Mend the rudder");
    expect((await name(key, robin)).status).toBe(303);
    expect((await read(key)).receiver).toBe("Robin");
    expect((await history(key)).at(-1)).toBe("Owner receiver Robin");
    // The owner does not any more, unless they say so.
    expect((await send(`/issues/${key}/accept`, { version: "1" }, owner, HTML)).status).toBe(403);
    // Nobody but the owner has agents begin, so what Robin gives back waits until the owner has read it.
    await giveBack(key, "It sticks.", robin);
    expect(await read(key)).toMatchObject({ state: "todo", reviewed_at: null });
    await change(key, { report: "Not any more." });
    await accept(key, robin);
    expect(await read(key)).toMatchObject({ state: "done", accepted_by: "Robin", receiver: "Robin" });
  });

  it("is somebody who sees the project", async () => {
    const key = await handed("Count the coins", "Forty.", "Vault");
    const refused = await send(`/issues/${key}/receiver`, { receiver: guest.userId }, owner, HTML);
    expect(refused.status).toBe(400);
    expect(refused.text).toContain("They cannot see this project (any more)");
    expect((await send(`/issues/${key}/receiver`, { receiver: "nobody" })).status).toBe(400);
    await name(key, robin);
    // Robin is taken off the project: then the issue is not there for them.
    await env.DB.prepare("delete from space_members where user_id = ?").bind(robin.userId).run();
    expect((await send(`/issues/${key}/accept`, { version: "1" }, robin)).status).toBe(404);
    await name(key, null);
    expect((await read(key)).receiver).toBeNull();
    expect((await accept(key)).status).toBe(303);
  });

  it("is the owner again once somebody is gone from the site", async () => {
    const sam = await sessionCookie("viewer");
    const key = await handed("Mend the anchor");
    await name(key, sam);
    await env.DB.prepare("delete from users where id = ?").bind(sam.userId).run();
    expect((await read(key)).receiver).toBeNull();
    expect((await accept(key)).status).toBe(303);
    // Named by the owner, the owner is nobody else.
    const other = await handed("Mend the chain");
    await name(other, owner);
    expect(await read(other)).toMatchObject({ receiver: null });
    expect(await history(other)).not.toContain("Owner receiver");
  });
});
