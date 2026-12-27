/** A page on its own screen: what stands around it, who finds what there, what can be done, and what the site says of it. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { D1 } from "./support/d1.ts";
import { ORIGIN, publicLinkOf, publish, sessionCookie, signedFetch } from "./support/helpers.ts";
import {
  agent,
  begin,
  change,
  did,
  dock,
  guest,
  hiddenIn,
  issue,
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

type Who = typeof owner;
const JA = { "accept-language": "ja" };
/** May change the pages of Harbor and of Almanac. */
let editor: Who;
/** The owner in a browser that a link from their computer has signed in: it only looks. */
let looking: Who;

const text = async (title: string, more: object = {}, body = `# ${title}\n`): Promise<string> =>
  (await publish(agent, { "index.md": body }, { entry: "index.md", project: "Harbor", title, ...more })).body.id;
const about = async (id: string): Promise<any> => (await signedFetch(agent, "GET", `/api/v1/artifacts/${id}`)).json();
const say = async (id: string, body: string, who = owner, more: Record<string, string> = {}): Promise<string> =>
  (await send(`/a/${id}/comments`, { body, ...more }, who)).to.split("#c-")[1]!;

/** The panel beside the page. */
const panel = (html: string): string => partOf(html, 'data-region="panel"');
const toast = (html: string): string => partOf(html, 'class="toast"');
const stage = (html: string): string => /<div class="stage"([^>]*)>/.exec(html)?.[1] ?? "";
/** The buttons of the header. */
const tools = (html: string): string => wordsOf(partOf(html, '<div class="acts"').split("</header>")[0]!);
/** Where the forms of a part of the screen go, each once. */
const forms = (html: string): string[] =>
  [...new Set([...html.matchAll(/<form[^>]* action="([^"]*)"/g)].map(([, action]) => action!))].sort();
/** The lines that open, and whether they are open. */
const lines = (html: string): string[] =>
  [...html.matchAll(/<details class="opens" data-key="(\w+)"( open)?/g)].map(([, key, open]) =>
    open ? `[${key}]` : key!,
  );
const branch = (html: string): string[] =>
  [
    ...(html.split('data-block="branch"')[1] ?? "")
      .split("</nav>")[0]!
      .matchAll(/<span class="t">([\s\S]*?)<\/span><\/a>/g),
  ].map(([, inner]) => wordsOf(`>${inner}`));
/** Sends a form of the screen as it is drawn: the first one that has all of these in it. */
async function press(html: string, more: Record<string, string>, ...marks: string[]) {
  const form = html.split("<form").find((one) => marks.every((mark) => one.split("</form>")[0]!.includes(mark)));
  const action = /action="([^"]+)"/.exec(form ?? "")?.[1];
  if (!action) throw new Error(`There is no form with ${marks.join(" and ")}.`);
  return send(action, { ...hiddenIn(`<form${form}`, action), ...more });
}

let [home, plans, voyage, tides] = ["", "", "", ""];
beforeAll(async () => {
  await begin();
  [editor, looking] = [await sessionCookie("viewer"), await sessionCookie({ userId: owner.userId })];
  home = await text("The harbour", { labels: ["home"] });
  plans = await text("Plans", { parent: home });
  tides = await text("Table of the tides", { parent: plans });
  voyage = await text(
    "Plan of the voyage",
    { parent: plans, labels: ["sea"], links: [tides] },
    "# Plan of the voyage\n\nWe leave on Tuesday.\n",
  );
  await text("Letters", { parent: home, links: [voyage] });
  await issue("Harbor", "Ask for the tides", { key: "HAR", links: [{ url: `${ORIGIN}/a/${voyage}` }] });
  // A project of pages alone has all of them at the left.
  await page("Almanac", "The almanac", { labels: ["home"] });
  const member = env.DB.prepare("insert into space_members (space, user_id, role) values (?, ?, 'editor')");
  await env.DB.batch([
    env.DB.prepare("insert or ignore into spaces (name, access, created_at) values ('Almanac', 'all', '2026')"),
    member.bind("Harbor", editor.userId),
    member.bind("Almanac", editor.userId),
    env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf),
    env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id),
  ]);
});

describe("the screen of a page", () => {
  it("has the page in the centre, the way to it above, and nothing beside it until one asks", async () => {
    const { html } = await see(`/a/${voyage}`);
    expect(html).toContain("<title>Plan of the voyage – Harbor – ");
    expect(wordsOf(partOf(html, 'class="trail"').split("</nav>")[0]!)).toBe("Pages Plans Plan of the voyage");
    expect(linkTo(html, "Pages")).toBe("/p/Harbor/pages");
    expect(linkTo(html, "Plans")).toBe(`/a/${plans}`);
    expect(tools(html)).toBe("Edit Comments");
    expect(dock(html)).toEqual(["Home", "Menu", "Comments", "Edit", "This page"]);
    expect(html).toContain('<main class="pane centre filled"');
    expect(stage(html)).toContain(`data-page="${voyage}" data-title="Plan of the voyage"`);
    expect(stage(html)).toContain('data-version="1" data-by="Your agent (laptop)" data-fill data-say');
    expect(panel(html)).toBe("");
    // The button at the place of a right pane brings up what is known of the page.
    expect(html).toMatch(
      new RegExp(`href="/a/${voyage}\\?about=1" data-panel aria-label="This page" aria-expanded="false"`),
    );
    // Whoever comes from the search is told the words once: no address on the screen takes them along.
    const found = (await see(`/a/${voyage}?find=the+voyage`)).html;
    expect(stage(found)).toContain('data-find="the voyage"');
    expect(found).not.toMatch(/href="[^"]*find=/);
    expect(stage(html)).not.toContain("data-find");
  });

  it("has the pages on the way to it and around it at the left, where that says nothing of pages yet", async () => {
    const { html } = await see(`/a/${voyage}`);
    expect(branch(html)).toEqual(["The harbour", "Plans", "Table of the tides", "Plan of the voyage", "Letters"]);
    // Only the page itself is marked there, and none of the others.
    expect(html.split('data-block="branch"')[1]!.match(/aria-current="true"/g)).toHaveLength(1);
    expect(branch((await see(`/a/${home}`)).html)).toEqual(["The harbour", "Plans", "Letters"]);
    const alone = await page("Almanac", "January");
    const book = (await see(`/a/${alone}`)).html;
    expect(book).not.toContain('data-block="branch"');
    expect(read(book, "left")).toContain("January");
    expect(partOf(book, 'data-region="left"')).toMatch(new RegExp(`href="/a/${alone}"[^>]* aria-current="true"`));
  });

  it("has the blocks of the project at the left also where it is the only page", async () => {
    const only = await page("Lantern", "The lantern");
    await issue("Lantern", "Light it", { key: "LAN" });
    await change(
      "Lantern",
      0,
      [{ put: { id: "facts", show: "list", of: "pages", title: "All that shines" }, in: "left" }],
      { asked: "Do that" },
    );
    const { html } = await see(`/a/${only}`);
    expect(branch(html)).toEqual([]);
    expect(read(html, "left")).toContain("All that shines");
  });

  it("opens beside it what the address asks for, also with the words of older addresses", async () => {
    const at = async (query: string) => (await see(`/a/${voyage}?${query}`)).html;
    for (const [query, tab] of [
      ["comments=1", "Comments"],
      ["about=1", "Details"],
      ["versions=1", "Versions 1"],
      ["labels=1", "Details"],
      ["new=1", "Details"],
    ] as const) {
      const beside = panel(await at(query));
      expect(beside, query).toMatch(/aria-label="This page"/);
      const open = /<a href="[^"]*" aria-current="true">([\s\S]*?)<\/a>/.exec(beside)?.[1] ?? "";
      expect(wordsOf(`>${open}`), query).toBe(tab);
      // To close it, and to go to another part of it, leaves all else of the address as it is.
      expect(linkTo(beside, "Versions"), query).toBe(`/a/${voyage}?versions=1`);
      expect(beside).toContain(`<a class="tool" href="/a/${voyage}" data-close`);
    }
    for (const line of ["access", "share", "move"])
      expect(lines(panel(await at(`${line}=1`)))).toEqual(
        ["access", "share", "move", "papers"].map((one) => (one === line ? `[${one}]` : one)),
      );
    expect(lines(panel(await at("about=1")))).toEqual(["access", "share", "move", "papers"]);
  });

  it("says what is known of it, and what it belongs together with", async () => {
    const { html } = await see(`/a/${voyage}?about=1`);
    const words = wordsOf(panel(html));
    expect(words).toMatch(
      /^This page Plan of the voyage Comments Details Versions 1 Created \d+:\d+ · Your agent \(laptop\) Labels sea /,
    );
    expect(words).toContain(
      "Issues Ask for the tides HAR-1 Linked from Letters Links to Table of the tides New page under this one Move",
    );
    expect(linkTo(panel(html), "Ask for the tides")).toBe("/issues/HAR-1");
    expect(linkTo(panel(html), "New page under this one")).toBe(`/new?project=Harbor&parent=${voyage}`);
    // Of a page that was changed it says both when that was and when it was made.
    const changed = await text("Changed once");
    await publish(agent, { "index.md": "# Twice\n" }, { id: changed, entry: "index.md", title: "Changed once" });
    expect(wordsOf(panel((await see(`/a/${changed}?about=1`)).html))).toMatch(
      /Updated \d+:\d+ · Your agent \(laptop\) Created \d+:\d+ · Your agent \(laptop\) Labels None/,
    );
  });

  it("speaks the reader's language", async () => {
    const { html } = await see(`/a/${voyage}?about=1`, owner, JA);
    expect(html).toContain('<html lang="ja"');
    expect(tools(html)).toBe("編集 コメント");
    expect(wordsOf(panel(html))).toMatch(
      /^このページ Plan of the voyage コメント 情報 版 1 作成 \d+:\d+ · エージェント（laptop） ラベル sea /,
    );
    for (const words of [
      "見られる人 プロジェクトと同じ",
      "公開リンク なし",
      "課題 Ask for the tides",
      "ここへのリンク",
      "ゴミ箱に入れる",
    ])
      expect(wordsOf(panel(html))).toContain(words);
  });

  it("names nothing twice, and each label is that of a field", async () => {
    for (const query of ["", "?comments=1", "?about=1", "?access=1", "?share=1", "?move=1", "?versions=1"]) {
      const { html } = await see(`/a/${voyage}${query}`);
      const ids = [...html.matchAll(/<[^>]+ id="([^"]+)"/g)].map(([, id]) => id!);
      expect(
        ids.filter((id, i) => ids.indexOf(id) !== i),
        query,
      ).toEqual([]);
      for (const [, label] of html.matchAll(/<label for="([^"]+)"/g)) expect(ids, query).toContain(label);
    }
  });

  // Who asks, then the page, then its project and at the same time what stands beside it, then all that these name.
  it("asks the database at most five times", async (t) => {
    for (const query of ["", "?comments=1", "?about=1", "?versions=1"]) {
      const calls = t.mock.method(D1.prototype, "batch");
      await see(`/a/${voyage}${query}`);
      const reads = calls.mock.calls.filter(({ arguments: [all] }) =>
        all.some(({ sql }) => /^\s*(select|with)/i.test(sql)),
      );
      calls.mock.restore();
      expect(reads.length, query).toBeLessThanOrEqual(5);
    }
  });

  it("is not there for whoever may not see the page, nor for a version that there never was", async () => {
    const hidden = await page("Harbor", "Hidden");
    await send(`/a/${hidden}/access`, { restriction: "view" });
    for (const [path, who] of [
      [`/a/${hidden}`, guest],
      [`/a/${hidden}?about=1`, editor],
      [`/a/${hidden}/v/1`, guest],
      [`/a/${hidden}/pulse`, guest],
      [`/a/${voyage}/v/2`, owner],
      ["/a/0123456789abcdef", owner],
    ] as const)
      expect((await see(path, who)).status, path).toBe(404);
    expect((await see(`/a/${hidden}`)).status).toBe(200);
    expect(tools((await see(`/a/${hidden}`)).html)).toBe("Limited Edit Comments");
  });
});

describe("who finds what beside a page", () => {
  const beside = async (who: Who, query = "about=1") => (await see(`/a/${voyage}?${query}`, who)).html;
  const to = (...deeds: string[]) => deeds.map((deed) => `/a/${voyage}/${deed}`);

  it("the owner: everything", async () => {
    expect(forms(panel(await beside(owner)))).toEqual(
      [...to("access", "labels", "order", "parent", "project", "share", "trash"), "/watch"].sort(),
    );
    expect(forms(panel(await beside(owner, "comments=1")))).toEqual(to("comments"));
  });

  it("the owner, at the public link: how many pages it links to that a reader of the link cannot open", async () => {
    const about = async (id: string, headers = {}) =>
      wordsOf(partOf(panel((await see(`/a/${id}?share=1`, owner, headers)).html), 'data-key="share"'));
    const closed = "1 page that this one links to stays closed to whoever has only the link.";
    expect(await about(voyage)).toContain(closed);
    expect(await about(voyage, { "accept-language": "ja" })).toContain(
      "ここからリンクしている1ページは、公開リンクだけの人には開けません。",
    );
    expect(await about(tides)).not.toContain("stays closed");
    // It still says so when the link is open, and counts what is in the trash no more.
    await send(`/a/${voyage}/share`);
    expect(await about(voyage)).toContain(closed);
    const old = await text("Old pier");
    const far = await text("Far shore", { links: [tides, old, voyage] });
    expect(await about(far)).toContain("3 pages that this one links to stay closed to whoever has only the link.");
    await send(`/a/${old}/trash`);
    expect(await about(far)).toContain("2 pages that this one links to stay closed");
    await send(`/a/${voyage}/share/off`);
  });

  it("an editor: all but the public link, the way to another project, and the trash", async () => {
    const html = await beside(editor);
    expect(forms(panel(html))).toEqual([...to("access", "labels", "order", "parent"), "/watch"].sort());
    expect(lines(panel(html))).toEqual(["access", "move", "papers"]);
    expect(tools(html)).toBe("Edit Comments");
  });

  it("whoever only reads: who sees it, if that is limited, and that they can be told what changes", async () => {
    const html = await beside(guest);
    expect(forms(panel(html))).toEqual(["/watch"]);
    expect(lines(panel(html))).toEqual(["papers"]);
    expect(tools(html)).toBe("Comments");
    expect(dock(html)).toEqual(["Home", "Menu", "Pages", "Comments", "This page"]);
    expect(stage(html)).toContain("data-say");
    expect(stage(html)).not.toContain("data-fill");
    expect(wordsOf(panel(html))).toContain("Labels sea");
    expect(wordsOf(panel(html))).not.toContain("Who sees it");
    expect(html).not.toContain("/new?");
    // They write comments, and settle the threads that they began.
    expect(forms(panel(await beside(guest, "comments=1")))).toEqual(to("comments"));
    const limited = await page("Harbor", "Only some change it");
    await send(`/a/${limited}/access`, { restriction: "edit" });
    const { html: theirs } = await see(`/a/${limited}?about=1`, guest);
    expect(wordsOf(panel(theirs))).toContain("Who sees it Only some can edit");
    expect(tools(theirs)).toBe("Limited Comments");
  });

  it("a browser that only looks: nothing to change, and the way to sign in where one would write", async () => {
    const html = await beside(looking);
    expect(forms(panel(html))).toEqual([]);
    expect(tools(html)).toBe("Comments");
    expect(stage(html)).not.toMatch(/data-fill|data-say/);
    const talk = panel(await beside(looking, "comments=1"));
    expect(forms(talk)).toEqual([]);
    expect(talk).not.toContain("data-names");
    expect(linkTo(talk, "Sign in to write")).toBe(`/auth/login?next=${encodeURIComponent(`/a/${voyage}?comments=1`)}`);
  });
});

describe("what was done with a page", () => {
  it("is said with the way to undo it: under another page", async () => {
    const id = await text("Moves about", { parent: plans });
    const moved = await press((await see(`/a/${id}?move=1`)).html, { parent: home }, 'id="move-under"');
    expect(moved.to).toBe(`/a/${id}?move=1&${did(`moved.${plans}`)}`);
    expect((await about(id)).parent).toBe(home);
    const { html } = await see(moved.to);
    expect(wordsOf(toast(html))).toBe("Moved Undo");
    expect(wordsOf(toast((await see(moved.to, owner, JA)).html))).toBe("移しました 元に戻す");
    // Only whoever did it is told, and nobody who has only been given the address.
    expect(toast((await see(moved.to, editor)).html)).toBe("");
    const undone = await press(toast(html), {}, "<button>");
    expect(undone.to).toBe(`/a/${id}?move=1&${did("undone")}`);
    expect((await about(id)).parent).toBe(plans);
    expect(wordsOf(toast((await see(undone.to)).html))).toBe("Undone");
  });

  it("is said with the way to undo it: from the top of its project, and back there", async () => {
    const id = await text("Once at the top");
    expect((await send(`/a/${id}/parent`, { parent: "" })).status).toBe(303);
    const moved = await press((await see(`/a/${id}?move=1`)).html, { parent: plans }, 'id="move-under"');
    expect(moved.to).toBe(`/a/${id}?move=1&${did("moved.-")}`);
    await press(toast((await see(moved.to)).html), {}, "<button>");
    expect((await about(id)).parent).toBe(null);
  });

  it("is said with the way to undo it: a thread that is settled", async () => {
    const id = await text("Settles");
    const thread = await say(id, "Is this right?");
    const { html } = await see(`/a/${id}?comments=1`);
    expect(wordsOf(panel(html))).toMatch(/^This page Settles Comments 1 .*You \d+:\d+ .*Is this right\? .*Settle$/);
    const settled = await press(html, {}, "/resolve");
    expect(settled.to).toBe(`/a/${id}?comments=1&${did(`resolved.${thread}`)}`);
    const after = (await see(settled.to)).html;
    expect(wordsOf(toast(after))).toBe("Settled Undo");
    expect(wordsOf(panel(after))).toMatch(/1 settled You .*Open again$/);
    expect(tools(after)).toBe("Edit Comments");
    expect(wordsOf(toast((await see((await press(toast(after), {}, "/resolve")).to)).html))).toBe("Undone");
    expect(tools((await see(`/a/${id}`)).html)).toBe("Edit Comments 1");
  });

  it("is said in the list of its project when it goes to the trash, and brings it back from there", async () => {
    const id = await text("Not wanted", { parent: plans });
    const gone = await press((await see(`/a/${id}?about=1`)).html, {}, "/trash");
    expect(gone.to).toBe(`/p/Harbor/pages?${did(`trashed.${id}`)}`);
    expect((await see(`/a/${id}`)).status).toBe(404);
    const list = (await see(gone.to)).html;
    expect(wordsOf(toast(list))).toContain("Undo");
    const back = await press(toast(list), {}, "/restore");
    expect(back.to).toBe(`/p/Harbor/pages?${did("undone")}`);
    expect((await see(`/a/${id}`)).status).toBe(200);
  });

  it("says at its own address that it is in the trash, to whoever can bring it back, and comes back from there", async () => {
    const id = await text("Thrown out", { parent: plans });
    await send(`/a/${id}/trash`);
    for (const address of [`/a/${id}`, `/a/${id}/v/1`, `/a/${id}?about=1`]) {
      const gone = await see(address);
      expect(gone.status).toBe(404);
      // Around it is the project that it was in, with the way to all of its pages.
      expect(read(gone.html, "centre")).toMatch(
        /^“Thrown out” is in the trash Deleted \S+( \S+)* · 30 days left Bring it back$/,
      );
      expect(wordsOf(partOf(gone.html, 'class="trail"').split("</nav>")[0]!)).toBe("Pages Thrown out");
      expect(gone.html).toContain('href="/p/Harbor/pages"');
      expect(forms(partOf(gone.html, 'data-region="centre"'))).toEqual([`/settings/trash/pages/${id}/restore`]);
    }
    expect(read((await see(`/a/${id}`, owner, JA)).html, "centre")).toMatch(
      /^「Thrown out」はゴミ箱にあります 削除 \S+( \S+)* · あと30日 元に戻す$/,
    );
    // Nobody else hears of it: neither who may change the pages of the project, nor the owner where they only look.
    for (const who of [editor, looking, guest]) {
      const closed = await see(`/a/${id}`, who);
      expect(closed.status).toBe(404);
      expect(closed.html).toBe("There is no such page. It may be in the trash, or not open to you.");
    }

    const back = await press((await see(`/a/${id}`)).html, {}, "/restore");
    expect(back.to).toBe(`/a/${id}?${did("back")}`);
    const again = await see(back.to);
    expect(again.status).toBe(200);
    expect(wordsOf(toast(again.html))).toBe("The page is back");
    expect(stage(again.html)).toContain(`data-page="${id}"`);
  });

  it("says so as well to whoever comes to where it was written in, and to nobody else", async () => {
    const id = await text("Given up", { parent: plans });
    await send(`/a/${id}/trash`);
    // Forward leads there, after Cancel in a page that was just begun.
    const gone = await see(`/a/${id}/edit`);
    expect(gone.status).toBe(404);
    expect(read(gone.html, "centre")).toMatch(/^“Given up” is in the trash .* Bring it back$/);
    for (const who of [editor, looking, guest])
      expect((await see(`/a/${id}/edit`, who)).html).not.toContain("Given up");
    // It comes back as the page, and can be written in from there.
    expect((await press(gone.html, {}, "/restore")).to).toBe(`/a/${id}?${did("back")}`);
    expect((await see(`/a/${id}/edit`)).status).toBe(200);
  });

  it("says so in the frame of the site when its project is not there any more, or it was in none", async () => {
    const [last, alone] = [await page("Skerry", "The only one"), await page(null, "Loose leaf")];
    for (const id of [last, alone]) {
      await send(`/a/${id}/trash`);
      const gone = await see(`/a/${id}`);
      expect(gone.status).toBe(404);
      expect(read(gone.html, "centre")).toMatch(/ is in the trash Deleted .* Bring it back$/);
      expect((await press(gone.html, {}, "/restore")).to).toBe(`/a/${id}?${did("back")}`);
      expect((await see(`/a/${id}`)).status).toBe(200);
      await send(`/a/${id}/trash`);
    }
    // The line above it names the project that the page was in, which leads nowhere now. Only a page that was in none
    // is said to have none.
    const line = async (id: string) =>
      wordsOf(partOf((await see(`/a/${id}`)).html, '<div class="line"').split("</nav>")[0]!);
    expect(await line(last)).toBe("Skerry The only one");
    expect((await see(`/a/${last}`)).html).not.toContain('class="name"');
    expect(await line(alone)).toBe("No project Loose leaf");
  });

  it("is said, and nothing more, where nothing brings it back or a button beside the page does", async () => {
    const id = await text("Shared");
    const sent = async (query: string, more: Record<string, string>, ...marks: string[]) =>
      wordsOf(toast((await see((await press((await see(`/a/${id}?${query}`)).html, more, ...marks)).to)).html));
    expect(await sent("share=1", {}, `"/a/${id}/share"`)).toBe("The link is open");
    const link = await publicLinkOf(id, owner);
    const { html } = await see(`/a/${id}?share=1`);
    expect(tools(html)).toBe("On the web Edit Comments");
    expect(wordsOf(panel(html))).toContain("Public link 30 days left");
    expect(await sent("share=1", {}, `"/a/${id}/share"`)).toBe("The link is open for longer");
    expect(await sent("share=1", {}, "/share/reset")).toBe("There is a new link. The old one does not open any more");
    expect(await publicLinkOf(id, owner)).not.toBe(link);
    expect(await sent("share=1", {}, "/share/off")).toBe("The link is closed");
    expect(await sent("about=1", {}, '"/watch"')).toBe("You will be told what changes");
    expect((await see(`/a/${id}?about=1`)).html).toMatch(/role="switch" aria-checked="true"/);
    expect(await sent("about=1", {}, '"/watch"')).toBe("You will not be told any more");
    expect(await sent("about=1", { labels: "rope" }, "/labels")).toBe("Labels are saved");
    expect((await about(id)).labels).toEqual(["rope"]);
  });

  it("is said at the top when an agent has let the page talk to other sites", async () => {
    const id = await page("Harbor", "Live tides", { allow_connect: ["api.example.com"] });
    const { html } = await see(`/a/${id}`);
    expect(linkTo(html, "Outside contacts")).toBe(`/a/${id}?about=1`);
    expect(wordsOf(panel((await see(`/a/${id}?about=1`)).html))).toContain("Connects to api.example.com");
    expect((await see(`/a/${await page("Harbor", "Still tides")}`)).html).not.toContain("Outside contacts");
  });

  it("is said for whom the page is limited to", async () => {
    const id = await text("Limited");
    const sent = async (more: Record<string, string>, ...marks: string[]) =>
      see((await press((await see(`/a/${id}?access=1`)).html, more, ...marks)).to);
    const closed = (await sent({ restriction: "view" }, 'name="restriction"')).html;
    expect(wordsOf(toast(closed))).toBe("Who sees it is saved");
    expect(wordsOf(panel(closed))).toContain("Who sees it Only some can see it");
    expect(wordsOf(panel(closed))).toMatch(/Who can see it (Viewer )+Add/);
    expect((await see(`/a/${id}`, editor)).status).toBe(404);
    const open = (await sent({ user: editor.userId }, `value="${editor.userId}"`)).html;
    expect(wordsOf(toast(open))).toBe("They are let in");
    expect((await see(`/a/${id}`, editor)).status).toBe(200);
    // What is under it is closed too, and says by which page.
    const below = await text("Below the limited one", { parent: id });
    const why = panel((await see(`/a/${below}?access=1`)).html);
    expect(wordsOf(why)).toContain("Who sees it By a page above it Limited by the pages above it: Limited");
    expect(linkTo(why, "Limited")).toBe(`/a/${id}?access=1`);
    const off = (await sent({}, `value="${editor.userId}"`, "/access/remove")).html;
    expect(wordsOf(toast(off))).toBe("They are taken off");
    expect((await see(`/a/${id}`, editor)).status).toBe(404);
  });
});

describe("a page as it was", () => {
  let id: string;
  beforeAll(async () => {
    id = await text("Rules", {}, "# Rules\n\nFirst.\n");
    for (const words of ["Second.", "Third."])
      await publish(agent, { "index.md": `# Rules\n\n${words}\n` }, { id, entry: "index.md", title: "Rules" });
  });

  it("is reached from the list of its versions, which leads to what each one changed", async () => {
    const { html } = await see(`/a/${id}?versions=1`);
    expect(wordsOf(panel(html))).toMatch(
      /Version 3 .* Changes latest Version 2 .* Changes Version 1 \S+ Your agent \(laptop\)$/,
    );
    expect(linkTo(panel(html), "Version 3")).toBe(`/a/${id}?versions=1`);
    expect(linkTo(panel(html), "Version 2")).toBe(`/a/${id}/v/2?versions=1`);
    expect(linkTo(panel(html), "Changes")).toBe(`/a/${id}/diff?from=2&to=3`);
  });

  it("says so at its lower edge, with the ways to the latest one, and is not edited", async () => {
    const { html } = await see(`/a/${id}/v/1`);
    const bar = partOf(html, 'class="mode"');
    expect(wordsOf(bar)).toMatch(
      /^Version 1 \d+:\d+ · Your agent \(laptop\) Changes Go back to this version Show the latest/,
    );
    expect(linkTo(bar, "Changes")).toBe(`/a/${id}/diff?from=1&to=3`);
    expect(linkTo(bar, "Show the latest")).toBe(`/a/${id}`);
    expect(html).not.toContain('class="dock"');
    expect(tools(html)).toBe("Comments");
    expect(stage(html)).toContain('data-version="1"');
    expect(stage(html)).not.toContain("data-fill");
    // What stands beside it stays open on the way.
    expect(linkTo((await see(`/a/${id}/v/1?versions=1`)).html, "Show the latest")).toBe(`/a/${id}?versions=1`);
    expect(wordsOf(partOf((await see(`/a/${id}/v/1`, guest)).html, 'class="mode"'))).toMatch(/Changes Show the latest/);
  });

  it("is the latest again by one button, and is shown at once to whoever pressed it", async () => {
    const again = await press((await see(`/a/${id}/v/1?versions=1`)).html, {}, "/versions");
    expect(again.to).toBe(`/a/${id}?versions=1&${did("restored.1")}`);
    const { html } = await see(again.to);
    expect(wordsOf(toast(html))).toBe("Version 1 is the latest again, as a new version");
    expect(stage(html)).toContain('data-version="4" data-by="You" data-asked');
    expect(stage((await see(again.to, editor)).html)).not.toContain("data-asked");
    expect((await send(`/a/${id}/versions`, { version: "2" }, guest)).status).toBe(403);
  });

  it("shows many versions in parts", async () => {
    const { results } = await env.DB.prepare("select * from versions where artifact_id = ? and version = 4")
      .bind(id)
      .all<Record<string, unknown>>();
    const columns = Object.keys(results[0]!);
    const rows = Array.from({ length: 70 }, (_, i) => ({ ...results[0]!, version: i + 5 }));
    await env.DB.batch([
      ...rows.map((row: Record<string, unknown>) =>
        env.DB.prepare(
          `insert into versions (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`,
        ).bind(...columns.map((name) => row[name])),
      ),
      env.DB.prepare("update artifacts set current_version = 74 where id = ?").bind(id),
    ]);
    const versions = (html: string) => [...panel(html).matchAll(/>Version (\d+)</g)].map(([, n]) => Number(n));
    const { html } = await see(`/a/${id}?versions=1`);
    expect(versions(html)).toEqual(Array.from({ length: 60 }, (_, i) => 74 - i));
    const next = linkTo(panel(html), "Older versions")!;
    expect(next).toBe(`/a/${id}?versions=1&before=15`);
    const rest = (await see(next)).html;
    expect(versions(rest)).toEqual(Array.from({ length: 14 }, (_, i) => 14 - i));
    expect(linkTo(panel(rest), "Older versions")).toBeUndefined();
  });
});

describe("a page that is in no project", () => {
  let [lone, under] = ["", ""];
  beforeAll(async () => {
    lone = await page(null, "Parts of the arm");
    under = await page(null, "Screws", { parent: lone });
  });

  it("stands beside the others that are in none", async () => {
    const { html } = await see(`/a/${under}?about=1`);
    expect(html).toContain("<title>Screws – ");
    expect(wordsOf(partOf(html, 'class="trail"').split("</nav>")[0]!)).toBe("Parts of the arm Screws");
    expect(linkTo(html, "No project")).toBe("/pages?project=");
    expect(branch(html)).toEqual(["Parts of the arm", "Screws"]);
    expect(wordsOf(panel(html))).toContain("Who sees it Everyone here");
    expect(dock(html)).toEqual(["Home", "Menu", "Comments", "Edit", "This page"]);
  });

  it("takes a new page under it, which is in no project either", async () => {
    const add = linkTo((await see(`/a/${lone}?about=1`)).html, "New page under this one")!;
    expect(add).toBe(`/new?parent=${lone}`);
    const { html } = await see(add);
    expect(html).toContain("<title>New page – ");
    const fields = partOf(html, 'data-region="centre"');
    expect(fields).toContain(`<option value="${lone}" selected>`);
    expect(wordsOf(fields)).toContain("At the top Parts of the arm");
    const made = await press(html, { title: "Motors", parent: lone, template: "blank" }, 'name="template"');
    const id = /^\/a\/(\w+)\/edit$/.exec(made.to)?.[1] ?? "";
    expect(await about(id)).toMatchObject({ title: "Motors", project: null, parent: lone });
    // Those who may not add any do not see the way to it either.
    expect((await see(`/a/${lone}?about=1`, editor)).html).not.toContain("/new?");
    expect((await see(add, editor)).status).toBe(403);
  });

  it("goes to a project with all that is under it, and leads there from then on", async () => {
    const moved = await press((await see(`/a/${lone}?move=1`)).html, { project: "Almanac" }, 'id="move-to"');
    expect(moved.to).toBe(`/a/${lone}?move=1&${did("moved")}`);
    const { html } = await see(moved.to);
    expect(html).toContain("<title>Parts of the arm – Almanac – ");
    expect(wordsOf(toast(html))).toBe("Moved");
    expect((await about(under)).project).toBe("Almanac");
  });
});

describe("a page that stays open", () => {
  const pulse = (html: string): { now: string; at: string } => ({
    now: /data-pulse="([^"]*)"/.exec(html)![1]!,
    at: /data-pulse-at="([^"]*)"/.exec(html)![1]!,
  });
  const next = async (at: string, who = owner): Promise<string> => JSON.parse((await see(at, who)).html).pulse;

  it("hears of a new version, a comment, and a change of its project", async () => {
    const id = await text("Stays open");
    const { now, at } = pulse((await see(`/a/${id}`)).html);
    expect(at).toBe(`/a/${id}/pulse?project=Harbor`);
    expect(await next(at)).toBe(now);
    const heard = [now];
    for (const happens of [
      () => say(id, "Look at this"),
      () => publish(agent, { "index.md": "# New\n" }, { id, entry: "index.md", title: "Stays open" }),
      () => page("Harbor", "Another one"),
    ]) {
      await happens();
      heard.push(await next(at));
    }
    expect(new Set(heard).size).toBe(heard.length);
    // To look at it answers what one was told of it. After that there is nothing new until something happens.
    const after = pulse((await see(`/a/${id}`)).html).now;
    expect(await next(at)).toBe(after);
  });

  it("hears of the whole site where it is in no project", async () => {
    const id = await page(null, "On its own");
    const { now, at } = pulse((await see(`/a/${id}`)).html);
    expect(at).toBe(`/a/${id}/pulse`);
    expect(await next(at)).toBe(now);
    await say(id, "Look at this one");
    expect(await next(at)).not.toBe(now);
  });

  it("asks whoever is signed out to sign in, and tells nobody else of a page that has gone", async () => {
    const id = await text("Goes away");
    const { at } = pulse((await see(`/a/${id}`)).html);
    expect(await see(at, { ...owner, cookie: "" })).toMatchObject({ status: 302 });
    await send(`/a/${id}/trash`);
    expect((await see(at)).status).toBe(404);
  });
});
