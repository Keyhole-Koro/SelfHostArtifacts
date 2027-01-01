/** What an issue asks reaches whoever receives it; what only the owner can decide, the owner. */
import type { IssueDetail } from "@codesk/shared";
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { sessionCookie, signedFetch, signedJson } from "./support/helpers.ts";
import { agent, begin, dock, guest, hiddenIn, issue, json, owner, see, send, wordsOf } from "./support/project.ts";
import { env } from "./support/runtime.ts";

type Who = typeof owner;
let robin: Who;
const HTML = { accept: "text/html" };

beforeAll(async () => {
  await begin();
  robin = await sessionCookie("viewer");
  await env.DB.prepare("update users set name = 'Robin' where id = ?").bind(robin.userId).run();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
});

const read = async (key: string): Promise<IssueDetail> =>
  (await signedFetch(agent, "GET", `/api/v1/issues/${key}`)).json() as Promise<IssueDetail>;
const receivedBy = (key: string, who: Who | null) =>
  send(`/issues/${key}/receiver`, { receiver: who?.userId ?? "" }, owner, HTML);
/** An issue that somebody else receives. */
const forRobin = async (title: string, more: object = {}): Promise<string> => {
  const key = await issue("Harbor", title, { state: "in_progress", ...more });
  await receivedBy(key, robin);
  return key;
};
const ask = async (key: string, body: string, more: object = {}): Promise<string> =>
  (await json("POST", `/api/v1/issues/${key}/comments`, { body, ask: true, ...more })).id;
const answer = async (key: string, id: string, body: string, who: Who) => {
  const as_of = (await read(key)).questions.find((question) => question.id === id)?.as_of ?? "";
  return send(`/issues/${key}/comments`, { decides: "1", reply_to: id, as_of, body, back: "/" }, who, HTML);
};
/** What waits at home for an answer, or to be received; undefined: nothing does. */
const atHome = async (who: Who, sheet: "waiting" | "to-review" = "waiting"): Promise<string | undefined> => {
  const [, part] = (await see("/", who)).html.split(`class="paper ${sheet}`);
  return part && wordsOf(part.split(/<section|<nav|<\/main>/)[0]!);
};
const NOTHING = "Nothing waits for your answer.";

describe("a question about an issue that somebody else receives", () => {
  it("waits for them and not for the owner, until they answer", async () => {
    const key = await forRobin("Paint the boat");
    const id = await ask(key, "Which colour?", { choices: ["Red", "Blue"], recommended: "Blue" });
    expect((await read(key)).questions).toMatchObject([{ id, to: "Robin", body: "Which colour?" }]);

    expect(await atHome(robin)).toMatch(
      /^Waiting for you 1 Paint the boat Harbor HAR-1 Which colour\? 1 Red 2 Blue Recommended .* Leave it to the owner$/,
    );
    expect(dock((await see("/", robin)).html)[0]).toBe("Home 1");
    expect(await atHome(owner)).toBe(NOTHING);
    expect(await atHome(guest), "who neither owns nor receives it").toBeUndefined();
    expect((await see("/p/Harbor/issues?issues.waiting=true")).html).toContain(NOTHING);

    const [{ html: theirs }, { html: owners }, { html: others }] = [
      await see(`/issues/${key}`, robin),
      await see(`/issues/${key}`),
      await see(`/issues/${key}`, guest),
    ];
    expect(theirs).toContain('id="ask"');
    expect(owners, "who may answer all the same").toMatch(/id="ask"[\s\S]*Robin is asked[\s\S]*value="Red"/);
    expect(others).not.toContain('id="ask"');

    const answered = await answer(key, id, "Red", robin);
    expect(answered).toMatchObject({ status: 303, to: "/" });
    expect(await atHome(robin)).toBeUndefined();
    const now = await read(key);
    expect(now).toMatchObject({ decision_since: null, questions: [] });
    expect(now.comment_list.at(-1)).toMatchObject({
      author: "Robin",
      by_owner: false,
      by_receiver: true,
      answers: true,
    });
  });

  it("can be answered by the owner, but by nobody else", async () => {
    const key = await forRobin("Sell the boat");
    const id = await ask(key, "To whom?");
    const refused = await answer(key, id, "To me", guest);
    expect([refused.status, refused.text]).toEqual([403, expect.stringContaining("Somebody else decides")]);
    expect((await answer(key, id, "To Kim", owner)).status).toBe(303);
    expect((await read(key)).comment_list.at(-1)).toMatchObject({ by_owner: true, answers: true });
  });

  it("goes to the owner when only they can decide it", async () => {
    const key = await forRobin("Rent a crane");
    const [cost, size] = [await ask(key, "It costs 400 a day. Yes?", { for_owner: true }), await ask(key, "How tall?")];
    expect((await read(key)).questions).toMatchObject([
      { id: cost, to: null },
      { id: size, to: "Robin" },
    ]);
    expect(await atHome(owner)).toMatch(/^Waiting for you 1 Rent a crane .* It costs 400 a day\. Yes\?(?!.*How tall)/);
    expect(await atHome(robin)).toMatch(/^Waiting for you 1 Rent a crane .* How tall\?/);
    expect(await atHome(robin)).not.toContain("400");
    expect((await see(`/issues/${key}`, robin)).html).toMatch(
      /It costs 400 a day[\s\S]*The owner is asked[\s\S]*How tall/,
    );
    expect(await answer(key, cost, "Yes", robin)).toMatchObject({
      status: 403,
      text: expect.stringContaining("Only the owner can decide this one."),
    });
    await answer(key, cost, "Yes", owner);
    expect(await atHome(owner)).toBe(NOTHING);
    expect((await read(key)).questions).toMatchObject([{ id: size }]);
    await answer(key, size, "Ten metres", robin);
    expect((await read(key)).decision_since).toBeNull();
  });

  it("is left to the owner by whoever cannot tell", async () => {
    const key = await forRobin("Name the boat");
    const id = await ask(key, "Which name?");
    const { html } = await see("/", robin);
    const back = hiddenIn(html, `/issues/${key}/comments/${id}/leave`)["back"]!;
    expect((await send(`/issues/${key}/comments/${id}/leave`, { back }, guest, HTML)).status).toBe(403);
    const { to } = await send(`/issues/${key}/comments/${id}/leave`, { back }, robin, HTML);
    expect((await see(to, robin)).html).toContain(`${key} is left to the owner`);
    expect(await atHome(robin)).toBeUndefined();
    expect(await atHome(owner)).toMatch(/^Waiting for you 1 Name the boat/);
    expect((await see(`/issues/${key}`)).html).toContain("left the question to the owner");
    await answer(key, id, "Gull", owner);
  });

  it("goes to the owner again when they receive the issue themselves", async () => {
    const key = await forRobin("Clean the deck");
    const id = await ask(key, "With what?");
    await receivedBy(key, null);
    expect((await read(key)).questions).toMatchObject([{ to: null }]);
    expect([await atHome(robin), await atHome(owner)]).toEqual([undefined, expect.stringContaining("Clean the deck")]);
    await answer(key, id, "Soap", owner);
  });

  it("is made one for the owner by the agent that asked it, and never by saying only that", async () => {
    const key = await forRobin("Insure the boat");
    const id = await ask(key, "For how much?");
    await json("PATCH", `/api/v1/issues/${key}/comments/${id}`, { for_owner: true });
    expect((await read(key)).questions).toMatchObject([{ to: null, body: "For how much?" }]);
    await json("PATCH", `/api/v1/issues/${key}/comments/${id}`, { body: "For how much a year?" });
    expect((await read(key)).questions, "which stays").toMatchObject([{ to: null, body: "For how much a year?" }]);
    const comment = { body: "Done.", for_owner: true };
    expect((await signedJson(agent, "POST", `/api/v1/issues/${key}/comments`, comment)).status).toBe(400);
    await answer(key, id, "1000", owner);
  });

  it("is nothing to whoever does not see the project any more", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Vault", key: "VAU" });
    await env.DB.batch([
      env.DB.prepare("insert or replace into spaces (name, access, created_at) values ('Vault', 'members', '2027')"),
      env.DB.prepare("insert into space_members (space, user_id, role) values ('Vault', ?, 'viewer')").bind(
        robin.userId,
      ),
    ]);
    const key = await issue("Vault", "Change the lock", { state: "in_progress" });
    await receivedBy(key, robin);
    await ask(key, "Today?");
    expect(await atHome(robin)).toContain("Change the lock");
    await env.DB.prepare("delete from space_members where space = 'Vault'").run();
    expect(await atHome(robin)).toBeUndefined();
    expect(dock((await see("/", robin)).html)[0]).toBe("Home");
  });
});

describe("what is to be received", () => {
  it("is counted at home and at each project, for whoever receives it", async () => {
    const [first, second] = [await forRobin("Mend the sail"), await forRobin("Mend the mast")];
    const own = await issue("Harbor", "Mend the oar");
    for (const key of [first, second, own]) await json("PATCH", `/api/v1/issues/${key}`, { report: "It is done." });
    expect(await atHome(robin, "to-review")).toBe("For you to receive 2 Ha Harbor 2 issues");
    expect(await atHome(owner, "to-review")).toBe("For you to receive 1 Ha Harbor 1 issue");
    expect(await atHome(guest, "to-review")).toBeUndefined();
    expect((await see("/", robin)).html).toContain('href="/p/Harbor/review"');
    expect(dock((await see("/", robin)).html)[0]).toBe("Home 2");
    // One that asks something as well is one thing that waits.
    await ask(first, "Tarred?");
    expect(dock((await see("/", robin)).html)[0]).toBe("Home 2");
    expect((await see("/", robin)).html).toMatch(/class="card"[^>]*>[\s\S]*?class="count"[^>]*>2</);
  });
});
