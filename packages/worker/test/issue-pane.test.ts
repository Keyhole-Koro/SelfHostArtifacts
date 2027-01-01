/** An issue as it opens beside a list: what it says, what can be done with it there, and what one tells its agent. */
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { sessionCookie } from "./support/helpers.ts";
import {
  agent,
  begin,
  did,
  guest,
  hiddenIn,
  issue,
  json,
  linkTo,
  owner,
  partOf,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

const JA = { "accept-language": "ja" };
/** The owner in a browser that a link from their computer has signed in: it only looks. */
let looking: typeof owner;

beforeAll(async () => {
  await begin();
  looking = await sessionCookie({ userId: owner.userId });
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  await env.DB.batch([
    env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf),
    env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id),
  ]);
});

const beside = async (key: string, who = owner, headers = {}): Promise<string> =>
  partOf((await see(`/p/Harbor?open=${key}`, who, headers)).html, 'data-region="right"');
const say = (key: string, body: string): Promise<unknown> => json("POST", `/api/v1/issues/${key}/comments`, { body });
const line = async (address: string): Promise<string> => partOf((await see(address)).html, 'class="toast"');

describe("an issue beside a list", () => {
  it("says that it is more urgent than others, as long as it is open, and who made it", async () => {
    const urgent = await issue("Harbor", "Close the gate", { state: "todo", priority: "urgent" });
    expect(wordsOf(await beside(urgent))).toMatch(
      new RegExp(`Canceled Urgent Close the gate ${urgent} \\d+:\\d\\d Your agent \\(laptop\\) opened it`),
    );
    expect(wordsOf(await beside(urgent, owner, JA))).toMatch(/ 緊急 Close the gate .* エージェント（laptop）が作成/);
    const high = await issue("Harbor", "Oil the gate", { state: "todo", priority: "high" });
    expect(wordsOf(await beside(high))).toContain("Canceled High priority Oil the gate");
    await json("PATCH", `/api/v1/issues/${high}`, { state: "done" });
    expect(wordsOf(await beside(high))).toContain("Canceled Oil the gate");
    const other = await issue("Harbor", "Paint the gate", { state: "todo", priority: "medium" });
    expect(wordsOf(await beside(other))).toContain("Canceled Paint the gate");
  });

  it("in review leads to what was made, and to its pull request", async () => {
    const key = await issue("Harbor", "Mend the wall", { state: "in_review" });
    const pull = (n: number, state: string) => {
      const about = { title: key, branch: `wall-${n}`, body: "", into_default: true, by: "sam" };
      return { url: `https://github.com/x/wall/pull/${n}`, state, ...about };
    };
    await json("POST", "/api/v1/issues/pulls", { pulls: [pull(6, "merged"), pull(7, "open"), pull(8, "closed")] });
    await json("PATCH", `/api/v1/issues/${key}`, { state: "in_review" });
    const pane = await beside(key);
    expect(linkTo(pane, "View PR"), "the one that is open").toBe("https://github.com/x/wall/pull/7");
    expect(linkTo(pane, "Look at what was made")).toBe(`/p/Harbor/review?issue=${key}`);
    const theirs = await beside(key, guest);
    expect(linkTo(theirs, "View PR")).toBeDefined();
    expect(wordsOf(theirs)).toContain("The owner receives it.");

    await json("PATCH", `/api/v1/issues/${key}`, { state: "done" });
    expect(await beside(key)).not.toContain('class="review"');
  });

  it("has one filled button at most, which a question comes to before what was made", async () => {
    const key = await issue("Harbor", "Mend the quay", { state: "in_review" });
    const url = "https://github.com/x/quay/pull/9";
    const pull = { url, title: key, state: "open", branch: "quay", body: "", into_default: true, by: "sam" };
    await json("POST", "/api/v1/issues/pulls", { pulls: [pull] });
    const filled = async (who = owner) =>
      [...(await beside(key, who)).matchAll(/class="btn go"[^>]*>(?:<svg.*?<\/svg>)?([^<]*)/gs)].map(
        ([, says]) => says,
      );
    expect(await filled()).toEqual(["Look at what was made"]);
    expect(await filled(guest), "who does not receive it").toEqual(["View PR"]);
    await json("POST", `/api/v1/issues/${key}/comments`, { body: "With stone?", ask: true });
    expect(await filled()).toEqual(["Answer"]);
  });

  it("has a question that waits above all else, and not once more among the comments", async () => {
    const key = await issue("Harbor", "Choose a rope", { decision: "Hemp or steel?" });
    const pane = await beside(key);
    expect(pane.split("Hemp or steel?")).toHaveLength(2);
    expect(pane).not.toContain("Comments");
  });

  it("has what was said last, the newest first, and of a long comment the beginning", async () => {
    const key = await issue("Harbor", "Count the ropes", { state: "todo" });
    for (const body of ["One", "Two", "Three", `Four\n\n${"All of them are wet.\n\n".repeat(50)}`])
      await say(key, body);
    const talk = (await beside(key)).split("Comments")[1]!;
    expect([...talk.matchAll(/<div class="md"><p>(\w+)/g)].map(([, first]) => first)).toEqual(["Four", "Three", "Two"]);
    expect(wordsOf(`>${talk}`)).toMatch(/^4 Your agent \(laptop\) \d+:\d\d Four .* Read on .* Three/);
    expect(talk.match(/Read on/g), "of the long one only").toHaveLength(1);
    const [, id] = /<article class="comment" id="c-([^"]+)"/.exec(talk)!;
    expect(talk, "its time leads to where all of them are").toContain(`<a href="/issues/${key}#c-${id}"><time`);
  });
});

describe("the field for the agent at the foot of an issue", () => {
  const FIELD = 'class="tell"';

  it("is there as long as the issue is open, for whoever may write", async () => {
    const key = await issue("Harbor", "Sort the nets", { state: "todo" });
    expect(await beside(key, owner, JA)).toContain('aria-label="エージェントに伝える"');
    expect(await beside(key, guest)).toContain(FIELD);
    expect(await beside(key, looking)).not.toContain(FIELD);
    await json("PATCH", `/api/v1/issues/${key}`, { state: "done" });
    expect(await beside(key), "nobody works on it any more").not.toContain(FIELD);
  });

  it("makes a comment of what one writes, and the line that says so takes it back", async () => {
    const key = await issue("Harbor", "Dry the sails", { state: "todo" });
    const path = `/issues/${key}/comments`;
    const tell = async (body: string) =>
      (await send(path, { ...hiddenIn(partOf(await beside(key), FIELD), path), body })).to;
    /** Presses what takes it back. */
    const undo = async (line: string) => {
      const [, action] = /action="([^"]+)"/.exec(line)!;
      return send(action!, hiddenIn(line, action!));
    };
    const told = await tell("Not in the rain.");
    expect(told).toMatch(new RegExp(`^/p/Harbor\\?open=${key}&${did(`told.${key}`)}\\.\\w+$`));
    expect(wordsOf(await beside(key))).toMatch(/Comments You \d+:\d\d Not in the rain\. Open the issue$/);
    const said = await line(told);
    expect(wordsOf(said)).toContain(`Sent to ${key} Undo`);
    expect((await undo(said)).to).toBe(`/p/Harbor?open=${key}&${did("undone")}`);
    expect(wordsOf(await beside(key))).not.toContain("Not in the rain.");

    const again = await line(await tell("Not in the wind."));
    await say(key, "I take them in, then.");
    expect(await undo(again)).toMatchObject({
      status: 409,
      text: `${key} has moved on since, so this can’t be undone. Write a comment instead.`,
    });
  });

  it("says in the reader's language that spaces alone tell nothing", async () => {
    const key = await issue("Harbor", "Fold the sails", { state: "todo" });
    const spaces = { body: "  \n " };
    const answer = await send(`/issues/${key}/comments`, spaces, owner, JA);
    expect(answer).toMatchObject({ status: 400, text: "何か書いてから送ってください。" });
    expect((await send(`/issues/${key}/comments`, spaces)).text).toBe("Write something first.");
  });
});
