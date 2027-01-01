import { beforeAll, describe, expect, it } from "@codesk/testing";
import {
  begin,
  change,
  did,
  guest,
  hiddenIn,
  issue,
  json,
  owner,
  page,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

const home = async (who = owner) => (await see("/", who)).html;
/** What is written on a sheet of home, or on the cards. */
const on = (html: string, sheet: "waiting" | "cards" | "latest" | "first") => {
  const [, part] = html.split(sheet === "cards" ? 'class="cards"' : `class="paper ${sheet}`);
  return part === undefined ? null : wordsOf(part.split(/<section|<nav|<\/main>/)[0]!.replace(/<\/?pre>/g, " "));
};
const happenedAt = (table: "artifacts" | "issues", title: string, at: string) =>
  env.DB.prepare(`update ${table} set updated_at = ? where title = ?`).bind(at, title).run();

beforeAll(begin);

describe("home", () => {
  it("says in an empty site how the first thing comes there", async () => {
    expect(on(await home(), "first")).toMatch(/Nothing here yet .* codesk setup --host/);
    const others = await home(guest);
    expect(on(others, "first")).toContain("What is shared with you");
    expect(others).not.toContain("codesk setup");
  });

  it("has a card for each project, the one where something happened last first", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
    await issue("Harbor", "Repair the crane", { state: "done" });
    await issue("Harbor", "Paint the pier", { state: "in_progress" });
    await page("Harbor", "Map");
    for (const title of ["Stars", "Seasons"]) await page("Almanac", title);
    await page(null, "A loose leaf");
    await happenedAt("artifacts", "Map", "2026-12-01T10:00:00.000Z");
    await happenedAt("issues", "Repair the crane", "2026-12-02T10:00:00.000Z");
    await happenedAt("issues", "Paint the pier", "2026-12-04T10:00:00.000Z");
    await happenedAt("artifacts", "Stars", "2026-12-03T10:00:00.000Z");
    await happenedAt("artifacts", "Seasons", "2026-11-03T10:00:00.000Z");

    const cards = on(await home(), "cards");
    expect(cards).toMatch(/^Ha Harbor .* Paint the pier .* Al Almanac .* Stars 2 pages Without a project 1 page$/);
    // Where a front for work has a number in its header, the card has it too.
    expect(cards).toMatch(/Paint the pier 1 In flight Al/);
    await env.DB.prepare(
      "insert into visits (user_id, artifact_id, at) select ?, id, '2026-12-05' from artifacts where title = 'Stars'",
    )
      .bind(owner.userId)
      .run();
    expect(on(await home(), "cards")).toMatch(/Stars 1 of 2 pages/);
    await json("POST", "/api/v1/issues/trackers", { project: "Cove", key: "COV" });
    expect(on(await home(), "cards"), "a project in which there is nothing").toMatch(/ Co Cove Nothing here yet /);
    expect(on(await home(guest), "cards"), "how far somebody else has read").toMatch(/Stars 2 pages/);
  });

  it("shows on a card what the front of the project shows first", async () => {
    const facts = { id: "facts", show: "facts", items: [{ label: "All done", of: "issues", take: "done" }] };
    await change("Harbor", 0, [{ put: facts, in: "header", after: null }] as never, { asked: "How far are we?" });
    const html = await home();
    expect(on(html, "cards")).toContain("All done 1 of 2");
    expect(html).toMatch(/<span class="bar"[^>]*><i style="[^"]*50%/);

    const toSummer = { of: "issues", take: "done", where: { milestone: "Summer" } };
    await json("POST", "/api/v1/issues/milestones", { project: "Harbor", name: "Summer" });
    await change("Harbor", 1, [{ put: { id: "facts", items: [toSummer] } }] as never, { asked: "Only until summer" });
    expect(on(await home(), "cards")).toContain("Paint the pier Summer 0 of 0 Al");
    await env.DB.prepare("delete from issue_milestones where name = 'Summer'").run();
    expect(on(await home(), "cards"), "no number of a milestone that is gone").toContain("Paint the pier Al");
  });

  it("puts what waits for the owner first, wherever it is, and lets them answer there", async () => {
    const none = '<p class="empty">Nothing waits for your answer.</p>';
    expect(await home()).toContain(`<section class="paper waiting">${none}</section>`);
    expect((await see("/p/Harbor")).html, "as the front of a project says it").toContain(none);
    for (const [i, title] of ["Which rope?", "Which day?", "Which sail?", "Which port?", "Which crew?"].entries())
      await issue(i ? "Harbor" : "Almanac", title, {
        ...(!i && { key: "ALM" }),
        decision: "One of these?",
        choices: ["This", "That"],
      });
    const html = await home();
    expect(on(html, "waiting")).toMatch(/^Waiting for you 5 Which rope\? Almanac ALM-1 One of these\? 1 This 2 That/);
    expect(on(html, "waiting")).toMatch(/Which port\? .* 1 more$/);
    expect(on(html, "waiting")).not.toContain("Which crew?");
    expect(html).toContain('href="/issues?issues.waiting=true"');
    const form = hiddenIn(html, "/issues/ALM-1/comments");
    const answer = await send("/issues/ALM-1/comments", { ...form, choice: "This" });
    expect(answer.to).toMatch(new RegExp(`^/\\?${did("answered.ALM-1")}\\.\\w+$`));
    const after = (await see(answer.to)).html;
    expect(on(after, "waiting")).toMatch(/^Waiting for you 4 Which day\?/);
    const line = after.split('class="toast"')[1]!;
    expect(wordsOf(line)).toContain("ALM-1 is answered: “This” Undo");
    const [action] = /\/issues\/ALM-1\/comments\/[^"]+/.exec(line)!;
    const undone = await send(action, hiddenIn(line, action));
    expect(undone.to).toBe(`/?${did("undone")}`);
    expect(on((await see(undone.to)).html, "waiting")).toMatch(/^Waiting for you 5 Which rope\?/);
  });

  it("asks nobody but the owner, and nobody in a session without a passkey", async () => {
    const waits = { of: "issues", take: "count", where: { waiting: true } };
    const facts = { id: "facts", items: [waits, { label: "Issues", of: "issues", take: "count" }] };
    await change("Harbor", 2, [{ put: facts }] as never, { asked: "What waits, first of all" });
    expect(on(await home(), "cards")).toMatch(/Harbor .* 4 Waiting for you/);
    const theirs = await home(guest);
    expect(on(theirs, "cards")).toMatch(/Harbor .* 5 Issues/);
    expect(on(theirs, "waiting")).toBeNull();
    for (const secret of ["Which day?", "One of these?", "<form", "Waiting"]) expect(theirs).not.toContain(secret);
  });

  it("does not let on that there is a project, an issue or a page that somebody may not see", async () => {
    await page("Vault", "Keys");
    await issue("Vault", "Change the lock", { key: "VAU", decision: "Today?" });
    await env.DB.prepare("update spaces set access = 'members' where name = 'Vault'").run();
    expect(on(await home(), "cards")).toContain("Vault");
    const theirs = await home(guest);
    for (const secret of ["Vault", "Keys", "Change the lock", "VAU"]) expect(theirs).not.toContain(secret);
  });

  it("has the pages that changed last, with their project", async () => {
    const latest = on(await home(guest), "latest");
    expect(latest).toMatch(
      /^Latest pages A loose leaf Without a project .* Stars Almanac .* Map Harbor .* Seasons Almanac/,
    );
    expect(latest).toMatch(/All pages Activity$/);
  });

  it("begins with the last edition of the news, by its headlines, and only the owner's home does", async () => {
    const edition = (name: string, more: object = {}) => page(null, name, { labels: ["news"], closed: true, ...more });
    const top = (html: string) => wordsOf(/class="paper news">(.*?)<\/section>/s.exec(html)?.[1] ?? "none");
    await edition("Morning paper", { description: "Low tide" });
    const latest = on(await home(), "latest");
    const id = await edition("Evening paper", { description: "The crane turns again · A boat is missing · Rain" });
    const html = await home();
    expect(top(html)).toBe("Evening paper The crane turns again A boat is missing · Rain Past editions");
    expect(html).toContain(`class="paper news"><a href="/a/${id}">`);
    expect(on(html, "latest"), "not once more among the pages").toBe(latest);
    const past = (await see("/pages?pages.label=news")).html;
    for (const title of ["Morning paper", "Evening paper"]) expect(past).toContain(title);

    const theirs = await home(guest);
    for (const secret of ["paper news", "Evening", "crane turns", "Past editions"])
      expect(theirs).not.toContain(secret);
    expect(on(theirs, "cards"), "nor in a number").toMatch(/Without a project 1 page$/);

    // A page of somebody who had a use of their own for that label.
    await edition("News of the choir", { closed: false, description: "We sing" });
    expect(top(await home())).toContain("Evening paper");
    expect(on(await home(), "latest")).toMatch(/^Latest pages News of the choir/);
    // What is a day old is no news.
    const yesterday = new Date(Date.now() - 25 * 3_600_000).toISOString();
    for (const title of ["Morning paper", "Evening paper"]) await happenedAt("artifacts", title, yesterday);
    expect(top(await home())).toBe("none");
    await edition("A paper without headlines");
    expect(top(await home())).toBe("A paper without headlines Past editions");
  });

  it("is in the reader's language, with the day it is for them", async () => {
    const { html } = await see("/", owner, { "accept-language": "ja" });
    expect(on(html, "waiting")).toMatch(/^判断待ち/);
    expect(on(html, "latest")).toMatch(/^最近のページ .* すべてのページ 更新履歴$/);
    expect(html).toMatch(/<h1 id="here" data-today><span>\d+月\d+日<\/span><small>.曜日<\/small><\/h1>/);
  });

  it("follows what is new while it stays open", async () => {
    for (const who of [owner, guest]) {
      const { pulse } = JSON.parse((await see("/pulse", who)).html);
      expect(await home(who)).toContain(`data-pulse="${pulse}" data-pulse-at="/pulse"`);
    }
  });
});
