/** The full lists of a project: all its issues, all its pages, and what is changed beside them. */
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { D1 } from "./support/d1.ts";
import { signedJson } from "./support/helpers.ts";
import {
  agent,
  begin,
  change,
  chips,
  did,
  guest,
  issue,
  json,
  linkTo,
  listed,
  owner,
  page,
  partOf,
  read,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

const centre = async (path: string, who = owner) => partOf((await see(path, who)).html, 'data-region="centre"');

beforeAll(async () => {
  await begin();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  await json("POST", "/api/v1/issues/milestones", { project: "Harbor", name: "Summer", due: "2027-06-01" });
  const summer = { milestone: "Summer" };
  await issue("Harbor", "Repair the crane", {
    ...summer,
    state: "in_progress",
    priority: "urgent",
    labels: ["Gear"],
    body: "- [x] Sand\n- [ ] Paint",
  });
  await issue("Harbor", "Order paint", { state: "backlog", priority: "low" });
  await issue("Harbor", "Paint the pier", { ...summer, state: "todo", blocked_by: ["HAR-2"] });
  await issue("Harbor", "Which rope?", { state: "todo", decision: "Hemp or steel?", choices: ["Hemp", "Steel"] });
  await issue("Harbor", "Count the boats", { ...summer, state: "done", labels: ["Gear"] });
  await page("Harbor", "Map");
});

describe("the full list of issues", () => {
  it("has the open ones by state, with what is worth knowing of each", async () => {
    const html = await centre("/p/Harbor/issues");
    expect(listed(html)).toEqual([
      "# In progress 1",
      "Repair the crane",
      "# Not begun 2",
      "Which rope?",
      "Paint the pier",
      "# Backlog 1",
      "Order paint",
    ]);
    const words = wordsOf(html);
    expect(words).toContain("Repair the crane HAR-1 Urgent Summer Gear 1 of 2");
    expect(words).toContain("Paint the pier HAR-3 Summer blocked by HAR-2");
    expect(words).toContain("Which rope? HAR-4 Waiting for you");
    expect(words, "an ordinary priority is worth no word").toMatch(/Order paint HAR-2 \d/);
    expect(chips(html)).toEqual([
      "[Open 4]",
      "Waiting for you 1",
      "In progress 1",
      "Not begun 2",
      "Backlog 1",
      "Done 1",
    ]);
  });

  it("is narrowed by a chip, whose numbers stay as they were", async () => {
    const all = await centre("/p/Harbor/issues");
    const done = await centre(linkTo(all, "Done")!);
    expect(listed(done), "one state needs no heading").toEqual(["Count the boats"]);
    expect(chips(done)).toEqual([
      "Open 4",
      "Waiting for you 1",
      "In progress 1",
      "Not begun 2",
      "Backlog 1",
      "[Done 1]",
    ]);
    expect(linkTo(done, "Open")).toBe("/p/Harbor/issues");
    expect(linkTo(all, "In progress"), "the heading leads nowhere, as all of them are there").not.toContain("open");
  });

  it("is narrowed by milestones and labels, each of which a chip takes off", async () => {
    const all = await centre("/p/Harbor/issues");
    const menu = partOf(all, 'class="pop"').split("</details>")[0]!;
    expect(wordsOf(menu)).toBe("Milestone All Summer 2 Label All Gear 1 Settings of issues");
    const summer = await centre(linkTo(menu, "Summer")!);
    expect(listed(summer)).toEqual(["# In progress 1", "Repair the crane", "# Not begun 1", "Paint the pier"]);
    expect(wordsOf(summer), "what all of them have is not said of each").toContain(
      "Repair the crane HAR-1 Urgent Gear",
    );
    expect(chips(summer).slice(0, 2)).toEqual(["[Summer]", "[Open 2]"]);
    const both = await centre("/p/Harbor/issues?issues.milestone=Summer&issues.label=Gear&issues.state=done");
    expect(listed(both)).toEqual(["Count the boats"]);
    expect(linkTo(partOf(both, 'class="chips"'), "Summer")).toBe(
      "/p/Harbor/issues?issues.label=Gear&issues.state=done",
    );
    expect(linkTo(both, "New issue")).toBe("/issues/new?project=Harbor&milestone=Summer&label=Gear&state=done");
  });

  it("says with a chip whatever else it is narrowed by, in the reader's language", async () => {
    const path = "/p/Harbor/issues?issues.waiting=false&issues.priority=low";
    expect(chips(await centre(path))).toEqual(["[Low priority]", "[Not waiting]", "[Open 1]", "Backlog 1"]);
    const { html } = await see(path, owner, { "accept-language": "ja" });
    expect(chips(html).slice(0, 2)).toEqual(["[優先度低]", "[判断待ちでない]"]);
    expect(linkTo(html, "判断待ちでない")).toBe("/p/Harbor/issues?issues.priority=low");
  });

  it("finds words and keys, within what is picked", async () => {
    expect(listed(await centre("/p/Harbor/issues?q=paint"))).toEqual([
      "# In progress 1",
      "Repair the crane",
      "# Not begun 1",
      "Paint the pier",
      "# Backlog 1",
      "Order paint",
    ]);
    const some = await centre("/p/Harbor/issues?q=paint+pier&issues.milestone=Summer");
    expect(listed(some)).toEqual(["# Not begun 1", "Paint the pier"]);
    expect(some).toContain('name="q" value="paint pier"');
    expect(some, "the next words are looked for there too").toContain('name="issues.milestone" value="Summer"');
    expect(chips(some)).toEqual(["[Summer]", "[Open 1]", "Not begun 1"]);
    expect(listed(await centre("/p/Harbor/issues?q=HAR-2"))).toEqual(["# Backlog 1", "Order paint"]);
    for (const odd of ["%", "_", '"', "'", "あ".repeat(80), "a ".repeat(120), "\\", "(", "*", "\0abc"])
      expect((await see(`/p/Harbor/issues?q=${odd}`)).status, odd).toBe(200);
  });

  it("shows what is closed when nothing open has the words", async () => {
    const html = await centre("/p/Harbor/issues?q=boats");
    expect(listed(html), "with its heading, as nobody asked for it").toEqual(["# Done 1", "Count the boats"]);
    expect(chips(html), "and nothing that leads here again").toEqual(["[Done 1]"]);
    expect(listed(await centre("/p/Harbor/issues?q=boats&issues.state=todo")), "unless a state is picked").toEqual([]);
  });

  it("shows what is closed when nothing open has what is picked, all of it", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Mole", key: "MOL" });
    await json("POST", "/api/v1/issues/milestones", { project: "Mole", name: "Winter" });
    await issue("Mole", "Dredge the basin");
    await issue("Mole", "Light the end", {
      state: "canceled",
      labels: ["lamp"],
      milestone: "Winter",
      priority: "high",
    });
    await env.DB.prepare(
      `with recursive n(k) as (select 1 union all select k + 1 from n where k < 120)
        insert into issues (id, project, number, title, state, author_name, created_at, updated_at, closed_at)
          select 'stone' || k, 'Mole', 100 + k, 'Stone ' || k, 'done', 'Kim', '2027-01-01', '2027-01-01', '2027-01-01' from n`,
    ).run();
    for (const picked of ["label=lamp", "milestone=Winter", "priority=high"]) {
      const html = await centre(`/p/Mole/issues?issues.${picked}`);
      expect(listed(html), picked).toEqual(["# Canceled 1", "Light the end"]);
      expect(chips(html).at(-1), picked).toBe("[Canceled 1]");
    }
    expect(chips(await centre("/p/Mole/issues")), "nobody needs their exact number").toContain("Done 100+");

    await env.DB.prepare("insert into issue_labels select id, 'stones' from issues where id like 'stone%'").run();
    const last = await centre("/p/Mole/issues?issues.label=stones&page=3");
    expect(listed(last)).toHaveLength(1 + 20);
    expect(wordsOf(last)).toContain("Previous 101–120 of 120");
  });

  it("says that nothing fits, and takes away no more than what is in the way", async () => {
    const ways: [string, string][] = [
      ["q=whale&issues.label=Gear", "?issues.label=Gear"],
      ["q=boats&issues.label=Gear&issues.state=todo", "?q=boats&issues.label=Gear"],
      ["issues.milestone=Winter&issues.state=todo", ""],
      ["issues.label=Gear&issues.priority=low", ""],
    ];
    for (const [asked, left] of ways) {
      const html = await centre(`/p/Harbor/issues?${asked}`);
      expect(wordsOf(html), asked).toContain("Nothing fits. Show all");
      expect(linkTo(html, "Show all"), asked).toBe(`/p/Harbor/issues${left}`);
    }
    expect(linkTo(await centre("/p/Harbor/pages?q=whale&order=read"), "Show all")).toBe("/p/Harbor/pages?order=read");
  });

  it("says that nothing waits when all questions are answered, and leads on to the open issues", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Jetty", key: "JET" });
    await issue("Jetty", "Tar the planks", { state: "todo" });
    const none = await centre("/p/Jetty/issues?issues.waiting=true");
    expect(wordsOf(none)).toContain("Nothing waits for your answer. Show the open issues");
    expect(wordsOf(none)).not.toContain("Nothing fits.");
    expect(linkTo(none, "Show the open issues")).toBe("/p/Jetty/issues");
    const here = await centre("/p/Harbor/issues?issues.milestone=Summer&issues.waiting=true");
    expect(wordsOf(here), "of what is picked").toContain("Nothing here waits for your answer. Show the open issues");
    expect(linkTo(here, "Show the open issues")).toBe("/p/Harbor/issues?issues.milestone=Summer");
    const found = await centre("/p/Harbor/issues?q=whale&issues.waiting=true");
    expect(wordsOf(found), "who looks for words has found none").toContain("Nothing fits. Show all");
    const ja = await see("/p/Jetty/issues?issues.waiting=true", owner, { "accept-language": "ja" });
    expect(wordsOf(partOf(ja.html, 'data-region="centre"'))).toContain("判断待ちはありません。 未完了の課題を見る");
  });

  it("shows what waits for the owner with its questions, to nobody else", async () => {
    const asked = await centre("/p/Harbor/issues?issues.waiting=true");
    expect(wordsOf(asked)).toMatch(/Which rope\? HAR-4 Hemp or steel\? 1 Hemp 2 Steel/);
    expect(chips(asked)).toContain("[Waiting for you 1]");
    for (const path of [
      "/p/Harbor/issues",
      "/p/Harbor/issues?issues.waiting=true",
      "/p/Harbor/issues?issues.state=todo",
    ]) {
      const { status, html } = await see(path, guest);
      expect(status).toBe(200);
      for (const secret of ["Hemp", "Waiting for you", "Settings of issues", "/issues/new"])
        expect(html, `${path}: ${secret}`).not.toContain(secret);
    }
  });

  it("goes on in parts of fifty", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Pier", key: "PIE" });
    for (let i = 1; i <= 52; i++) await issue("Pier", `Plank ${i}`, { state: i % 2 ? "todo" : "backlog" });
    const first = await centre("/p/Pier/issues");
    expect(listed(first)).toHaveLength(52);
    expect(listed(first)[0], "the heading counts those of the next part, too").toBe("# Not begun 26");
    expect(wordsOf(first)).toContain("1–50 of 52 Next");
    const second = await centre(linkTo(first, "Next")!);
    expect(listed(second)).toEqual(["# Backlog 26", "Plank 4", "Plank 2"]);
    expect(wordsOf(second)).toContain("Previous 51–52 of 52");
    expect(linkTo(second, "Previous")).toBe("/p/Pier/issues");
    expect(linkTo(second, "Backlog 26"), "a pick begins at the first part").toBe("/p/Pier/issues?issues.state=backlog");
    expect(await see("/p/Pier/issues?page=3&issues.state=todo")).toMatchObject({
      status: 302,
      to: "/p/Pier/issues?issues.state=todo",
    });
  });

  it("has room for three pull requests of an issue: the open ones, then what was merged, the newest first", async () => {
    const key = await issue("Dock", "Much done", { key: "DOC", state: "todo" });
    for (const [n, state] of [
      [701, "open"],
      [702, "merged"],
      [703, "merged"],
      [704, "merged"],
      [705, "closed"],
    ] as const) {
      const about = { title: `Part of ${key}`, body: "", branch: `b${n}`, state, by: "sam", into_default: true };
      await json("POST", "/api/v1/issues/pulls", {
        pulls: [{ url: `https://github.com/x/dock/pull/${n}`, ...about }],
      });
    }
    expect(wordsOf(await centre("/p/Dock/issues"))).toContain("Much done DOC-1 #701, #704, #703 +2");
  });

  it("is where the project keeps issues, and says how to begin where it keeps none", async () => {
    await page("Shelf", "Book");
    expect(wordsOf(await centre("/p/Shelf/issues"))).toContain("This project has no issues yet. Begin with issues");
    expect(wordsOf(await centre("/p/Shelf/issues", guest))).not.toContain("Begin with issues");
    expect(await see("/p/harbor/issues?q=pier")).toMatchObject({ status: 302, to: "/p/Harbor/issues?q=pier" });
    expect((await see("/p/Nowhere/issues")).status).toBe(404);
    expect((await see("/p/Harbor/boats")).status).toBe(404);
  });

  it("has the front of the project around it, which only what is picked there narrows", async () => {
    const { html } = await see("/p/Harbor/issues?issues.state=done");
    expect(read(html, "header")).toContain("In flight 1");
    expect(read(html, "left")).toContain("Top Sprint Issues 4 Pages 1");
    expect(html).toContain("<title>Issues – Harbor");
    await change("Harbor", 0, [{ put: { id: "goals", show: "pick", of: "issues", field: "milestone" }, in: "left" }], {
      asked: "Do that, please",
    });
    const narrowed = (await see("/p/Harbor/issues?issues.milestone=Summer&issues.label=Gear")).html;
    const left = partOf(narrowed, 'data-region="left"');
    expect(linkTo(left, "Top"), "it stays picked everywhere").toBe("/p/Harbor?issues.milestone=Summer");
    expect(linkTo(left, "Pages")).toBe("/p/Harbor/pages?issues.milestone=Summer");
    expect(linkTo(left, "Issues"), "the list as it is").toContain("/p/Harbor/issues?");
    expect(wordsOf(left), "which has fewer than there are").toContain("Top Sprint Issues Pages 1");
    expect(read(narrowed, "centre"), "a chip says so where the pane is not there").toContain("Summer Gear Open 1");
  });

  it("asks the database at most three times", async (t) => {
    for (const path of [
      "issues",
      "issues?open=HAR-1&q=paint",
      "issues?issues.waiting=true",
      "pages",
      "pages?order=read",
    ]) {
      const calls = t.mock.method(D1.prototype, "batch");
      await see(`/p/Harbor/${path}`);
      const reads = calls.mock.calls.filter(({ arguments: [all] }) =>
        all.some(({ sql }) => /^\s*(select|with)/i.test(sql)),
      );
      calls.mock.restore();
      expect(reads.length, path).toBeLessThanOrEqual(3);
    }
  });
});

describe("the state of an issue", () => {
  it("is changed beside the list, and back again", async () => {
    const { html } = await see("/p/Harbor/issues?issues.state=todo&open=HAR-3");
    const menu = partOf(html, 'class="menu stands"').split("</details>")[0]!;
    expect(wordsOf(menu)).toBe("Not begun In review In progress Not begun Backlog Done Canceled");
    expect(menu).toMatch(/value="todo" type="button" aria-current="true"/);
    const [, back] = /name="back" value="([^"]*)"/.exec(menu)!;
    const moved = await send("/issues/HAR-3", { state: "in_review", back: back!.replaceAll("&amp;", "&") });
    expect(moved.to).toBe(`/p/Harbor/issues?issues.state=todo&open=HAR-3&${did("moved.HAR-3.todo.in_review")}`);

    const after = (await see(moved.to)).html;
    expect(read(after, "right")).toMatch(/^In review .* Paint the pier HAR-3/);
    const line = partOf(after, 'class="toast"');
    expect(wordsOf(line)).toContain("HAR-3 is now in “In review” Undo");
    expect(line).toContain('action="/issues/HAR-3"');
    expect(line).toContain('name="state" value="todo"');
    // Nothing to undo where nothing was changed, and no line for a state that there is not.
    const same = await send("/issues/HAR-3", { state: "in_review", back: `/p/Harbor?${did("moved.HAR-3.in_review")}` });
    const said = partOf((await see(same.to)).html, 'class="toast"');
    expect(said).toContain("HAR-3 is now in “In review”");
    expect(said).not.toContain("<form");
    await send("/issues/HAR-3", { state: "todo" });
    for (const odd of ["moved.HAR-3.gone.todo", "moved.HAR-3.todo", "moved.HAR-3"])
      expect((await see(`/p/Harbor?${did(odd)}`)).html, odd).not.toContain('class="toast"');
  });

  it("is only shown to who may not change it", async () => {
    const { html } = await see("/p/Harbor?open=HAR-1", guest);
    expect(read(html, "right")).toMatch(/^In progress Urgent Repair the crane HAR-1/);
    expect((await send("/issues/HAR-1", { state: "done" }, guest)).status).toBe(403);
  });
});

describe("the full list of pages", () => {
  let cover: string;
  beforeAll(async () => {
    cover = await page("Almanac", "Almanac", { labels: ["home"], description: "All about the tides" });
    const winds = await page("Almanac", "Winds", { parent: cover, labels: ["weather"] });
    await page("Almanac", "Storms", { parent: winds, labels: ["weather"] });
    await page("Almanac", "Tides", { parent: cover });
  });

  it("begins in the order of reading where there is nothing but pages, and has the newest first otherwise", async () => {
    const html = await centre("/p/Almanac/pages");
    expect(listed(html)).toEqual(["Almanac", "Winds", "Storms", "Tides"]);
    expect(html, "a page below another one stands further in").toMatch(/style="--d:1"[^>]*>[\s\S]{0,80}Storms/);
    const newest = await centre(linkTo(html, "Newest first")!);
    expect(listed(newest)).toEqual(["Tides", "Storms", "Winds", "Almanac"]);
    await page("Harbor", "Chart");
    expect(listed(await centre("/p/Harbor/pages"))).toEqual(["Chart", "Map"]);
    expect(listed(await centre("/p/Harbor/pages?order=read"))).toEqual(["Map", "Chart"]);
  });

  it("is narrowed by labels and words, and is a plain list then", async () => {
    const html = await centre("/p/Almanac/pages?pages.label=weather");
    expect(listed(html)).toEqual(["Winds", "Storms"]);
    expect(html).not.toContain("--d:");
    expect(chips(html)).toEqual(["[weather]"]);
    expect(listed(await centre("/p/Almanac/pages?q=TIDES"))).toEqual(["Almanac", "Tides"]);
    expect(wordsOf(await centre("/p/Almanac/pages?q=whale"))).toContain("Nothing fits. Show all");
  });

  it("finds a word in capitals and in small letters of any alphabet, and takes nothing for more than a word", async () => {
    await page("Atlas", "Ölhafen", { description: "Der große ЖУРНАЛ, mit Bergen-Øst" });
    for (const word of ["öl", "ÖLHAFEN", "журнал", "der gro", "de", "Bergen-Øst"])
      expect(listed(await centre(`/p/Atlas/pages?q=${word}`)), word).toEqual(["Ölhafen"]);
    for (const text of ['"Ölhafen"', "NOT Ölhafen", "Ölh*"])
      expect(listed(await centre(`/p/Atlas/pages?q=${text}`)), text).toEqual([]);
  });

  it("marks what is said about a page and who sees it, and hides what is not for the reader", async () => {
    const letters = await page("Almanac", "Letters");
    await env.DB.prepare("update artifacts set restriction = 'view' where id = ?").bind(letters).run();
    await signedJson(agent, "POST", `/api/v1/artifacts/${cover}/comments`, { body: "Which year?" });
    await signedJson(agent, "POST", `/api/v1/artifacts/${cover}/share`, {});
    const words = wordsOf(await centre("/p/Almanac/pages"));
    expect(words).toMatch(/Almanac 1 comment( Public link)?/);
    expect(words).toContain("Letters Only for some");
    const seen = await see("/p/Almanac/pages", guest);
    expect(seen.html).not.toContain("Letters");
    expect(read(seen.html, "left"), "nor do the numbers tell").toContain("Pages 4");
  });
});
