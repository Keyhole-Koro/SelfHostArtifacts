import type { FrontStep } from "@codesk/shared";
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { D1 } from "./support/d1.ts";
import { browserGet, browserPost, sessionCookie } from "./support/helpers.ts";
import {
  begin,
  blocks,
  change,
  did,
  dock,
  front,
  guest,
  issue,
  json,
  linkTo,
  owner,
  page,
  partOf,
  read,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

beforeAll(async () => {
  await begin();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  await issue("Harbor", "Repair the crane", { state: "in_progress", milestone: undefined });
  await issue("Harbor", "Paint the pier", { state: "todo" });
  await issue("Harbor", "Which rope?", { decision: "Hemp or steel?", choices: ["Hemp", "Steel"] });
  await page("Harbor", "Map");
});

describe("the screen of a project", () => {
  it("has the blocks of its front in their regions, and the places inside with their numbers", async () => {
    const { status, html } = await see("/p/Harbor");
    expect(status).toBe(200);
    expect(read(html, "header")).toContain("In flight 1");
    expect(read(html, "left")).toContain("Top Sprint Issues 3 Pages 1");
    expect(read(html, "centre")).toMatch(
      /Waiting for you 1 Which rope\? HAR-3 Hemp or steel\? 1 Hemp 2 Steel .*In progress 1 Repair/,
    );
    expect(blocks(html, "centre")).toEqual(["ask", "work", "next"]);
    expect(html).toContain('<a href="/p/Harbor" aria-current="page"');
  });

  it("answers nobody who has not signed in, and only the owner is asked something", async () => {
    expect((await browserGet("/p/Harbor")).headers.get("location")).toContain("/login?next=%2Fp%2FHarbor");
    const { html } = await see("/p/Harbor", guest);
    expect(read(html, "centre")).toContain("Repair the crane");
    for (const secret of ["Hemp or steel", "Change this screen", "<form", "arrange.js"])
      expect(html).not.toContain(secret);
    const nosy = await see("/p/Harbor?panel=ask&arrange=0&look=0", guest);
    expect(nosy.html).not.toContain('data-region="panel"');
    expect(nosy.html).not.toContain('class="mode"');
  });

  it("is found under any spelling of the name, and is not there for whoever is not let in", async () => {
    expect(await see("/p/harbor?open=HAR-1")).toMatchObject({ status: 302, to: "/p/Harbor?open=HAR-1" });
    expect((await see("/p/Nowhere")).status).toBe(404);
    await page("Vault", "Keys");
    await env.DB.prepare("update spaces set access = 'members' where name = 'Vault'").run();
    expect((await see("/p/Vault")).status).toBe(200);
    expect(await see("/p/Vault", guest)).toMatchObject({ status: 404 });
    expect((await see("/p/vault", guest)).to, "its spelling is a secret too").toBeNull();
    expect((await see("/p/Harbor", guest)).html).not.toContain("Vault");
  });

  it("says in the row of an issue what counts there, as far as there is something to say", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Quay", key: "QUA" });
    const wall = { priority: "urgent", decision: "With stone?", body: "- [x] Drain it\n- [ ] Fill it" };
    await issue("Quay", "Mend the wall", { state: "in_progress", ...wall });
    const pull = { url: "https://github.com/x/quay/pull/12", title: "QUA-1", branch: "wall", state: "open", by: "sam" };
    await json("POST", "/api/v1/issues/pulls", { pulls: [{ ...pull, body: "", into_default: true }] });
    await issue("Quay", "Sweep", { state: "in_progress", priority: "low" });
    await issue("Quay", "Buy stone", { state: "todo", priority: "high" });
    const rows = (html: string) =>
      read(html, "centre")
        .replace(/ \d+:\d\d/g, "")
        .split("In review 1 ")[1];
    const { html } = await see("/p/Quay");
    expect(rows(html)).toBe(
      "Mend the wall QUA-1 Waiting for you Urgent 1 of 2 #12 In progress 1 Sweep QUA-2 Next up 1 Buy stone QUA-3 High priority",
    );
    const theirs = await see("/p/Quay", guest);
    expect(rows(theirs.html), "what waits is no concern of others").toMatch(/^Mend the wall QUA-1 Urgent 1 of 2 #12/);
  });

  it("shows an issue beside the blocks, and marks its row", async () => {
    const { html } = await see("/p/Harbor?open=HAR-1");
    expect(read(html, "right")).toMatch(/^In progress .* Repair the crane HAR-1/);
    expect(partOf(html, 'data-region="centre"')).toMatch(
      /<a class="row[^"]*" href="[^"]*open=HAR-1"[^>]* aria-current="true"/,
    );
    expect(read((await see("/p/Harbor?open=HAR-99")).html, "right")).toContain("not here any more");
    expect((await see("/p/Harbor?open=%27")).status).toBe(200);
  });

  it("says beside an issue where a link leads, whatever the link calls itself", async () => {
    const links = [
      { url: "https://ropes.example/hemp?length=40", title: "The shop of the harbour" },
      { url: "https://wiki.example/rope" },
      { url: "http://[", title: "Nowhere" },
    ];
    await issue("Harbor", "Buy rope", { state: "backlog", links });
    const beside = read((await see("/p/Harbor?open=HAR-4")).html, "right");
    expect(beside).toMatch(/Nowhere http:\/\/\[ The shop of the harbour ropes.example wiki.example\/rope Open/);
  });

  it("says of a project without anything what it is for, and how the first thing comes there", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Empty", key: "EMP" });
    const { html } = await see("/p/Empty");
    const say = "Nothing here yet Pages and issues of this project appear here as soon as there are some.";
    const ask = `Tell your agent, for example Write up the plan as a page in Empty Copy`;
    expect(read(html, "centre")).toMatch(new RegExp(`^${say} ${ask} .* New issue New page$`));
    expect(html).toContain('data-copy="File what is left to do as issues in Empty"');
    expect(linkTo(html, "New issue")).toBe("/issues/new?project=Empty");
    expect(linkTo(html, "New page")).toBe("/new?project=Empty");
    expect(read(html, "left")).toBe("Top Sprint Issues 0");
    expect(html, "there is no front to change").not.toContain("panel=ask");

    await env.DB.prepare("update spaces set description = 'Boxes for the ferry' where name = 'Empty'").run();
    expect(read((await see("/p/Empty")).html, "centre")).toContain(`Boxes for the ferry ${say}`);
    expect(read((await see("/p/Empty", guest)).html, "centre"), "who can do nothing about it").toBe(
      `Boxes for the ferry ${say}`,
    );
    const { userId } = guest;
    await env.DB.prepare("insert into space_members (space, user_id, role) values ('Empty', ?, 'editor')")
      .bind(userId)
      .run();
    expect(read((await see("/p/Empty", guest)).html, "centre"), "who may write in it, and has no agent").toBe(
      `Boxes for the ferry ${say} New issue New page`,
    );
    const looking = await sessionCookie({ userId: owner.userId });
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
    expect(read((await see("/p/Empty", looking)).html, "centre"), "a browser that only looks").toBe(
      `Boxes for the ferry ${say}`,
    );
  });

  it("has the same places at the same spots of the bar of a phone, whatever there is in it", async () => {
    await page("Tides", "Spring");
    await json("POST", "/api/v1/issues/trackers", { project: "Vane", key: "VAN" });
    expect(dock((await see("/p/Harbor")).html)).toEqual(["Home 2", "Menu", "Top", "Issues", "Screen"]);
    expect(dock((await see("/p/Harbor/pages")).html)).toEqual(["Home 2", "Menu", "Top", "Issues", "Screen"]);
    const book = ["Home 2", "Menu", "Top", "Pages", "Screen"];
    expect(dock((await see("/p/Tides")).html), "the pages stand at the left as well").toEqual(book);
    expect(dock((await see("/p/Tides", guest)).html), "who cannot change it").toEqual(["Home", "Menu", "Top", "Pages"]);
    await json("POST", "/api/v1/issues/trackers", { project: "Tides", key: "TID" });
    expect(dock((await see("/p/Tides")).html), "issues could be filed in it, but there are only pages").toEqual(book);
    const { html } = await see("/p/Vane");
    expect(dock(html), "nothing in it yet").toEqual(["Home 2", "Menu", "Top", "Issues", "Screen"]);
    expect(html, "so there is no screen to change").toMatch(/<a role="link" aria-disabled="true">.*<span>Screen/);
  });

  it("has a dot at the last of them while an idea of an agent waits, for the owner", async () => {
    await page("Skerry", "Seals");
    const dot = async (who = owner) => /class="dock"[\s\S]*?<\/nav>/.exec((await see("/p/Skerry", who)).html)![0];
    expect(await dot()).not.toContain('class="idea"');
    await change("Skerry", 0, [{ put: { id: "page", title: "Today" } }]);
    expect(await dot()).toMatch(/<span>Screen<\/span><span class="idea"[^>]*>.*<\/a><\/nav>/);
    expect(await dot(guest)).not.toContain('class="idea"');
  });

  it("keeps the way to the issues when none is open any more", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Buoy", key: "BUO" });
    await issue("Buoy", "Paint it red", { state: "done" });
    const { html } = await see("/p/Buoy");
    expect(blocks(html, "centre")).toEqual(["ask", "work", "next"]);
    expect(read(html, "left")).toContain("Top Sprint Issues 0");
    await page("Buoy", "Colours");
    expect(dock((await see("/p/Buoy")).html)[3], "also on a phone").toBe("Issues");
  });

  it("says in one line that nothing waits, and of what is picked no more than that", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Berth", key: "BER" });
    await issue("Berth", "Count the boats", { state: "todo", priority: "high" });
    await issue("Berth", "Which boats?", { decision: "All of them?" });
    const centre = async (path: string, who = owner) => read((await see(path, who)).html, "centre");
    expect(await centre("/p/Berth?issues.priority=high")).toMatch(
      /^High priority Nothing here waits for your answer\. In review \/ In progress/,
    );
    await env.DB.prepare("update issues set decision_at = null where project = 'Berth'").run();
    expect(await centre("/p/Berth")).toMatch(/^Nothing waits for your answer\. In review \/ In progress/);
    expect(await centre("/p/Berth", guest), "it is no concern of others").toMatch(/^In review \/ In progress/);
  });

  it("speaks the language of the browser", async () => {
    const { html } = await see("/p/Harbor", owner, { "accept-language": "ja,en;q=0.5" });
    expect(html).toContain('<html lang="ja"');
    expect(read(html, "centre")).toContain("判断待ち 1");
  });

  it("asks the database at most three times", async (t) => {
    for (const path of ["/p/Harbor", "/p/Harbor?open=HAR-1", "/p/Harbor?panel=past", "/p/Harbor?arrange=0"]) {
      const calls = t.mock.method(D1.prototype, "batch");
      await see(path);
      const reads = calls.mock.calls.filter(({ arguments: [all] }) =>
        all.some(({ sql }) => /^\s*(select|with)/i.test(sql)),
      );
      calls.mock.restore();
      expect(reads.length, path).toBeLessThanOrEqual(3);
    }
  });
});

describe("a screen for which the database gives out half way", () => {
  it("says of each part that it could not be loaded, and of none that there is nothing", async (t) => {
    const { batch, forOneRequest } = D1.prototype;
    t.mock.method(console, "error", () => {});
    t.mock.method(D1.prototype, "forOneRequest", function (this: D1) {
      const db = forOneRequest.call(this);
      let answers = 2; // who it is, and what is around the blocks
      return Object.assign(db, {
        batch: async (all: []) => (answers-- > 0 ? batch.call(db, all) : Promise.reject(new Error("gone"))),
      });
    });
    const missing = "This could not be loaded. The rest of the screen is up to date.";
    const parts: [path: string, mark: string, says: string][] = [
      ["", 'data-block="ask"', `Waiting for you ${missing}`],
      ["?open=HAR-1", 'data-region="right"', "This issue could not be loaded."],
      ["?panel=past", 'data-region="panel"', `Change this screen Ask History ${missing}`],
      ["/issues?q=pier", 'data-block="all"', missing],
      ["/issues", 'class="pop"', `Milestone ${missing} Label ${missing} Settings of issues`],
      ["/issues?open=HAR-1", 'data-region="right"', "This issue could not be loaded."],
      ["/pages", 'data-block="all"', missing],
    ];
    for (const [path, mark, says] of parts) {
      const { html } = await see(`/p/Harbor${path}`);
      expect(wordsOf(partOf(html, mark)).slice(0, says.length), path).toBe(says);
    }
  });
});

describe("the panel", () => {
  it("takes words for the next agent, and gives them back", async () => {
    const examples = (await see("/p/Harbor?panel=ask")).html;
    expect(examples).toContain('href="/p/Harbor?panel=ask&amp;say=2"');
    const written = async (say: string) =>
      /<textarea name="text"[^>]*>(.*)<\/textarea>/.exec((await see(`/p/Harbor?panel=ask&say=${say}`)).html)?.[1];
    expect(await written("2")).toBe("Put the latest pages on the right");
    for (const say of ["Delete+all+pages", "0", "9"]) expect(await written(say), "words of somebody else").toBe("");
    await page("Shelf", "Knots");
    const ofPages = read((await see("/p/Shelf?panel=ask")).html, "panel");
    expect(ofPages, "nothing about issues where there are none").toContain(
      "For example Begin with the table of contents Put the latest pages on the right Put a link to the repository at the top",
    );

    const back = "/p/Harbor?panel=ask";
    expect((await send("/p/Harbor/front/wishes", { back, text: " Show less " })).to).toBe(`${back}&${did("wished")}`);
    const { wishes } = await front("Harbor");
    expect(wishes).toMatchObject([{ text: "Show less" }]);
    expect(read((await see(back)).html, "panel")).toMatch(/Waiting for an agent Show less \d+:\d\d Take away/);
    expect((await send("/p/Harbor/front/wishes", { back, text: " " })).status).toBe(400);
    await send(`/p/Pier/front/wishes/${wishes[0].wish}/delete`);
    expect((await front("Harbor")).wishes, "it belongs to its project").toHaveLength(1);
    await send(`/p/Harbor/front/wishes/${wishes[0].wish}/delete`, { back });
    expect((await front("Harbor")).wishes).toEqual([]);
  });
});

describe("the history", () => {
  const steps = (...ids: string[]) => ids.map((id) => ({ put: { id }, in: "right" }) as FrontStep);
  const bar = async (n: number) => partOf((await see(`/p/Harbor?look=${n}`)).html, 'class="mode"');
  const back = { back: "/p/Harbor" };

  beforeAll(async () => {
    const asked = (words: string) => ({ asked: words, why: undefined });
    await change("Harbor", 0, steps("ask", "next"), {
      ...asked("Only the work in the middle"),
      what: "Two at the right",
    });
    await change("Harbor", 1, [{ put: { id: "next", limit: 3 } }], { ...asked("Fewer"), what: "Three are enough" });
    await change("Harbor", 2, [{ take_out: "changed" }], { what: "No pages at the left", why: "There is one" });
    await send("/p/Harbor/front/changes/3/refuse", back);
    await send("/p/Harbor/front/changes/3/explain", { ...back, answer: "I need it" });
  });

  it("has every earlier front, to look at and to go back to", async () => {
    const past = read((await see("/p/Harbor?panel=past")).html, "panel");
    expect(past).toMatch(/Turned down No pages at the left There is one You: “I need it”/);
    expect(past).toMatch(
      /Now Three are enough “Fewer” .*Two at the right “Only the work in the middle” The first screen$/,
    );

    expect(wordsOf(await bar(0))).toMatch(/^The first screen .* Go back to it$/);
    expect(blocks((await see("/p/Harbor?look=1")).html, "right")).toEqual(["ask", "next"]);
    expect(await bar(3), "what was turned down never was").toBe("");

    const { to } = await send("/p/Harbor/front/changes/0/return", back);
    expect(to).toBe(`/p/Harbor?${did("made.4")}`);
    expect(blocks((await see(to)).html, "centre")).toEqual(["ask", "work", "next"]);
    expect((await front("Harbor")).history[0].what).toBe("Back to the first screen");
    expect((await send("/p/Harbor/front/changes/0/return", back)).to).toBe(`/p/Harbor?${did("same")}`);
    await send("/p/Harbor/front/changes/4/undo");
    expect(blocks((await see("/p/Harbor")).html, "right")).toEqual(["ask", "next"]);
  });

  it("says in one sentence what was gone back to, taken back, and done again after that", async () => {
    await page("Ferry", "Times");
    for (const [n, title] of ["Now", "Today"].entries())
      await change("Ferry", n, [{ put: { id: "page", title } }], { asked: "It", what: `Says “${title}”` });
    await env.DB.prepare(
      "update front_changes set decided_at = '2020-01-05T09:00' where project = 'Ferry' and n = 1",
    ).run();
    const newest = async () => (await front("Ferry")).history[0].what;
    const said = async (deed: string, lang = "en") => {
      const { to } = await send(`/p/Ferry/front/changes/${deed}`, {}, owner, { "accept-language": lang });
      return wordsOf(partOf((await see(to, owner, { "accept-language": lang })).html, 'class="toast"'));
    };
    expect(await said("1/return")).toBe("Back to the screen as of Jan 5, 2020 Undo");
    expect(await said("3/undo")).toBe("Undone");
    expect(await newest()).toBe("Taken back: Back to the screen as of Jan 5, 2020");
    await said("4/undo");
    expect(await newest(), "it is as it was after the first of these").toBe("Back to the screen as of Jan 5, 2020");
    await said("5/undo", "ja");
    expect(await newest()).toBe("取り消し：Back to the screen as of Jan 5, 2020");
    await said("6/undo");
    expect(await newest(), "in whichever language it was taken back").toBe("Back to the screen as of Jan 5, 2020");
    expect(await said("1/return"), "nothing has changed since").toBe("The screen is like that already");
    expect(await said("2/return", "ja"), "the time tells it from the others of the day").toMatch(
      /^\d+:\d\dの画面に戻しました 元に戻す$/,
    );
  });

  it("can take back one change alone, and says what stays as it was changed since", async () => {
    expect(wordsOf(await bar(1))).toMatch(/Two at the right Undo only this Go back to it$/);
    const { to } = await send("/p/Harbor/front/changes/1/undo", back);
    expect(to).toBe(`/p/Harbor?${did("undone.block:next")}`);
    const { html } = await see(to);
    expect([blocks(html, "centre"), blocks(html, "right")]).toEqual([["ask", "work"], ["next"]]);
    expect(wordsOf(partOf(html, 'class="toast"'))).toBe("Undone, except what was changed again since: Next up");
    const again = await send("/p/Harbor/front/changes/1/undo", back);
    const says = async (lang: string) =>
      wordsOf(partOf((await see(again.to, owner, { "accept-language": lang })).html, 'class="toast"'));
    expect(await says("en")).toBe("Not undone, since this was changed again: Next up");
    expect(await says("ja")).toBe("あとで変わったので、元に戻していません：次の課題");
    const gone = (await see(`/p/Harbor?${did("undone.block:gone,order:left,folded,look")}`)).html;
    expect(wordsOf(partOf(gone, 'class="toast"'))).toMatch(
      /: a block that is gone, the order \(Left\), which panes are folded, sign and colour$/,
    );
  });

  it("ends with the first screen, however long it is", async () => {
    await page("Attic", "Boxes");
    const lines = Array.from({ length: 70 }, (_, i) =>
      env.DB.prepare(
        `insert into front_changes (project, n, state, base, steps, shape, what, counts, author_name, created_at, decided_at)
          values ('Attic', ?, 'counts', ?, '[]', '{"v":1,"frame":{}}', ?, '{}', 'laptop', ?, ?)`,
      ).bind(i + 1, i, `Line ${i + 1}.`, "2027-01-01T09:00:00Z", "2027-01-01T09:00:00Z"),
    );
    await env.DB.batch(lines);
    const past = read((await see("/p/Attic?panel=past")).html, "panel");
    expect(past.match(/Line/g)).toHaveLength(60);
    expect(past).toMatch(/Line 11\. Now The first screen$/);
  });
});

describe("arranging the blocks", () => {
  const move = async (form: Record<string, string>) => {
    const { n } = (await env.DB.prepare("select n from fronts where project = 'Yard'").first<{ n: number }>())!;
    return send("/p/Yard/front/arrange", { base: String(n), back: "/p/Yard?arrange=0", ...form });
  };
  const at = async (region: string) => blocks((await see("/p/Yard")).html, region);

  beforeAll(async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Yard", key: "YAR" });
    await issue("Yard", "Weed", { state: "todo" });
    await issue("Yard", "Mow", { state: "in_progress" });
    await issue("Yard", "Which seed?", { decision: "Rye?" });
    await page("Yard", "Plan");
    await see("/p/Yard");
  });

  it("shows every block with a grip, and what is not there yet as a place", async () => {
    const { html } = await see("/p/Yard?arrange=0&block=ask");
    expect(html).toContain('class="proj arranging');
    for (const region of ["header", "left", "centre", "right", "footer"])
      expect(html).toContain(`data-region="${region}"`);
    expect(read(html, "right")).toBe("Right (on a wide screen) Place for a block");
    expect(partOf(html, 'data-region="centre"')).toMatch(
      /class="movable block is-ask chosen" data-block="ask" data-room="left centre right"/,
    );
    expect(partOf(html, 'data-region="centre"'), "nothing in it can be pressed").not.toMatch(
      /<div class="as-is"(?! inert)/,
    );
    expect(html).not.toContain('class="tabs"');
  });

  it("puts a block into another region, before or after others", async () => {
    expect((await move({ block: "ask", to: "right" })).to).toBe(`/p/Yard?arrange=0&block=ask&${did("placed.right")}`);
    expect([await at("centre"), await at("right")]).toEqual([["work", "next"], ["ask"]]);
    await move({ block: "next", to: "right", after: "" });
    expect(await at("right")).toEqual(["next", "ask"]);
    await move({ block: "next", to: "right", after: "ask" });
    expect(await at("right")).toEqual(["ask", "next"]);
    await move({ block: "next", to: "up" });
    expect(await at("right")).toEqual(["next", "ask"]);
    const { newest } = (await env.DB.prepare("select newest from fronts where project = 'Yard'").first<any>())!;
    await move({ block: "next", to: "up" });
    expect(
      await env.DB.prepare("select newest from fronts where project = 'Yard'").first("newest"),
      "it is first",
    ).toBe(newest);
  });

  it("takes one off, but never the last of the centre", async () => {
    const { change: before } = await front("Yard");
    const { to } = await move({ block: "next", to: "off" });
    expect(to).toBe(`/p/Yard?arrange=0&block=next&${did(`made.${before + 1}`)}`);
    expect(await at("right")).toEqual(["ask"]);
    const line = partOf((await see(to)).html, 'class="toast"');
    expect(wordsOf(line)).toContain("Removed “Next up” Undo");
    expect(line).toContain(`/p/Yard/front/changes/${before + 1}/undo`);
    await send(`/p/Yard/front/changes/${before + 1}/undo`);
    expect(await at("right"), "only that is taken back").toEqual(["next", "ask"]);
    await move({ block: "next", to: "off" });
    const { html } = await see("/p/Yard?arrange=0&block=work");
    expect(html).toMatch(/value="off"[^>]* disabled/);
    expect(await move({ block: "work", to: "off" })).toMatchObject({
      status: 400,
      text: "The centre needs a block. Put another one there first.",
    });
    expect(await move({ block: "changed", to: "header" })).toMatchObject({ status: 400 });
    expect(await move({ block: "work" })).toMatchObject({ status: 400 });
  });

  it("says in the bar what was done with a block, and why it cannot go everywhere", async () => {
    await issue("Lawn", "Mow", { state: "todo", key: "LAW" });
    const says = async (address: string) => {
      const [status] = partOf((await see(address)).html, 'aria-live="polite"').split("</p>");
      return wordsOf(status!);
    };
    const lawn = "/p/Lawn?arrange=0";
    expect(await says(lawn)).toBe("Arrange the blocks Drag a block, or choose one and use the buttons");
    const kind = "Not for this kind: Header, Footer";
    expect(await says(`${lawn}&block=next`)).toBe(`Next up ${kind}`);
    expect(await says(`${lawn}&block=now`)).toBe("In flight It can go anywhere");
    const list = (id: string) => ({ put: { id, show: "list", of: "issues" }, in: "left" }) as FrontStep;
    await change("Lawn", 0, ["one", "two", "three"].map(list), { asked: "More lists" });
    const { to } = await send("/p/Lawn/front/arrange", { base: "1", back: lawn, block: "next", to: "right" });
    expect(await says(to)).toBe(`Next up Moved to the right Full: Left ${kind}`);
    await change("Lawn", 2, [{ take_out: "ask" }], { asked: "Without the questions" });
    expect(await says(`${lawn}&block=work`)).toMatch(/The last block of the centre has to stay there$/);
  });

  it("does not say that a block was moved when nothing was: it stands there already, or is gone", async () => {
    await issue("Slope", "Mow", { state: "todo", key: "SLO" });
    const press = async (form: Record<string, string>) => {
      const { to } = await send("/p/Slope/front/arrange", { base: "0", back: "/p/Slope?arrange=0", ...form });
      const { html } = await see(to);
      expect(partOf(html, 'class="mode"')).not.toContain("Moved");
      return wordsOf(partOf(html, 'class="toast"'));
    };
    expect(await press({ block: "ask", to: "centre" })).toBe("The screen is like that already");
    await change("Slope", 0, [{ take_out: "next" }], { asked: "Only what is in hand" });
    expect(await press({ block: "next", to: "up" })).toBe("It was gone already");
  });

  it("invites into an empty region only what can stand there", async () => {
    const empty = async (address: string) => {
      const { html } = await see(address);
      return ["right", "footer"].filter((region) => read(html, region).includes("Place for a block"));
    };
    await issue("Meadow", "Mow", { state: "todo", key: "MEA" });
    expect(await empty("/p/Meadow?arrange=0")).toEqual(["right", "footer"]);
    expect(await empty("/p/Meadow?arrange=0&block=now")).toEqual(["right", "footer"]);
    expect(await empty("/p/Meadow?arrange=0&block=next")).toEqual(["right"]);
  });

  it("is one line of the history, and all of it is taken back at once", async () => {
    const past = read((await see("/p/Yard?panel=past")).html, "panel");
    expect(past.match(/Arranged by hand/g)).toHaveLength(1);
    const bar = async (since: number) => partOf((await see(`/p/Yard?arrange=${since}`)).html, 'class="mode"');
    const undoAll = (its: string) => `<button class="btn flat"${its}>Undo all</button>`;
    expect(await bar(0)).toContain('action="/p/Yard/front/changes/0/unarrange"');
    expect(await bar(0)).toContain(undoAll(""));
    expect(await bar(0)).toContain(`href="/p/Yard?${did("arranged.0")}"`);
    expect(partOf((await see(`/p/Yard?${did("arranged.0")}`)).html, 'class="toast"')).toContain("/changes/0/unarrange");
    await send("/p/Yard/front/changes/0/unarrange");
    expect(await at("centre")).toEqual(["ask", "work", "next"]);

    const { change: now } = await front("Yard");
    const { change: older } = await change("Yard", now, [{ put: { id: "next", title: "Up next" } }]);
    await move({ block: "ask", to: "right" });
    await send(`/p/Yard/front/changes/${older}/accept`);
    expect(await bar(older), "it has its place before anything was moved").toContain(undoAll(" disabled"));
  });
});

describe("a form of the front", () => {
  it("is taken from the owner only, and only from our own pages", async () => {
    const path = "/p/Harbor/front/changes/1/undo";
    expect((await send(path, {}, guest)).status).toBe(403);
    expect((await send(path, { csrf: "wrong" })).status).toBe(403);
    expect((await browserPost(path, owner.cookie, { csrf: owner.csrf }, "https://evil.example")).status).toBe(403);
    expect((await send("/p/Harbor/front/changes/1/explode")).status).toBe(404);
    expect((await send("/p/Harbor/front/changes/99/undo")).status).toBe(400);
    expect((await send("/p/Nowhere/front/wishes", { text: "Anything" })).status).toBe(404);
  });

  it("is refused in the reader's own words", async () => {
    const refused = async (form: Record<string, string>, path = "/p/Harbor/front/wishes") =>
      Promise.all(["en", "ja"].map(async (lang) => (await send(path, form, owner, { "accept-language": lang })).text));
    expect(await refused({ text: " " })).toEqual(["Write something first.", "先に内容を書いてください。"]);
    const outOfDate = [
      "This page is out of date. Load it again.",
      "ページが古くなっています。読み込み直してください。",
    ];
    expect(await refused({ csrf: "old" })).toEqual(outOfDate);
    expect(await refused({ csrf: "old" }, "/issues/HAR-1"), "the same words everywhere").toEqual(outOfDate);
  });

  it("leads back into its project, whatever it was told", async () => {
    await page("Pier", "Planks");
    const to = async (back: string) => (await send("/p/Pier/front/changes/0/return", { back })).to;
    for (const back of ["https://evil.example/p/Pier", "//evil.example", "/settings", "/p/Piers", "/p/Harbor", ""])
      expect(await to(back), back).toBe(`/p/Pier?${did("same")}`);
    expect(await to("/p/Pier/issues?state=todo")).toBe(`/p/Pier/issues?state=todo&${did("same")}`);
  });
});
