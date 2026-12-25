/** An issue as it opens beside a list: what it says, and what can be done with it there. */
import { beforeAll, describe, expect, it } from "@artifact/testing";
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

beforeAll(async () => {
  await begin();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  await env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id).run();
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

  it("in review leads to its pull request, and is done at a press", async () => {
    const key = await issue("Harbor", "Mend the wall", { state: "in_review" });
    const pull = (n: number, state: string) => {
      const about = { title: key, branch: `wall-${n}`, body: "", into_default: true, by: "sam" };
      return { url: `https://github.com/x/wall/pull/${n}`, state, ...about };
    };
    await json("POST", "/api/v1/issues/pulls", { pulls: [pull(7, "open"), pull(8, "closed")] });
    await json("PATCH", `/api/v1/issues/${key}`, { state: "in_review" });
    const pane = await beside(key);
    expect(linkTo(pane, "View PR"), "the one that is open").toBe("https://github.com/x/wall/pull/7");
    const theirs = await beside(key, guest);
    expect(linkTo(theirs, "View PR")).toBeDefined();
    expect(theirs, "is not theirs to change").not.toContain("Mark as done");

    const { to } = await send(`/issues/${key}`, hiddenIn(partOf(pane, 'class="review"'), `/issues/${key}`));
    expect(to).toBe(`/p/Harbor?open=${key}&${did(`moved.${key}.in_review.done`)}`);
    expect(wordsOf(await line(to))).toContain(`${key} is now in “Done” Undo`);
    expect(await beside(key)).not.toContain('class="review"');
  });

  it("has one filled button at most, which a question comes to before the pull request", async () => {
    const key = await issue("Harbor", "Mend the quay", { state: "in_review" });
    const url = "https://github.com/x/quay/pull/9";
    const pull = { url, title: key, state: "open", branch: "quay", body: "", into_default: true, by: "sam" };
    await json("POST", "/api/v1/issues/pulls", { pulls: [pull] });
    const filled = async () =>
      [...(await beside(key)).matchAll(/class="btn go"[^>]*>([^<]*)/g)].map(([, says]) => says);
    expect(await filled()).toEqual(["View PR"]);
    await json("POST", `/api/v1/issues/${key}/comments`, { body: "With stone?", ask: true });
    expect(await filled()).toEqual(["Answer"]);
  });

  it("has what was said last, the newest first, and of a long comment the beginning", async () => {
    const key = await issue("Harbor", "Count the ropes", { state: "todo" });
    for (const body of ["One", "Two", "Three", `Four\n\n${"All of them are wet.\n\n".repeat(50)}`])
      await say(key, body);
    const talk = (await beside(key)).split("Comments")[1]!;
    expect([...talk.matchAll(/<div class="md"><p>(\w+)/g)].map(([, first]) => first)).toEqual(["Four", "Three", "Two"]);
    expect(wordsOf(`>${talk}`)).toMatch(/^4 Your agent \(laptop\) \d+:\d\d Four .* Read on .* Three/);
    expect(talk.match(/Read on/g), "of the long one only").toHaveLength(1);
  });
});
