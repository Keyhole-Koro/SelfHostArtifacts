/** What happened on the pages, and what somebody is told of, as they read it. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { publish, sessionCookie, signedJson } from "./support/helpers.ts";
import {
  agent,
  begin,
  chips,
  guest,
  hiddenIn,
  issue,
  json,
  linkTo,
  owner,
  page,
  partOf,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

const centre = async (path: string, who = owner, headers = {}) =>
  partOf((await see(path, who, headers)).html, 'data-region="centre"');
/** Each day with its rows, without the signs before them and the times at their ends. */
const days = (html: string): string[][] =>
  html
    .split('<h3 class="h">')
    .slice(1)
    .map((day) => {
      const [name = "", ...rows] = day.split(/<(?:span|a) class="t"/);
      return [wordsOf(`>${name.split("</h3>")[0]}`), ...rows.map((row) => wordsOf(row.split('<span class="m">')[0]!))];
    });
/** Publishes the page once more. */
const again = (id: string, title: string) => publish(agent, { "index.html": `${Math.random()}` }, { id, title });
const comment = (id: string, body: string, more: object = {}) =>
  signedJson(agent, "POST", `/api/v1/artifacts/${id}/comments`, { body, ...more });
/** Everything until now happened at that time. */
const longAgo = (at: string) => env.DB.prepare("update activity set at = ? where at > '2026'").bind(at).run();
const say = (id: string, body: string, who: typeof owner, form: Record<string, string> = {}) =>
  send(`/a/${id}/comments`, { body, ...form }, who);

let map: string;
beforeAll(async () => {
  await begin();
  // The agent is the owner's.
  await env.DB.prepare("update devices set user_id = ?").bind(owner.userId).run();
  await env.DB.prepare("update users set name = 'Alex' where id = ?").bind(owner.userId).run();
});

describe("the activity", () => {
  it("says that there is none, and how one hears of some", async () => {
    expect(wordsOf(await centre("/activity"))).toBe("Activity Nothing happened here lately.");
    expect(wordsOf(await centre("/notifications"))).toMatch(
      /^Nothing yet\. You hear of it here when somebody names you in a comment on a page, answers/,
    );
  });

  it("promises nothing about issues, of whose comments nobody is told", async () => {
    const key = await issue("Harbor", "Paint the pier", { key: "HAR" });
    const comments = `/issues/${key}/comments`;
    const first = (await send(comments, { body: "Which colour?" })).to.split("#c-")[1]!;
    // An agent answers in the thread of the owner, and names them.
    await json("POST", `/api/v1${comments}`, { body: "Red, @Alex.", reply_to: first });
    for (const [lang, words] of [
      ["en", "What is said about an issue is not told here."],
      ["ja", "課題のコメントは、ここには届きません。"],
    ] as const)
      expect(wordsOf(await centre("/notifications", owner, { "accept-language": lang }))).toContain(words);
  });

  it("has what happened under the names of the days, and says who did it as the reader knows them", async () => {
    map = await page("Harbor", "Map");
    await longAgo("2025-03-04T10:00:00.000Z");
    await again(map, "Map");
    await say(map, "Where is north?", guest);
    await comment(map, "At the **top**.\n\nAs always.");

    const [today, then] = days(await centre("/activity"));
    expect(today).toEqual([
      "Today",
      "Map Harbor Your agent (laptop) commented At the top. As always.",
      "Map Harbor Viewer commented Where is north?",
      "Map Harbor Your agent (laptop) changed it Changes",
    ]);
    expect(then![0]).toMatch(/March 4|4 March|Mar 4/);
    expect(then![1]).toBe("Map Harbor Your agent (laptop) created it");
    expect(days(await centre("/activity", guest))[0]!.slice(1, 3)).toEqual([
      "Map Harbor Alex’s agent (laptop) commented At the top. As always.",
      "Map Harbor You commented Where is north?",
    ]);
    const japanese = await centre("/activity", owner, { "accept-language": "ja" });
    expect(days(japanese)[0]).toEqual([
      "今日",
      "Map Harbor エージェント（laptop）がコメント At the top. As always.",
      "Map Harbor Viewerがコメント Where is north?",
      "Map Harbor エージェント（laptop）が更新 変更点",
    ]);
  });

  it("says once that an agent changed a page several times, with all of its changes", async () => {
    await longAgo("2025-03-05T10:00:00.000Z");
    const log = await page("Harbor", "Log");
    for (let i = 0; i < 3; i++) await again(log, "Log");
    await comment(log, "All there now.");
    await again(log, "Log");
    await again(map, "Map");
    await again(log, "Log");
    const html = await centre("/activity");
    expect(days(html)[0]!.slice(1)).toEqual([
      "Log Harbor Your agent (laptop) changed it Changes",
      "Map Harbor Your agent (laptop) changed it Changes",
      "Log Harbor Your agent (laptop) changed it Changes",
      "Log Harbor Your agent (laptop) commented All there now.",
      "Log Harbor Your agent (laptop) changed it 3 times Changes",
      "Log Harbor Your agent (laptop) created it",
    ]);
    expect(html).toContain(`href="/a/${log}/diff?from=1&amp;to=4"`);
  });

  it("is narrowed to a project by a chip, and is followed there", async () => {
    await page("Pier", "Plank");
    await page("Vault", "Keys");
    await env.DB.prepare("update spaces set access = 'members' where name = 'Vault'").run();
    expect(chips(await centre("/activity")).sort()).toEqual(["Harbor", "Pier", "Vault", "[All]"]);
    expect(chips(await centre("/activity", guest)).sort()).toEqual(["Harbor", "Pier", "[All]"]);
    const path = linkTo(await centre("/activity"), "Pier")!;
    expect(path).toBe("/activity?project=Pier");
    const pier = await centre(path, guest);
    expect(days(pier)[0]!.slice(1), "every row is of this project").toEqual(["Plank Alex’s agent (laptop) created it"]);
    expect(await centre("/activity", guest), "all of them are more than one follows").not.toContain("Notify me");

    const on = await send("/watch", hiddenIn(pier, "/watch"), guest);
    expect(on.to).toBe(`/activity?project=Pier&did=${guest.tag}.watched.Pier`);
    const followed = (await see(on.to, guest)).html;
    expect(wordsOf(partOf(followed, 'class="toast"'))).toContain("You will hear of every change in Pier");
    expect(followed).toMatch(/aria-pressed="true"[^>]*>[\s\S]*?Notifying you/);
    await page("Pier", "Rail");
    expect((await see("/notifications", guest)).html).toContain("Rail");
    const off = await send("/watch", hiddenIn(followed, "/watch"), guest);
    expect(wordsOf(partOf((await see(off.to, guest)).html, 'class="toast"'))).toContain("You will not hear of changes");

    // Nobody follows what they do not see, nor learns that it is there.
    for (const project of ["Vault", "Nowhere"]) {
      expect((await send("/watch", { project }, guest)).status).toBe(404);
      expect((await see(`/activity?project=${project}`, guest)).status).toBe(404);
    }
    expect((await send("/watch", { project: "pier", on: "1" }, guest)).to).toContain("project=Pier");
    expect((await see("/activity?project=pier", guest)).to).toBe("/activity?project=Pier");
  });

  it("goes further back a hundred at a time", async () => {
    await page("Long", "Diary");
    await env.DB.prepare(
      `insert into activity (id, at, artifact_id, project, kind, actor_name)
       with recursive n(k) as (select 1 union all select k + 1 from n where k < 150)
       select 'long' || k, strftime('%Y-%m-%dT09:00:00.000Z', '2024-01-01', '+' || k || ' days'), (select id from artifacts where title = 'Diary'),
         'Long', 'commented', 'Kim' from n`,
    ).run();
    const first = await centre("/activity?project=Long");
    expect(days(first)).toHaveLength(100);
    const older = linkTo(first, "Further back")!;
    expect(older).toMatch(/^\/activity\?project=Long&before=2024-/);
    const second = await centre(decodeURIComponent(older));
    expect(days(second)).toHaveLength(51);
    expect(linkTo(second, "Further back")).toBeUndefined();
    expect(linkTo(second, "Back to the latest")).toBe("/activity?project=Long");
    for (const odd of ["yesterday", "", "2024", "0"])
      expect((await see(`/activity?before=${odd}`)).status, odd).toBe(200);
  });

  it("offers nothing to do to who only looks", async () => {
    const looks = await sessionCookie({ userId: guest.userId });
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looks.csrf).run();
    const html = await centre("/activity?project=Pier", looks);
    expect(html).toContain("Plank");
    expect(html).not.toContain("<form");
  });
});

describe("the notifications", () => {
  it("say what is new and why one hears of it, and all of them can be marked as read", async () => {
    const plan = await page("Harbor", "Plan");
    await say(plan, "Shall we?", guest);
    const thread = await env.DB.prepare("select id from comments where body = 'Shall we?'").first("id");
    await comment(plan, "Yes, let us.", { reply_to: thread });
    await say(plan, "@Viewer when?", owner, { mentions: guest.userId });
    await again(plan, "Plan");

    const html = (await see("/notifications", guest)).html;
    const [today] = days(partOf(html, 'data-region="centre"'));
    expect(today!.slice(0, 4)).toEqual([
      "Today",
      "Plan (new) Harbor Alex’s agent (laptop) changed it",
      "Plan (new) Harbor Alex commented Names you @Viewer when?",
      "Plan (new) Harbor Alex’s agent (laptop) replied In your thread Yes, let us.",
    ]);
    const open = /href="(\/notifications\/\w+\/open)"/;
    for (let i = 0; i < 2; i++) await again(plan, "Plan");
    const more = (await see("/notifications", guest)).html;
    expect(days(partOf(more, 'data-region="centre"'))[0]![1], "said once, how often it happened").toBe(
      "Plan (new) Harbor Alex’s agent (laptop) changed it 3 times",
    );
    const unread = async () =>
      Number(/class="count quiet">(\d+)</.exec((await see("/activity", guest)).html)?.[1] ?? 0);
    const before = await unread();
    expect((await see(open.exec(more)![1]!, guest)).to).toBe(`/a/${plan}`);
    expect(before - (await unread()), "and read as one").toBe(3);

    const read = await send("/notifications/read", hiddenIn(html, "/notifications/read"), guest);
    expect(read.to).toMatch(/^\/notifications\?did=/);
    const after = (await see("/notifications", guest)).html;
    expect(after).toContain("Yes, let us.");
    for (const gone of ["(new)", "row news", "Mark all as read"]) expect(after).not.toContain(gone);
  });

  it("say how many were marked as read, and are unread again for whoever did not mean it", async () => {
    const JAPANESE = { "accept-language": "ja" };
    const toast = (html: string) => wordsOf(partOf(html, 'class="toast"'));
    const unread = async (who = guest) =>
      Number(/class="count quiet">(\d+)</.exec((await see("/activity", who)).html)?.[1] ?? 0);
    const plan = await page("Harbor", "Tides");
    await say(plan, "At six?", guest);
    for (const body of ["Or at seven.", "Or at eight."])
      await comment(plan, body, {
        reply_to: await env.DB.prepare("select id from comments where body = 'At six?'").first("id"),
      });
    // One that they do not see any more is marked too, and is not counted: the number is that of the bell.
    const gone = await page("Harbor", "Ebb");
    await say(gone, "Low?", guest);
    await comment(gone, "Very.", {
      reply_to: await env.DB.prepare("select id from comments where body = 'Low?'").first("id"),
    });
    await env.DB.prepare("update artifacts set deleted_at = '2026-01-01T00:00:00Z' where id = ?").bind(gone).run();
    expect(await unread()).toBe(2);

    const read = await send("/notifications/read", {}, guest);
    expect(read.to).toMatch(new RegExp(`^/notifications\\?did=${guest.tag}\\.read\\.2\\.\\d+$`));
    const said = (await see(read.to, guest)).html;
    expect(toast(said)).toBe("2 marked as read Undo");
    expect(toast((await see(read.to, guest, JAPANESE)).html)).toBe("2件を既読にしました 元に戻す");
    expect(toast((await see(read.to, owner)).html), "said to nobody else").toBe("");
    expect(await unread()).toBe(0);
    // Nothing is left to mark: nothing is said.
    expect((await send("/notifications/read", {}, guest)).to).toBe("/notifications");

    const undo = hiddenIn(said, "/notifications/unread");
    // Somebody else has none of that moment, and what is no moment brings nothing back.
    await send("/notifications/unread", undo, owner);
    for (const at of ["", "x", "1e3", "-1"])
      expect((await send("/notifications/unread", { at }, guest)).status).toBe(303);
    expect(await unread()).toBe(0);
    const back = await send("/notifications/unread", undo, guest);
    expect(back.to).toBe(`/notifications?did=${guest.tag}.unread`);
    const again = (await see(back.to, guest)).html;
    expect(toast(again)).toBe("Unread again");
    expect(toast((await see(back.to, guest, JAPANESE)).html)).toBe("未読に戻しました");
    expect(again).toContain("Mark all as read");
    expect(await unread()).toBe(2);
    // The one in the trash is as it was, too.
    const left = await env.DB.prepare("select count(*) as n from notifications where user_id = ? and read_at is null")
      .bind(guest.userId)
      .first("n");
    expect(left).toBe(3);
    await send("/notifications/read", {}, guest);
  });

  it("lead to what they are about", async () => {
    await comment(map, "And the scale?");
    const html = await centre("/notifications", guest);
    const row = /href="(\/notifications\/\w+\/open)"/.exec(html)![1]!;
    expect((await see(row, guest)).to).toMatch(new RegExp(`^/a/${map}\\?comments=1#c-\\w+$`));
    expect((await see(row, owner)).to, "one of somebody else").toBe("/notifications");
  });
});
