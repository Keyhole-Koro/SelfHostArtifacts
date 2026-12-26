import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { all, sql } from "../src/core/sql.ts";
import { foldedCookie } from "../src/ui/cookies.ts";
import { sessionCookie } from "./support/helpers.ts";
import {
  begin,
  below,
  blocks,
  change,
  did,
  front,
  guest,
  issue,
  json,
  owner,
  page,
  partOf,
  read,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

// What agents did to a front by themselves, and what they propose, as its owner sees it.

const put = (id: string, says: object = {}, more: object = {}): FrontStep =>
  ({ put: { id, ...says }, ...more }) as FrontStep;
const guides = put("guides", { show: "list", of: "pages", title: "Guides" }, { in: "left" });

/** A project for work: a question, an issue in progress, one to do, and a page. */
async function forWork(project: string, key: string): Promise<void> {
  await json("POST", "/api/v1/issues/trackers", { project, key });
  await issue(project, "Repair the crane", { state: "in_progress" });
  await issue(project, "Paint the pier", { state: "todo" });
  await issue(project, "Which rope?", { decision: "Hemp or steel?", choices: ["Hemp", "Steel"] });
  await page(project, "Map");
}

beforeAll(async () => {
  await begin();
  await forWork("Harbor", "HAR");
});

const bar = (html: string) => wordsOf(partOf(html, 'class="mode"'));
const toast = (html: string) => wordsOf(partOf(html, 'class="toast"'));

describe("what an agent did by itself", () => {
  const long = (project: string) =>
    env.DB.prepare("update front_changes set created_at = '2026-01-01T00:00:00.000Z' where project = ?")
      .bind(project)
      .run();

  beforeAll(async () => {
    await page("Pier", "Planks");
    await change("Pier", 0, [guides], { what: "The guides at the left", why: "They look for them" });
  });

  it("is marked where it stands, until the owner says that it can stay", async () => {
    const { html } = await see("/p/Pier");
    expect(read(html, "left")).toMatch(/Guides 1 Planks .*Added by an agent They look for them Keep Remove$/);
    expect(partOf(html, 'data-region="left"')).toContain('class="block is-list tape" data-block="guides"');
    const asking = (await see("/p/Pier?panel=ask")).html;
    expect(read(asking, "left"), "the panel says it, so the block need not").not.toContain("Added by an agent");
    expect(read(asking, "panel")).toContain("The guides at the left");
    expect((await see("/p/Pier", guest)).html, "others see the block without a word").not.toContain("tape");

    expect(await send("/p/Pier/front/changes/1/keep", { back: "/p/Pier" })).toMatchObject({
      status: 303,
      to: `/p/Pier?${did("kept")}`,
    });
    const kept = (await see(`/p/Pier?${did("kept")}`)).html;
    expect(kept).not.toContain("tape");
    expect(toast(kept)).toBe("It stays");
  });

  it("goes away with one press, wherever it was moved to since, and comes back with another", async () => {
    await long("Pier");
    await change("Pier", 1, [put("more", { show: "list", of: "pages" }, { in: "left" })], { what: "More pages" });
    await send("/p/Pier/front/arrange", { base: "2", block: "more", to: "centre", back: "/p/Pier" });
    expect(blocks((await see("/p/Pier")).html, "centre")).toEqual(["page", "more"]);
    const { to } = await send("/p/Pier/front/changes/2/remove", { back: "/p/Pier" });
    expect(to).toBe(`/p/Pier?${did("made.4")}`);
    expect(blocks((await see("/p/Pier")).html, "centre")).toEqual(["page"]);
    expect(toast((await see(to)).html), "what went, by its name").toBe("Removed “Pages” Undo");
    expect(toast((await see(`/p/Pier?${did("made.3")}`)).html), "changed again since").toBe(
      "The screen is changed Undo",
    );
    const again = await send("/p/Pier/front/changes/2/remove", { back: "/p/Pier" });
    expect(toast((await see(again.to)).html), "from another window").toBe("It was gone already");

    const undo = partOf((await see(to)).html, 'class="toast"');
    expect(undo).toContain('action="/p/Pier/front/changes/4/undo"');
    expect((await send("/p/Pier/front/changes/4/undo", { back: "/p/Pier" })).to).toBe(`/p/Pier?${did("undone")}`);
    expect(blocks((await see("/p/Pier")).html, "centre")).toEqual(["page", "more"]);
  });

  it("is said in the centre where there is no room for words: under the questions, or at the top", async () => {
    await forWork("Slip", "SLI");
    const now = (await front("Slip")).shape.frame.header[0];
    const done = { label: "Done", of: "issues", take: "done" };
    await change("Slip", 0, [put("now", { items: [...now.items, done] })], { what: "How much is done" });
    const { html } = await see("/p/Slip");
    expect(partOf(html, 'data-region="header"')).toContain('class="cell tape" data-block="now"');
    expect(wordsOf(partOf(html, 'data-block="ask"'))).toMatch(
      /2 Steel .*About this screen Added by an agent How much is done It helps Keep Remove In progress/,
    );
    const off = async (project: string) =>
      toast((await see((await send(`/p/${project}/front/changes/1/remove`, { back: `/p/${project}` })).to)).html);
    expect(await off("Slip"), "that alone, and not the number beside it").toBe("Removed “Done” Undo");

    await page("Cove", "Sand");
    await change("Cove", 0, [{ look: { sign: "map", colour: "sky" } }], { what: "A map as its sign" });
    expect(read((await see("/p/Cove")).html, "centre")).toMatch(
      /^About this screen Added by an agent A map as its sign .*Keep Remove Sand/,
    );
    expect(await off("Cove")).toBe("Removed “sign and colour” Undo");
    expect((await front("Cove")).shape.look).toBeUndefined();
  });

  it("is there once in narrow windows, also when it is a list of pages, which stand under the page there", async () => {
    await page("Cay", "Palms");
    await change("Cay", 0, [guides], { what: "The guides at the left" });
    const { html } = await see("/p/Cay");
    const ids = (which: string) =>
      below(html, which).flatMap((part) => [...part.matchAll(/data-block="(\w+)"/g)].map(([, id]) => id));
    expect(ids("below")).toEqual(["guides"]);
    expect(ids("of-left")).toEqual(["pages"]);
  });

  it("is said in the centre too when its pane is folded, and in narrow windows, which have no left one", async () => {
    await page("Berth", "Bollards");
    await change("Berth", 0, [guides], { what: "The guides at the left", why: "They look for them" });
    const { html } = await see("/p/Berth");
    const [marked] = below(html);
    expect(marked).toMatch(/^<section class="block is-list tape" data-block="guides"/);
    expect(wordsOf(marked!)).toMatch(/Guides 1 Bollards .*They look for them Keep Remove$/);

    const folding = { ...owner, cookie: `${owner.cookie}; ${foldedCookie("Berth")}=left:1` };
    const folded = (await see("/p/Berth", folding)).html;
    expect(read(folded, "centre")).toMatch(
      /^About this screen Added by an agent The guides at the left They look for them Keep Remove Bollards/,
    );
    expect(folded.match(/Added by an agent/g)).toHaveLength(1);
  });

  it("is said under a block for questions as well while there is none", async () => {
    await page("Jetty", "Ropes");
    await change("Jetty", 0, [put("asked", { show: "ask" }, { in: "left" })]);
    expect(read((await see("/p/Jetty")).html, "left")).toMatch(
      /Ropes Nothing waits for your answer\. Added by an agent It helps Keep Remove$/,
    );
  });

  it("is new until they have seen it on three days, and only what is drawn is seen", async () => {
    await page("Mole", "Stones");
    await change("Mole", 0, [guides]);
    const seen = async () =>
      (await all<object>(env.DB, sql`select mark, seen, seen_on from front_changes where project = 'Mole'`))[0];
    const looking = await sessionCookie({ userId: owner.userId });
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
    for (const [path, who] of [
      ["", looking],
      ["", guest],
      ["/pages", owner],
      ["?plain", owner],
      ["?arrange=1", owner],
      ["?look=0", owner],
    ] as const)
      await see(`/p/Mole${path}`, who);
    expect(await seen()).toEqual({ mark: "new", seen: 0, seen_on: null });

    // The day is the reader's: a clock that is 14 hours ahead can have the next one already, one 12 hours behind the last.
    const day = (ahead: number) => new Date(Date.now() + ahead * 36e5).toISOString().slice(0, 10);
    for (const hours of [-12, -12, 14]) {
      const { cookie } = owner;
      await see("/p/Mole", { ...owner, cookie: `${cookie}; ahead=${hours * 60}` });
      expect(await seen()).toMatchObject({ seen_on: day(hours) });
    }
    expect(await seen()).toMatchObject({ mark: "new", seen: 2 });
    await env.DB.prepare("update front_changes set seen_on = '2026-01-01' where project = 'Mole'").run();
    await see("/p/Mole?panel=ask");
    expect(await seen()).toMatchObject({ mark: "kept" });
  });
});

describe("an idea that waits", () => {
  const wait = (n: number, steps: FrontStep[], more: object = {}) =>
    change("Harbor", n, steps, { what: "The question at the right", why: "The work is what they look for", ...more });

  it("is offered with its reason under the questions, and shown beside the front as it is", async () => {
    expect(await wait(0, [put("ask", {}, { in: "right" })])).toMatchObject({ change: 1, became: "waits" });
    const offered = "An agent proposes The question at the right The work is what they look for Preview No, thanks";
    const { html } = await see("/p/Harbor");
    expect(read(html, "centre")).toContain(offered);
    const asking = read((await see("/p/Harbor?panel=ask")).html, "panel");
    expect(asking, "after the field, for which one opens the panel").toContain(`makes it so. ${offered}`);
    expect(html).toContain('href="/p/Harbor?idea=1"');
    expect(blocks(html, "right")).toEqual([]);

    const idea = (await see("/p/Harbor?idea=1&open=HAR-1&panel=ask")).html;
    expect(blocks(idea, "right"), "one thing at a time").toEqual(["ask"]);
    expect(blocks(idea, "centre")).toEqual(["work", "next"]);
    expect(partOf(idea, 'data-region="right"')).toContain('class="block is-ask tape"');
    expect(bar(idea)).toBe(
      "An agent proposes The question at the right The work is what they look for Moved: Waiting for you → Right At this width, blocks at the right stand below the centre. Now Proposal No, thanks Use it",
    );
    const now = (await see("/p/Harbor?idea=1&side=now")).html;
    expect(blocks(now, "centre")).toEqual(["ask", "work", "next"]);
    expect(partOf(now, 'data-region="centre"')).toContain('class="block is-ask tape"');
  });

  it("stands in place of the line that nothing waits", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Lantern", key: "LAN" });
    await issue("Lantern", "Fill the lamps", { state: "in_progress" });
    await change("Lantern", 0, [{ take_out: "next" }], { what: "Without what comes next" });
    expect(read((await see("/p/Lantern")).html, "centre")).toMatch(
      /^About this screen An agent proposes Without what comes next It helps Preview No, thanks In progress 1 Fill the lamps/,
    );
  });

  it("is turned down at once, with a word for the agent afterwards, waits again when that was a slip, and is used", async () => {
    const deed = (name: string, more: object = {}) =>
      send(`/p/Harbor/front/changes/1/${name}`, { back: "/p/Harbor", ...more });
    const line = async (to: string) => toast((await see(to)).html);
    expect(await deed("explain", { answer: "Too early" }), "it waits still").toMatchObject({ status: 409 });
    const { to: turnedDown } = await deed("refuse");
    expect(turnedDown).toBe(`/p/Harbor?${did("refused.1")}`);
    expect(await line(turnedDown!)).toBe("Turned down Say why Undo");
    expect((await front("Harbor")).history[0].answer).toBe(undefined);
    const past = (await see("/p/Harbor?panel=past")).html;
    expect(past, "whoever thinks again finds it in the history").toMatch(
      /action="\/p\/Harbor\/front\/changes\/1\/reopen"[\s\S]*?name="back" value="\/p\/Harbor\?idea=1"[\s\S]*?Look at it again/,
    );
    const { to: explained } = await deed("explain", { answer: " I like it above " });
    expect(await line(explained!)).toBe("The next agent will read why Undo");
    expect((await front("Harbor")).history[0]).toMatchObject({ state: "turned_down", answer: "I like it above" });
    expect((await deed("reopen")).to).toBe(`/p/Harbor?${did("undone")}`);
    expect((await front("Harbor")).history[0]).toMatchObject({ state: "waits" });
    expect((await see("/p/Harbor?panel=past")).html).not.toContain("Look at it again");

    const yes = await send("/p/Harbor/front/changes/1/accept", { back: "/p/Harbor" });
    expect(yes.to).toBe(`/p/Harbor?${did("changed.1")}`);
    expect(blocks((await see("/p/Harbor")).html, "right")).toEqual(["ask"]);
    expect(await send("/p/Harbor/front/changes/1/accept"), "twice, as from another window").toMatchObject({
      status: 409,
      text: "This was decided already.",
    });
    await send("/p/Harbor/front/changes/1/undo", { back: "/p/Harbor" });
    expect(blocks((await see("/p/Harbor")).html, "centre")).toEqual(["ask", "work", "next"]);
  });

  it("shows at the rail, to the owner alone, until it is answered", async () => {
    await page("Weir", "Planks");
    await change("Weir", 0, [guides, { take_out: "steps" }]);
    const atRail = async (who = owner) => /<nav class="rail[\s\S]*?<\/nav>/.exec((await see("/", who)).html)![0];
    const idea = 'href="/p/Weir"><span class="tile"[^>]*>[^<]*</span><span class="label">Weir</span><span class="idea"';
    expect(await atRail()).toMatch(new RegExp(idea));
    expect(await atRail(guest)).not.toContain('class="idea"');
    await send("/p/Weir/front/changes/1/refuse");
    expect(await atRail()).not.toMatch(new RegExp(idea));
  });

  it("cannot wait again while another one does, and they are told that", async () => {
    await page("Shoal", "Sand");
    const titled = (title: string) => change("Shoal", 0, [put("page", { title })]);
    await titled("Now");
    await send("/p/Shoal/front/changes/1/refuse");
    const past = async () => (await see("/p/Shoal?panel=past")).html;
    expect(await past()).toContain("/changes/1/reopen");
    await titled("Today");
    expect(await past(), "nothing there offers it").not.toContain("/reopen");
    const reopen = async (lang: string) =>
      (await send("/p/Shoal/front/changes/1/reopen", {}, owner, { "accept-language": lang })).text;
    expect(await reopen("en")).toBe("Another idea waits. Answer that one first.");
    expect(await reopen("ja")).toBe("ほかの提案が返事を待っています。先にそちらへ返事をしてください。");
    await send("/p/Shoal/front/changes/2/refuse");
    await send("/p/Shoal/front/changes/1/reopen");
    expect(await reopen("en"), "from another window").toBe("The screen was changed in the meantime. Look at it again.");
  });

  it("has an address that leads on when it is decided: to what became of it, and to the front for everybody else", async () => {
    await page("Dyke", "Sluice");
    await issue("Dyke", "Close the sluice", { key: "DYK" });
    await change("Dyke", 0, [put("work", { title: "At work" })]);
    const looking = await sessionCookie({ userId: owner.userId });
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
    const { html } = await see("/p/Dyke?idea=1&open=DYK-1", looking);
    expect(html, "to whom it is not shown, as they cannot answer").toContain('aria-label="DYK-1"');

    await send("/p/Dyke/front/changes/1/refuse");
    const { to } = await see("/p/Dyke?idea=1&side=now");
    expect(to).toBe("/p/Dyke?panel=past");
    expect(read((await see(to!)).html, "panel")).toContain("Turned down");
    expect((await see("/p/Dyke?idea=1&open=DYK-1")).to).toBe("/p/Dyke?open=DYK-1");
    expect((await see("/p/Dyke?idea=1", guest)).to).toBe("/p/Dyke");
    expect((await see("/p/Dyke?idea=99")).to, "there never was one").toBe("/p/Dyke");
  });

  it("can only be turned down when it does not fit any more", async () => {
    await page("Basin", "Depths");
    const lists = (...ids: string[]) => ids.map((id) => put(id, { show: "list", of: "pages" }, { in: "right" }));
    await change("Basin", 0, lists("a"));
    expect(bar((await see("/p/Basin?idea=1")).html)).toContain("Use it");
    await change("Basin", 0, lists("b", "c", "d"), { asked: "Three lists" });
    const { html } = await see("/p/Basin?idea=1");
    expect(bar(html), "there is no room any more").toMatch(/this does not fit any more\. No, thanks$/);
    expect(blocks(html, "right")).toEqual(["b", "c", "d"]);
    expect(await send("/p/Basin/front/changes/1/accept")).toMatchObject({
      status: 409,
      text: "The screen has changed since, and this does not fit any more.",
    });
  });

  it("is not taken for an earlier screen", async () => {
    await page("Fjord", "Depths");
    await change("Fjord", 0, [guides], { asked: "The guides, please" });
    await change("Fjord", 1, [put("guides", { title: "How to" })]);
    const { status, html } = await see("/p/Fjord?look=2");
    expect(status, html).toBe(200);
    expect(read(html, "left")).toContain("Guides 1");
    expect(bar(html)).toBe("");
  });

  it("names all that it would change", async () => {
    await forWork("Wharf", "WHA");
    const facts = [
      { label: "Tide", text: "low" },
      { of: "pages", take: "count" },
    ];
    const steps = [
      put("work", { title: "At work" }),
      put("next", {}, { after: "ask" }),
      { take_out: "changed" },
      put("tide", { show: "facts", items: facts }, { in: "footer" }),
      { fold: ["left"] },
      { look: { sign: "map" } },
    ] as FrontStep[];
    await change("Wharf", 0, steps, { what: "Tidied up", why: "x" });
    expect(bar((await see("/p/Wharf?idea=1")).html)).toContain(
      "Changed: At work, sign and colour New: Tide / Pages Taken away: Recent pages Moved: At work Folded: Left At this width, blocks at the left are in the menu. At this width, folding a pane changes nothing.",
    );
    const ja = await see("/p/Wharf?idea=1", owner, { "accept-language": "ja" });
    expect(bar(ja.html)).toContain(
      "変更：At work、マークと色 追加：Tide・ページ 外す：最近のページ 移動：At work 折りたたむ：左",
    );
  });

  it("has all that it changes in sight, whatever is folded and however narrow the window", async () => {
    await page("Creek", "Reeds");
    const steps = [guides, put("notes", { show: "list", of: "pages" }, { in: "right" })];
    await change("Creek", 0, [{ fold: ["left"] }], { asked: "Fold it" });
    await change("Creek", 1, steps);
    const folded = { ...owner, cookie: `${owner.cookie}; ${foldedCookie("Creek")}=right:1` };
    expect((await see("/p/Creek", folded)).html).toContain("folded-left");
    const { html } = await see("/p/Creek?idea=2", folded);
    expect(html).not.toMatch(/class="proj[^"]* folded-/);
    const [marked, others] = below(html);
    expect(marked, "the left pane is out of sight below 1000 px").toMatch(
      /^<section class="[^"]* tape" data-block="guides"/,
    );
    expect(marked, "and only what is other in it").not.toContain('data-block="pages"');
    expect(others).toContain('data-block="notes"');
    expect(bar(html)).toContain(
      "At this width, blocks at the left are in the menu. At this width, blocks at the right stand below the centre.",
    );
  });

  it("says where a pane is at this width also when it takes the last block from there, but not of choices", async () => {
    await forWork("Strand", "STR");
    const goal = put("goal", { show: "pick", of: "issues", field: "state" }, { in: "left" });
    for (const [n, step, says] of [
      [1, { take_out: "changed" }, true],
      [2, goal, false], // They stand above the lists there.
      [3, put("changed", {}, { in: "centre" }), true],
    ] as [number, FrontStep, boolean][]) {
      await change("Strand", 0, [step]);
      const said = bar((await see(`/p/Strand?idea=${n}`)).html);
      if (says) expect(said).toContain("At this width, blocks at the left are in the menu.");
      else expect(said).not.toContain("At this width");
      await send(`/p/Strand/front/changes/${n}/refuse`);
    }
  });

  it("begins in every region with the first block that is other, or that has come to where one was", async () => {
    await forWork("Spit", "SPI");
    await change("Spit", 0, [{ take_out: "work" }, put("changed", { title: "New pages" })]);
    const first = async (side: string) =>
      [...(await see(`/p/Spit?idea=1${side}`)).html.matchAll(/data-block="(\w+)" data-first/g)].map(([, id]) => id);
    // What stands at the left is in the centre too, for narrow windows.
    expect(await first("")).toEqual(["changed", "changed", "next"]);
    expect(await first("&side=now")).toEqual(["changed", "changed", "work"]);
  });
});

describe("a link to a place where the front does not lead yet", () => {
  const link = (address: string) =>
    put("more", { show: "facts", items: [{ label: "github.com", link: address }] }, { in: "footer" });

  it("is shown as it is, whatever an agent calls it", async () => {
    await page("Locks", "Gates");
    for (const [address, host] of [
      ["https://evil.example/github.com/login?next=%2F", "evil.example"],
      ["https://gіthub.com/login", "xn--gthub-n2e.com"], // With a letter that is Cyrillic.
    ] as const) {
      const { change: n } = await change("Locks", 0, [link(address)], { asked: "Link to github.com" });
      const words = `It adds a link to ${host}: ${new URL(address).href}`;
      const { html } = await see("/p/Locks");
      expect(read(html, "centre"), "in the offer").toContain(words);
      expect(bar((await see(`/p/Locks?idea=${n}`)).html)).toContain(words);
      await send(`/p/Locks/front/changes/${n}/refuse`);
      await env.DB.prepare("update front_changes set state = 'lapsed' where project = 'Locks'").run();
    }
  });

  it("is not said of an idea that only knew it from the front as it was", async () => {
    await page("Bight", "Depths");
    await change("Bight", 0, [link("https://bight.example/")], { asked: "Link to it" });
    await send("/p/Bight/front/changes/1/accept");
    await change("Bight", 1, [put("page", { title: "Now" })]);
    await send("/p/Bight/front/arrange", { base: "1", block: "more", to: "off" });
    expect(blocks((await see("/p/Bight")).html, "footer")).toEqual([]);
    for (const path of ["/p/Bight", "/p/Bight?idea=2"])
      expect((await see(path)).html, path).not.toContain("It adds a link");
  });
});
