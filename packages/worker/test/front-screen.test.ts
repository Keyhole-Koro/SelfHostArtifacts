import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { D1 } from "./support/d1.ts";
import {
  browserGet,
  browserPost,
  createDevice,
  ORIGIN,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
} from "./support/helpers.ts";
import { env } from "./support/runtime.ts";

type Session = Awaited<ReturnType<typeof sessionCookie>>;
let agent: TestDevice;
let owner: Session;
let guest: Session;

const json = async (method: string, path: string, body: object) => {
  const res = await signedJson(agent, method, path, body);
  const answer = (await res.json()) as any;
  if (!res.ok) throw new Error(JSON.stringify(answer));
  return answer;
};
const issue = async (project: string, title: string, more: object = {}): Promise<string> =>
  (await json("POST", "/api/v1/issues", { project, title, ...more })).issue.key;
const page = async (project: string, title: string, more: object = {}): Promise<string> =>
  (await publish(agent, { "index.html": `<h1>${title}</h1>` }, { project, title, ...more })).body.id;
/** Changes the front as an agent. With `asked` it counts at once, without it is an idea. */
const change = (project: string, base: number, steps: FrontStep[], more: object = {}) =>
  json("POST", "/api/v1/fronts", { project, base, steps, what: "Changes the front", ...more });
const front = async (project: string) =>
  (await signedFetch(agent, "GET", `/api/v1/fronts?project=${project}`)).json() as any;

const see = async (path: string, who: Session = owner) => {
  const res = await browserGet(encodeURI(path), who.cookie);
  return { status: res.status, to: res.headers.get("location"), html: await res.text() };
};
/** Sends a form as the owner, and gives where it leads. */
const send = async (path: string, form: Record<string, string> = {}, who: Session = owner) => {
  const res = await browserPost(encodeURI(path), who.cookie, { csrf: who.csrf, ...form });
  return { status: res.status, to: decodeURIComponent(res.headers.get("location") ?? ""), text: await res.text() };
};

/** What stands in a region, as somebody reads it. */
const read = (html: string, region: string): string => wordsOf(partOf(html, `data-region="${region}"`));
/** What follows a mark, up to the next region. What stands at the right is under the centre too, for narrow windows. */
const partOf = (html: string, mark: string): string =>
  html.split(mark)[1]?.split(/data-region=|class="below"|class="shade"/)[0] ?? "";
const wordsOf = (html: string): string =>
  html
    .replace(/^[^>]*>/, "")
    .replace(/<(svg|textarea|pre)[\s\S]*?<\/\1>/g, "")
    .replace(/<[^>]*(>|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
/** The blocks of a region by their ids. */
const blocks = (html: string, region: string): string[] =>
  [...partOf(html, `data-region="${region}"`).matchAll(/data-block="([^"]+)"/g)].map(([, id]) => id!);
const guides: FrontStep = { put: { id: "guides", show: "list", of: "pages", title: "Guides" }, in: "left" };

beforeAll(async () => {
  agent = await createDevice("laptop");
  [owner, guest] = [await sessionCookie("root"), await sessionCookie("viewer")];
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
    expect(read(html, "left")).toContain("Top Issues 3 Pages 1");
    expect(read(html, "centre")).toMatch(
      /Waiting for you 1 Which rope\? HAR-3 Hemp or steel\? Hemp Steel .*In progress 1 Repair/,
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

  it("shows an issue beside the blocks, and marks its row", async () => {
    const { html } = await see("/p/Harbor?open=HAR-1");
    expect(read(html, "right")).toMatch(/In progress HAR-1 .*Repair the crane/);
    expect(partOf(html, 'data-region="centre"')).toMatch(
      /<a class="row[^"]*" href="[^"]*open=HAR-1"[^>]* aria-current="true"/,
    );
    expect(read((await see("/p/Harbor?open=HAR-99")).html, "right")).toContain("not in this project any more");
    expect((await see("/p/Harbor?open=%27")).status).toBe(200);
  });

  it("says how the first thing comes into a project without any", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Empty", key: "EMP" });
    expect(read((await see("/p/Empty")).html, "centre")).toContain("Nothing here yet");
  });

  it("speaks the language of the browser", async () => {
    const res = await fetchAs("/p/Harbor", { "accept-language": "ja,en;q=0.5" });
    expect(res).toContain('<html lang="ja"');
    expect(read(res, "centre")).toContain("判断待ち 1");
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

const fetchAs = async (path: string, headers: Record<string, string>): Promise<string> => {
  const { SELF } = await import("./support/runtime.ts");
  return (await SELF.fetch(ORIGIN + path, { headers: { cookie: owner.cookie, ...headers } })).text();
};

describe("what an agent did by itself", () => {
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
      to: "/p/Pier?did=kept",
    });
    const kept = (await see("/p/Pier?did=kept")).html;
    expect(kept).not.toContain("tape");
    expect(wordsOf(partOf(kept, 'class="toast"'))).toBe("It stays");
  });

  it("goes away with one press, wherever it was moved to since, and comes back with another", async () => {
    await env.DB.prepare(
      "update front_changes set created_at = '2026-01-01T00:00:00.000Z' where project = 'Pier'",
    ).run();
    await change("Pier", 1, [{ put: { id: "more", show: "list", of: "pages" }, in: "left" }], { what: "More pages" });
    await send("/p/Pier/front/arrange", { base: "2", block: "more", to: "centre", back: "/p/Pier" });
    expect(blocks((await see("/p/Pier")).html, "centre")).toEqual(["page", "more"]);
    const { to } = await send("/p/Pier/front/changes/2/remove", { back: "/p/Pier" });
    expect(to).toBe("/p/Pier?did=took.4");
    expect(blocks((await see("/p/Pier")).html, "centre")).toEqual(["page"]);

    const undo = partOf((await see(to)).html, 'class="toast"');
    expect(undo).toContain('action="/p/Pier/front/changes/4/undo"');
    expect((await send("/p/Pier/front/changes/4/undo", { back: "/p/Pier" })).to).toBe("/p/Pier?did=undone");
    expect(blocks((await see("/p/Pier")).html, "centre")).toEqual(["page", "more"]);
  });
});

describe("an idea that waits", () => {
  const wait = (n: number, steps: FrontStep[], more: object = {}) =>
    change("Harbor", n, steps, { what: "The question at the right", why: "The work is what they look for", ...more });

  it("is offered under the questions, and beside the front as it is", async () => {
    expect(await wait(0, [{ put: { id: "ask" }, in: "right" }])).toMatchObject({ change: 1, became: "waits" });
    const { html } = await see("/p/Harbor");
    expect(read(html, "centre")).toContain("An agent proposes The question at the right Preview No, thanks");
    expect(html).toContain('href="/p/Harbor?idea=1"');
    expect(blocks(html, "right")).toEqual([]);

    const idea = (await see("/p/Harbor?idea=1&open=HAR-1&panel=ask")).html;
    expect(blocks(idea, "right"), "one thing at a time").toEqual(["ask"]);
    expect(blocks(idea, "centre")).toEqual(["work", "next"]);
    expect(partOf(idea, 'data-region="right"')).toContain('class="block is-ask tape"');
    expect(wordsOf(partOf(idea, 'class="mode"'))).toMatch(
      /^The question at the right The work is what they look for Now Proposal No, thanks No, thanks Use it$/,
    );
    const now = (await see("/p/Harbor?idea=1&side=now")).html;
    expect(blocks(now, "centre")).toEqual(["ask", "work", "next"]);
    expect(partOf(now, 'data-region="centre"')).toContain('class="block is-ask tape"');
  });

  it("is turned down with a word for the agent, waits again when that was a slip, and is used", async () => {
    const no = await send("/p/Harbor/front/changes/1/refuse", { back: "/p/Harbor", answer: "I like it above" });
    expect(no.to).toBe("/p/Harbor?did=refused.1");
    expect((await front("Harbor")).history[0]).toMatchObject({ state: "turned_down", answer: "I like it above" });
    expect((await send("/p/Harbor/front/changes/1/reopen", { back: "/p/Harbor" })).to).toBe("/p/Harbor?did=undone");
    expect((await front("Harbor")).history[0]).toMatchObject({ state: "waits" });

    const yes = await send("/p/Harbor/front/changes/1/accept", { back: "/p/Harbor" });
    expect(yes.to).toBe("/p/Harbor?did=changed.1");
    expect(blocks((await see("/p/Harbor")).html, "right")).toEqual(["ask"]);
    expect(await send("/p/Harbor/front/changes/1/accept"), "twice, as from another window").toMatchObject({
      status: 409,
      text: "This was decided already.",
    });
    await send("/p/Harbor/front/changes/1/undo", { back: "/p/Harbor" });
    expect(blocks((await see("/p/Harbor")).html, "centre")).toEqual(["ask", "work", "next"]);
  });

  it("can only be turned down when the front has changed under it", async () => {
    await wait(2, [{ put: { id: "work", title: "Now" } }]);
    await change("Harbor", 2, [{ put: { id: "work", title: "At work" } }], { asked: "Call it that" });
    const { html } = await see("/p/Harbor?idea=3");
    expect(wordsOf(partOf(html, 'class="mode"'))).toMatch(/this does not fit any more\. No, thanks No, thanks$/);
    expect(await send("/p/Harbor/front/changes/3/accept")).toMatchObject({ status: 409 });
    await send("/p/Harbor/front/changes/3/refuse", { back: "/p/Harbor" });
  });
});

describe("the panel", () => {
  it("takes words for the next agent, and gives them back", async () => {
    const examples = (await see("/p/Harbor?panel=ask")).html;
    expect(examples).toContain('href="/p/Harbor?panel=ask&amp;say=Put+the+latest+pages+on+the+right"');
    expect((await see("/p/Harbor?panel=ask&say=Less+of+it</textarea>")).html).toContain("Less of it&lt;/textarea&gt;");

    const back = "/p/Harbor?panel=ask";
    expect((await send("/p/Harbor/front/wishes", { back, text: " Show less " })).to).toBe(`${back}&did=wished`);
    const { wishes } = await front("Harbor");
    expect(wishes).toMatchObject([{ text: "Show less" }]);
    expect(read((await see(back)).html, "panel")).toMatch(/Waiting for an agent Show less \d+:\d\d Take away/);
    expect((await send("/p/Harbor/front/wishes", { back, text: " " })).status).toBe(400);
    await send(`/p/Pier/front/wishes/${wishes[0].wish}/delete`);
    expect((await front("Harbor")).wishes, "it belongs to its project").toHaveLength(1);
    await send(`/p/Harbor/front/wishes/${wishes[0].wish}/delete`, { back });
    expect((await front("Harbor")).wishes).toEqual([]);
  });

  it("has every earlier front, to look at and to go back to", async () => {
    const past = read((await see("/p/Harbor?panel=past")).html, "panel");
    expect(past).toContain("“Call it that”");
    expect(past).toContain("Taken back: The question at the right");
    expect(past).toMatch(/The first screen$/);

    const first = (await see("/p/Harbor?look=0")).html;
    expect(wordsOf(partOf(first, 'class="mode"'))).toMatch(/^The first screen .* Close Go back to it$/);
    const then = (await see("/p/Harbor?look=1")).html;
    expect(blocks(then, "right")).toEqual(["ask"]);
    expect((await see("/p/Harbor?look=3")).html, "what was turned down never was").not.toContain('class="mode"');

    expect((await send("/p/Harbor/front/changes/1/return", { back: "/p/Harbor" })).to).toBe("/p/Harbor?did=returned.5");
    expect(blocks((await see("/p/Harbor")).html, "right")).toEqual(["ask"]);
    expect((await front("Harbor")).history[0].what).toBe("Back to “The question at the right”");
    expect((await send("/p/Harbor/front/changes/1/return", { back: "/p/Harbor" })).to, "it is like that already").toBe(
      "/p/Harbor?did=returned",
    );
    await send("/p/Harbor/front/changes/5/undo");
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
    expect(read(html, "right")).toBe("Right Place for a block");
    expect(partOf(html, 'data-region="centre"')).toMatch(
      /class="block is-ask chosen" data-block="ask" data-room="left centre right"/,
    );
    expect(partOf(html, 'data-region="centre"'), "nothing in it can be pressed").not.toMatch(
      /<div class="as-is"(?! inert)/,
    );
    expect(html).not.toContain('class="tabs"');
  });

  it("puts a block into another region, before or after others", async () => {
    expect((await move({ block: "ask", to: "right" })).to).toBe("/p/Yard?arrange=0&block=ask");
    expect([await at("centre"), await at("right")]).toEqual([["work", "next"], ["ask"]]);
    await move({ block: "next", to: "right", after: "" });
    expect(await at("right")).toEqual(["next", "ask"]);
    await move({ block: "next", to: "right", after: "ask" });
    expect(await at("right")).toEqual(["ask", "next"]);
    await move({ block: "next", by: "-1" });
    expect(await at("right")).toEqual(["next", "ask"]);
    const { newest } = (await env.DB.prepare("select newest from fronts where project = 'Yard'").first<any>())!;
    await move({ block: "next", by: "-1" });
    expect(
      await env.DB.prepare("select newest from fronts where project = 'Yard'").first("newest"),
      "it is first",
    ).toBe(newest);
  });

  it("takes one off, but never the last of the centre", async () => {
    expect((await move({ block: "next", off: "1" })).to).toBe("/p/Yard?arrange=0");
    expect(await at("right")).toEqual(["ask"]);
    const { html } = await see("/p/Yard?arrange=0&block=work");
    expect(html).toMatch(/name="off" value="1"[^>]* disabled/);
    expect(await move({ block: "work", off: "1" })).toMatchObject({ status: 400, text: "It does not fit there." });
    expect(await move({ block: "changed", to: "header" })).toMatchObject({ status: 400 });
    expect(await move({ block: "work" })).toMatchObject({ status: 400 });
  });

  it("is one line of the history, and all of it is taken back at once", async () => {
    const past = read((await see("/p/Yard?panel=past")).html, "panel");
    expect(past.match(/Arranged by hand/g)).toHaveLength(1);
    const bar = partOf((await see("/p/Yard?arrange=0")).html, 'class="mode"');
    expect(bar).toContain('action="/p/Yard/front/changes/0/return"');
    expect(bar).toContain('href="/p/Yard?did=arranged.0"');
    expect(partOf((await see("/p/Yard?did=arranged.0")).html, 'class="toast"')).toContain("/front/changes/0/return");
    await send("/p/Yard/front/changes/0/return");
    expect(await at("centre")).toEqual(["ask", "work", "next"]);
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

  it("leads back into its project, whatever it was told", async () => {
    for (const back of ["https://evil.example/p/Pier", "//evil.example", "/settings", "/p/Piers", "/p/Harbor", ""])
      expect((await send("/p/Pier/front/changes/1/keep", { back })).to, back).toBe("/p/Pier?did=kept");
    expect((await send("/p/Pier/front/changes/1/keep", { back: "/p/Pier/issues?state=todo" })).to).toBe(
      "/p/Pier/issues?state=todo&did=kept",
    );
  });
});
