/** What only a person can tell of what was made: who names it, who says how it was, and what comes of that. */
import type { IssueDetail, IssueListResponse, IssueTry } from "@codesk/shared";
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { batch } from "../src/core/sql.ts";
import { purgeIssues } from "../src/issues/trash.ts";
import { sessionCookie, signedFetch, signedJson } from "./support/helpers.ts";
import { agent, begin, guest, issue, json, owner, see, send } from "./support/project.ts";
import { env } from "./support/runtime.ts";

type Who = typeof owner;
/** Invited to this site. */
let robin: Who;
const HTML = { accept: "text/html" };
const TURN = { title: "Turn the phone", expect: "The map fills the screen", device: "iPhone" };
const PRINT = { title: "Print the map", expect: "It is one sheet", url: "https://example.com/map" };

beforeAll(async () => {
  await begin();
  robin = await sessionCookie("viewer");
  await env.DB.batch([
    env.DB.prepare("update users set name = 'Robin' where id = ?").bind(robin.userId),
    env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id),
  ]);
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
});

const read = async (key: string): Promise<IssueDetail> =>
  (await signedFetch(agent, "GET", `/api/v1/issues/${key}`)).json() as Promise<IssueDetail>;
const change = (key: string, update: object) => json("PATCH", `/api/v1/issues/${key}`, update);
const refusedChange = async (key: string, update: object) => {
  const res = await signedJson(agent, "PATCH", `/api/v1/issues/${key}`, update);
  return { status: res.status, ...((await res.json()) as { error: { code: string; message: string } }).error };
};
/** An issue whose work an agent has handed over, with what there is to try of it. */
const handed = async (title: string, tries: object[] = [TURN, PRINT]): Promise<string> => {
  const key = await issue("Harbor", title);
  await change(key, { report: "It is done.", tries });
  return key;
};
const results = async (key: string) => (await read(key)).try_list!.map(({ title, result }) => [title, result]);

const idOf = async (key: string, title: string): Promise<string> =>
  (await env.DB.prepare(
    "select y.id from issue_tries y join issues i on i.id = y.issue_id where 'HAR-' || i.number = ? and y.title = ?",
  )
    .bind(key, title)
    .first<{ id: string }>())!.id;
const answer = async (key: string, { title }: { title: string }, form: Record<string, string>, who = owner) =>
  send(`/issues/${key}/tries/${await idOf(key, title)}`, form, who, HTML);
const right = (key: string, one: { title: string }, who = owner) => answer(key, one, { good: "1" }, who);
const wrong = (key: string, one: { title: string }, body: string, who = owner) => answer(key, one, { body }, who);
const takeBack = (key: string, one: { title: string }, who = owner) => answer(key, one, { take_back: "1" }, who);
const accept = async (key: string, who = owner) => {
  const { html } = await see(`/p/Harbor/review?issue=${key}`, who);
  await send(`/issues/${key}/accept`, { version: /name="version" value="(\d+)"/.exec(html)![1]! }, who);
};
/** They receive it, and it is done: nothing of it is left to merge. */
const receive = async (key: string) => {
  await accept(key);
  expect((await read(key)).state).toBe("done");
};
let pulls = 100;
/** What GitHub tells of a pull request. */
async function pull(key: string, more: object = {}, n = ++pulls): Promise<number> {
  const about = { title: `${key}: x`, branch: "work", state: "open", into_default: true, by: "kim" };
  await json("POST", "/api/v1/issues/pulls", {
    pulls: [{ url: `https://github.com/o/harbor/pull/${n}`, ...about, ...more }],
  });
  return n;
}

const history = async (key: string): Promise<string[]> =>
  (
    await env.DB.prepare(
      `select e.actor_name || ' ' || e.kind || coalesce(' ' || json_extract(e.detail, '$.to'),
          ' ' || json_extract(e.detail, '$.result'), '') as line
        from issue_events e join issues i on i.id = e.issue_id where 'HAR-' || i.number = ? order by e.at, e.rowid`,
    )
      .bind(key)
      .all<{ line: string }>()
  ).results.map(({ line }) => line);

describe("an agent names what there is to try", () => {
  it("with the report, and who else has looked at it", async () => {
    const key = await issue("Harbor", "Draw the map", { state: "in_progress" });
    await change(key, {
      report: "It is drawn.",
      checked: "Another agent found two holes. Both are mended.",
      tries: [TURN, PRINT],
    });
    const now = await read(key);
    expect(now).toMatchObject({ state: "in_review", tries: { total: 2, tried: 0, bad: 0 } });
    const left = { result: null, tried_at: null, tried_by: null, comment: null };
    expect(now.try_list).toEqual([
      { ...TURN, url: null, ...left },
      { ...PRINT, device: null, ...left },
    ] satisfies IssueTry[]);
    // As an agent reads it, it can name it again, and the same on another device beside it.
    const again = now.try_list!.map(({ title, expect, device, url }) => ({ title, expect, device, url }));
    await change(key, { tries: [...again, { ...TURN, device: "Android" }] });
    expect((await read(key)).tries).toEqual({ total: 3, tried: 0, bad: 0 });
    await change(key, { tries: again });
    expect(now.comment_list).toMatchObject([
      { body: "It is drawn.", reports: true, checked: "Another agent found two holes. Both are mended." },
    ]);
    expect((await history(key)).at(-1)).toBe("laptop tries");
    const other = await issue("Harbor", "Fold the map");
    expect(await read(other)).toMatchObject({ tries: null, try_list: [] });
    const res = await signedFetch(agent, "GET", "/api/v1/issues?project=Harbor");
    const { issues } = (await res.json()) as IssueListResponse;
    expect(issues.find((one) => one.key === key)).toMatchObject({ tries: { total: 2, tried: 0, bad: 0 } });
  });

  it("also of what is done already, but not of what is still made", async () => {
    const isDone = await issue("Harbor", "Hang the map", { state: "done" });
    await change(isDone, { tries: [TURN] });
    expect(await results(isDone)).toEqual([["Turn the phone", null]]);
    for (const state of ["todo", "in_progress", "canceled"]) {
      const key = await issue("Harbor", `Roll the map ${state}`, { state });
      expect(await refusedChange(key, { tries: [TURN] })).toMatchObject({ status: 400, code: "not_in_review" });
      expect(await results(key)).toEqual([]);
    }
  });

  it("so that somebody can tell how it was, and not too much of it", async () => {
    const key = await issue("Harbor", "Frame the map", { state: "in_review" });
    for (const [update, says] of [
      [{ tries: [{ title: "Turn it" }] }, "expect"],
      [{ tries: [{ title: "Turn it", expect: " " }] }, "say what it is like when all is well"],
      [{ tries: [TURN, { ...PRINT, title: TURN.title, device: TURN.device }] }, "is there twice"],
      [{ tries: [{ ...TURN, devise: "iPhone" }] }, "devise"],
      [{ tries: [{ ...TURN, url: "javascript:alert(1)" }] }, "url"],
      [{ tries: Array.from({ length: 11 }, (_, n) => ({ ...TURN, title: `Turn ${n}` })) }, "at most 10 things to try"],
      [{ checked: "Sam has." }, "checked goes with a report"],
    ] as const) {
      const { status, message } = await refusedChange(key, update);
      expect(status, message).toBe(400);
      expect(message).toContain(says);
    }
    expect(await results(key)).toEqual([]);
    await change(key, { tries: [TURN, { ...TURN, device: "PC", url: null }] });
    expect(await results(key), "the same on two devices is two things").toHaveLength(2);
  });

  it("all of it each time: what stays keeps what was said of it, and the rest is gone", async () => {
    const key = await handed("Trace the map", [TURN, PRINT]);
    await right(key, TURN);
    const fold = { title: "Fold it", expect: "It fits the pocket" };
    await change(key, { tries: [fold, TURN] });
    expect(await results(key)).toEqual([
      ["Fold it", null],
      ["Turn the phone", "good"],
    ]);
    // It is another thing to try, once it is another thing that they should see.
    await change(key, { tries: [fold, { ...TURN, expect: "The map stays as it is" }] });
    expect(await results(key)).toEqual([
      ["Fold it", null],
      ["Turn the phone", null],
    ]);
    const before = (await history(key)).length;
    await change(key, { tries: [{ ...TURN, expect: "The map stays as it is" }, fold] });
    expect((await results(key)).map(([title]) => title)).toEqual(["Turn the phone", "Fold it"]);
    expect(await history(key), "in another order is nothing to tell").toHaveLength(before);
    await change(key, { tries: [] });
    expect(await results(key)).toEqual([]);
  });
});

describe("whoever receives the issue says how it was", () => {
  it("that it is right, which holds nothing up and moves nothing", async () => {
    const key = await handed("Mend the crane");
    expect(await right(key, TURN)).toMatchObject({ status: 303, to: `/issues/${key}` });
    const now = await read(key);
    expect(now).toMatchObject({ state: "in_review", comments: 1, tries: { total: 2, tried: 1, bad: 0 } });
    expect(now.try_list![0]).toMatchObject({ result: "good", tried_by: "Owner", tried_at: now.updated_at });
    expect((await history(key)).at(-1)).toBe("Owner tried good");
    await right(key, TURN);
    expect((await read(key)).updated_at, "pressed twice").toBe(now.updated_at);
    const other = await wrong(key, TURN, "It does not.");
    expect(other.status).toBe(409);
    expect(other.text).toContain("You have said already how that was. Take it back first.");
  });

  it("once: what they write on another device is refused, and not lost without a word", async () => {
    const key = await handed("Mend the block");
    await wrong(key, TURN, "Black.");
    expect((await wrong(key, TURN, "Black.")).status, "pressed twice").toBe(303);
    expect((await wrong(key, TURN, "Only the left half.")).status).toBe(409);
    expect((await right(key, TURN)).status).toBe(409);
    expect(await read(key)).toMatchObject({ comments: 2, tries: { tried: 1, bad: 1 } });
  });

  it("or what is not, which is a comment that says what was tried, and it stays in review until they give it back", async () => {
    const key = await handed("Mend the hook");
    await wrong(key, TURN, "The upper half is black.");
    const now = await read(key);
    expect(now).toMatchObject({ state: "in_review", tries: { total: 2, tried: 1, bad: 1 } });
    const said = now.comment_list.at(-1)!;
    expect(said).toMatchObject({ body: "> iPhone: Turn the phone\n\nThe upper half is black.", by_agent: false });
    expect(now.try_list![0]).toMatchObject({ result: "bad", comment: said.id });
    // They have written what is to be different, and give it back with that.
    expect((await send(`/issues/${key}/return`, {}, owner, HTML)).status).toBe(303);
    expect(await read(key)).toMatchObject({ state: "todo", comments: 2, reviewed_at: expect.stringMatching(/^2/) });
  });

  it("not without a word, and where nothing was wrong there is a word to give it back with", async () => {
    const key = await handed("Mend the winch");
    for (const refused of [await wrong(key, TURN, " \n"), await send(`/issues/${key}/return`, {}, owner, HTML)]) {
      expect(refused.status).toBe(400);
      expect(refused.text).toContain("Write something first.");
    }
    expect(await read(key)).toMatchObject({ state: "in_review", comments: 1, tries: { tried: 0 } });
  });

  it("also once it is done, and what is not right goes back to who works on it at once", async () => {
    const [free, worked] = [await handed("Mend the pier"), await handed("Mend the sail")];
    await json("POST", `/api/v1/issues/${worked}/work`, { session: "claude:sail", state: "waiting", agent: "claude" });
    for (const key of [free, worked]) {
      await receive(key);
      await right(key, PRINT);
      expect((await read(key)).state).toBe("done");
      await wrong(key, TURN, "It is black.");
      expect((await history(key)).slice(-3, -1)).toEqual(["Owner tried bad", "Owner returned"]);
    }
    expect(await read(free)).toMatchObject({
      state: "todo",
      accepted_at: null,
      closed_at: null,
      reviewed_at: expect.stringMatching(/^2/),
    });
    expect(await read(worked)).toMatchObject({ state: "in_progress", reviewed_at: null });
  });

  it("only while it is there to be tried", async () => {
    const key = await handed("Mend the net");
    await change(key, { state: "in_progress" });
    const refused = await right(key, TURN);
    expect(refused.status).toBe(409);
    expect(refused.text).toContain(`${key} is “In progress” now, so there is nothing to try.`);
    const id = await idOf(key, TURN.title);
    await change(key, { state: "in_review", tries: [PRINT] });
    const gone = await send(`/issues/${key}/tries/${id}`, { good: "1" }, owner, HTML);
    expect(gone.status).toBe(404);
    expect(gone.text).toContain(`${key} has other things to try now.`);
    // Nor is it that of another issue.
    const other = await handed("Mend the other net");
    const theirs = await idOf(other, TURN.title);
    expect((await send(`/issues/${key}/tries/${theirs}`, { good: "1" }, owner, HTML)).status).toBe(404);
    expect(await results(other)).toContainEqual(["Turn the phone", null]);
  });

  it("they and nobody else: no agent, no other reader, and no browser that only looks", async () => {
    const key = await handed("Mend the boat");
    const path = `/issues/${key}/tries/${await idOf(key, TURN.title)}`;
    expect((await signedJson(agent, "POST", `/api/v1${path}`, { good: 1 })).status).toBe(404);
    expect(await refusedChange(key, { tries: [{ ...TURN, result: "good" }, PRINT] })).toMatchObject({ status: 400 });
    for (const who of [guest, robin])
      for (const [says, how] of [
        ["good", "1"],
        ["body", "No."],
        ["take_back", "1"],
      ] as const) {
        const refused = await send(path, { [says]: how }, who, HTML);
        expect(refused.status).toBe(403);
        expect(refused.text).toContain(`Somebody else receives ${key}.`);
      }
    const looking = await sessionCookie({ userId: owner.userId });
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
    expect((await send(path, { good: "1" }, looking)).to).toMatch(/^\/auth\/login/);
    expect(await results(key)).toEqual([
      ["Turn the phone", null],
      ["Print the map", null],
    ]);
    // Whom the owner names does so in the place of the owner.
    await send(`/issues/${key}/receiver`, { receiver: robin.userId });
    expect((await right(key, TURN)).status).toBe(403);
    await right(key, TURN, robin);
    expect((await read(key)).try_list![0]).toMatchObject({ result: "good", tried_by: "Robin" });
  });
});

describe("it is to be tried again", () => {
  it("when what was not right was made once more, but not what was right", async () => {
    const key = await handed("Paint the hull");
    await right(key, PRINT);
    await wrong(key, TURN, "Black.");
    await send(`/issues/${key}/return`);
    await change(key, { state: "in_progress" });
    expect((await read(key)).tries, "while it is worked on").toMatchObject({ tried: 2, bad: 1 });
    await change(key, { report: "Once more." });
    expect(await results(key)).toEqual([
      ["Turn the phone", null],
      ["Print the map", "good"],
    ]);
    // What they said of it stays where it was said.
    expect((await read(key)).comment_list.map(({ body }) => body)).toContain("> iPhone: Turn the phone\n\nBlack.");
  });

  it("when it is reported without being given back, and when its pull request puts it in review", async () => {
    const [reported, pulled] = [await handed("Paint the deck", [TURN]), await handed("Paint the mast", [TURN])];
    for (const key of [reported, pulled]) await wrong(key, TURN, "Black.");
    await change(reported, { report: "I saw it. It is mended." });
    expect(await results(reported)).toEqual([["Turn the phone", null]]);
    await change(pulled, { state: "in_progress" });
    await pull(pulled);
    expect((await read(pulled)).state).toBe("in_review");
    expect(await results(pulled)).toEqual([["Turn the phone", null]]);
  });

  it("but not because the agent names more: what they said of it waits for what is made of it", async () => {
    const key = await handed("Paint the oars", [TURN]);
    await wrong(key, TURN, "Black.");
    await change(key, { tries: [PRINT, TURN] });
    expect(await results(key)).toEqual([
      ["Print the map", null],
      ["Turn the phone", "bad"],
    ]);
    for (const tries of [[], [PRINT, { ...TURN, expect: "The map fills most of it" }]])
      expect(await refusedChange(key, { tries })).toMatchObject({ status: 409, code: "not_right" });
    await change(key, { report: "Once more.", tries: [TURN, PRINT] });
    expect(await results(key)).toEqual([
      ["Turn the phone", null],
      ["Print the map", null],
    ]);
  });
});

describe("a merge", () => {
  it("of what they have tried does not end an issue of which something is not right", async () => {
    const [returned, inReview] = [await handed("Tar the hull"), await handed("Tar the deck")];
    const [first, second] = [await pull(returned), await pull(inReview)];
    await accept(returned);
    for (const key of [returned, inReview]) await wrong(key, TURN, "Black.");
    await pull(returned, { state: "merged" }, first);
    await pull(inReview, { state: "merged" }, second);
    expect(await read(returned)).toMatchObject({ state: "todo", tries: { bad: 1 } });
    expect(await read(inReview)).toMatchObject({ state: "in_review", tries: { bad: 1 } });
    await change(returned, { report: "Once more." });
    await receive(returned);
    expect((await read(returned)).tries).toMatchObject({ bad: 0 });
  });

  it("ends it once something was made since, also where the agent reports nothing", async () => {
    const before = new Date(Date.now() - 60_000).toISOString();
    const [pushed, opened] = [await handed("Tar the bow"), await handed("Tar the stern")];
    const [first, second] = [await pull(pushed, { head: "aaaaaaa1" }), await pull(opened)];
    for (const key of [pushed, opened]) await wrong(key, TURN, "Black.");
    await send(`/issues/${pushed}/return`, {}, owner, HTML);
    await change(pushed, { state: "in_progress" });
    // News from before they tried it is nothing that was made since.
    await pull(pushed, { head: "aaaaaaa2", at: before }, first);
    await pull(opened, { state: "merged" }, second);
    for (const key of [pushed, opened]) expect((await read(key)).tries, key).toMatchObject({ bad: 1 });

    await pull(pushed, { head: "aaaaaaa3" }, first);
    const mended = await pull(opened);
    for (const key of [pushed, opened]) expect((await read(key)).tries, key).toMatchObject({ bad: 0 });
    await pull(pushed, { head: "aaaaaaa3", state: "merged" }, first);
    await pull(opened, { state: "merged" }, mended);
    // It is done, and they are asked once more how it is.
    for (const key of [pushed, opened]) {
      expect(await read(key), key).toMatchObject({ state: "done", tries: { bad: 0 } });
      expect((await results(key))[0]).toEqual(["Turn the phone", null]);
    }
  });

  it("ends one that they have received as it is, and so does what mends it later", async () => {
    const key = await handed("Tar the mast");
    const n = await pull(key);
    await wrong(key, TURN, "Black.");
    await accept(key);
    await pull(key, { state: "merged" }, n);
    expect(await read(key)).toMatchObject({ state: "done", tries: { bad: 1 } });
    const later = await pull(key);
    expect(await read(key)).toMatchObject({ state: "in_review", tries: { bad: 0 } });
    await pull(key, { state: "merged" }, later);
    expect((await read(key)).state).toBe("done");
  });
});

describe("they take back what they said", () => {
  it("and what they wrote with it is gone", async () => {
    const key = await handed("Mend the mast");
    await right(key, PRINT);
    await wrong(key, TURN, "Black.");
    for (const one of [TURN, PRINT]) expect((await takeBack(key, one)).status).toBe(303);
    expect(await read(key)).toMatchObject({ state: "in_review", comments: 1, tries: { tried: 0, bad: 0 } });
    expect((await history(key)).slice(-2)).toEqual(["Owner untried", "Owner untried"]);
    await takeBack(key, TURN);
    expect(
      (await history(key)).filter((line) => line === "Owner untried"),
      "pressed twice",
    ).toHaveLength(2);
  });

  it("and the issue is as it was: received, done since then, and on nobody's list", async () => {
    // What is received and waits for its merge, and what is done.
    const [waits, isDone] = [await handed("Mend the gaff"), await handed("Mend the boom")];
    await pull(waits, { title: `Part of ${waits}` });
    await accept(waits);
    await receive(isDone);
    // Nobody but the owner has agents begin, so what Robin gives back is on the owner's list.
    const theirs = await handed("Mend the yard");
    await send(`/issues/${theirs}/receiver`, { receiver: robin.userId });
    await accept(theirs, robin);
    for (const [key, who] of [
      [waits, owner],
      [isDone, owner],
      [theirs, robin],
    ] as const) {
      const { state, accepted_at, accepted_by, closed_at, decision_since } = await read(key);
      expect(accepted_at).toMatch(/^2/);
      await wrong(key, TURN, "Black.", who);
      expect(await read(key)).toMatchObject({ state: "todo", accepted_at: null, closed_at: null });
      await takeBack(key, TURN, who);
      expect(await read(key), key).toMatchObject({ state, accepted_at, accepted_by, closed_at, decision_since });
    }
    const res = await signedFetch(agent, "GET", "/api/v1/issues?project=Harbor&accepted=1");
    expect(((await res.json()) as IssueListResponse).issues.map(({ key }) => key)).toEqual([waits]);
  });

  it("and only that: what else was not right stays so, as nothing was made again", async () => {
    const key = await handed("Mend the sheet");
    await wrong(key, PRINT, "Two sheets.");
    await accept(key);
    await wrong(key, TURN, "Black.");
    await takeBack(key, TURN);
    expect(await results(key)).toEqual([
      ["Turn the phone", null],
      ["Print the map", "bad"],
    ]);
  });

  it("and the issue is where it was, unless somebody has gone on with it", async () => {
    const [key, goneOn] = [await handed("Mend the keel"), await handed("Mend the rope")];
    for (const one of [key, goneOn]) {
      await receive(one);
      await wrong(one, TURN, "Black.");
      expect((await read(one)).state).toBe("todo");
    }
    await takeBack(key, TURN);
    expect(await read(key)).toMatchObject({ state: "done", comments: 1, tries: { tried: 0 } });

    await change(goneOn, { state: "in_progress" });
    const refused = await takeBack(goneOn, TURN);
    expect(refused.status).toBe(409);
    expect(refused.text).toContain(`${goneOn} has moved on since, so this can’t be undone.`);
    expect(await read(goneOn)).toMatchObject({ state: "in_progress", comments: 2, tries: { bad: 1 } });
  });

  it("also by deleting the comment: what says nothing is nothing to give it back with", async () => {
    const key = await handed("Mend the flag");
    await wrong(key, TURN, "Black.");
    const { comment } = (await read(key)).try_list![0]!;
    await send(`/issues/${key}/comments/${comment}/delete`);
    expect(await read(key)).toMatchObject({ comments: 1, tries: { tried: 0, bad: 0 } });
    expect((await results(key))[0]).toEqual(["Turn the phone", null]);
    expect((await send(`/issues/${key}/return`, {}, owner, HTML)).status).toBe(400);

    // Where the issue went back with it, nothing would say any more what is to be mended.
    const [back, goneOn] = [await handed("Mend the pole"), await handed("Mend the cleat")];
    for (const one of [back, goneOn]) {
      await receive(one);
      await wrong(one, TURN, "Black.");
    }
    await change(goneOn, { priority: "high" });
    for (const one of [back, goneOn])
      await send(`/issues/${one}/comments/${(await read(one)).try_list![0]!.comment}/delete`);
    expect(await read(back)).toMatchObject({ state: "done", comments: 1 });
    expect(await read(goneOn), "somebody has gone on with it").toMatchObject({ state: "todo", comments: 1 });
    expect((await takeBack(goneOn, TURN)).status, "which is not done without a word").toBe(409);
  });

  it("and not what they have said on another device since", async () => {
    const key = await handed("Mend the lamp");
    await wrong(key, TURN, "First.");
    const { comment } = (await read(key)).try_list![0]!;
    await takeBack(key, TURN);
    await wrong(key, TURN, "Second, and better.");
    expect((await answer(key, TURN, { take_back: "1", comment: comment! })).status).toBe(409);
    expect(await read(key)).toMatchObject({ comments: 2, tries: { bad: 1 } });
  });
});

it("goes with the issue, and stays when whoever tried it is gone from the site", async () => {
  const sam = await sessionCookie("viewer");
  const key = await handed("Mend the bell");
  await send(`/issues/${key}/receiver`, { receiver: sam.userId });
  await right(key, TURN, sam);
  await env.DB.prepare("delete from users where id = ?").bind(sam.userId).run();
  expect((await read(key)).try_list![0]).toMatchObject({ result: "good", tried_by: null });

  const left = () =>
    env.DB.prepare("select count(*) as n from issue_tries where title = 'Ring it'").first<{ n: number }>();
  const gone = await handed("Mend the horn", [{ title: "Ring it", expect: "It is loud" }]);
  await send(`/issues/${gone}/delete`);
  expect((await left())!.n).toBe(1);
  await batch(env.DB, purgeIssues("2999-01-01T00:00:00.000Z"));
  expect((await left())!.n).toBe(0);
});
