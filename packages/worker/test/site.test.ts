/** The lists over all projects, and where the addresses of earlier versions of the site lead now. */
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { D1 } from "./support/d1.ts";
import {
  begin,
  chips,
  did,
  guest,
  hiddenIn,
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
/** The ways from one list to the others, with their numbers. */
const places = async (path: string, who = owner) =>
  wordsOf((await see(path, who)).html.split('class="tabs"')[1]!.split("</nav>")[0]!);

beforeAll(begin);

describe("the lists of a site in which there is nothing", () => {
  it("say how the first thing comes there, and have no way to issues before there are some", async () => {
    expect(wordsOf(await centre("/issues"))).toMatch(/^Issues No project has issues yet\. An agent files the first/);
    expect(wordsOf(await centre("/pages"))).toMatch(/^Pages There are no pages yet\. Tell an agent/);
    expect(wordsOf(await centre("/pages", guest)), "who has no agent here").toMatch(/There are none yet\.$/);
    expect(await places("/pages")).toBe("Pages 0 Activity");
  });
});

describe("the lists over all projects", () => {
  beforeAll(async () => {
    await issue("Harbor", "Repair the crane", { key: "HAR", state: "in_progress", labels: ["Gear"] });
    await issue("Harbor", "Which rope?", { decision: "Hemp or steel?", choices: ["Hemp", "Steel"], state: "todo" });
    await issue("Harbor", "Count the boats", { state: "done", labels: ["Gear"] });
    await json("POST", "/api/v1/issues/milestones", { project: "Harbor", name: "Summer" });
    await issue("Pier", "Paint the rail", { key: "PIE", state: "todo", milestone: undefined });
    await issue("Vault", "Change the lock", { key: "VAU", state: "in_progress", labels: ["Keys"] });
    await page("Harbor", "Map", { labels: ["coast"] });
    await page("Vault", "Where the keys are", { labels: ["secret"] });
    await page(null, "A loose leaf");
    await env.DB.prepare("update spaces set access = 'members' where name = 'Vault'").run();
  });

  it("have the open issues of all projects by state, each with its project", async () => {
    const html = await centre("/issues");
    expect(listed(html)).toEqual([
      "# In progress 2",
      "Change the lock",
      "Repair the crane",
      "# Not begun 2",
      "Paint the rail",
      "Which rope?",
    ]);
    expect(wordsOf(html)).toContain("Repair the crane Harbor HAR-1 Gear");
    expect(wordsOf(html)).toContain("Which rope? Harbor HAR-2 Waiting for you");
    expect(chips(html)).toEqual(["[Open 4]", "Waiting for you 1", "In progress 2", "Not begun 2", "Done 1"]);
    expect((await see("/issues")).html).toContain("<title>Issues – ");
    expect(await places("/issues")).toBe("Issues 4 Pages 3 Activity");
  });

  it("have all pages, the latest first, and those in no project by themselves", async () => {
    const html = await centre("/pages");
    expect(listed(html)).toEqual(["A loose leaf", "Where the keys are", "Map"]);
    expect(wordsOf(html)).toMatch(/Map Harbor coast/);
    expect(html, "there is one order for all of them").not.toContain("Reading order");

    const loose = await centre("/pages?project=");
    expect(listed(loose)).toEqual(["A loose leaf"]);
    expect(chips(loose)).toEqual(["[Without a project]"]);
    expect(linkTo(loose, "Without a project")).toBe("/pages");
    expect(linkTo(await centre("/pages?project=&q=whale"), "Show all"), "it stays when words are taken off").toBe(
      "/pages?project=",
    );
  });

  it("are narrowed by labels, states and words, but not by milestones, which belong to one project", async () => {
    const all = await centre("/issues");
    const menu = partOf(all, 'class="pop"').split("</details>")[0]!;
    expect(wordsOf(menu)).toBe("Label All Gear 1 Keys 1");
    const gear = await centre(linkTo(menu, "Gear")!);
    expect(listed(gear)).toEqual(["# In progress 1", "Repair the crane"]);
    expect(chips(gear)).toEqual(["[Gear]", "[Open 1]", "In progress 1", "Done 1"]);
    expect(listed(await centre("/issues?q=the&issues.state=done"))).toEqual(["Count the boats"]);
    expect(listed(await centre("/pages?q=MAP"))).toEqual(["Map"]);
    expect(linkTo(await centre("/issues?q=whale"), "Show all")).toBe("/issues");
  });

  it("let the owner answer what waits, and say what was done", async () => {
    const path = "/issues?issues.waiting=true";
    expect(wordsOf(await centre(path))).toMatch(/Which rope\? Harbor HAR-2 Hemp or steel\? 1 Hemp 2 Steel/);
    for (const secret of ["Hemp", "Waiting for you"]) {
      expect((await see("/issues", guest)).html).not.toContain(secret);
      expect((await see(path, guest)).html).not.toContain(secret);
    }
    const beside = (await see("/issues?open=HAR-2")).html;
    expect(read(beside, "right")).toMatch(/Which rope\? HAR-2 .*1 Hemp 2 Steel/);
    const answer = await send("/issues/HAR-2/comments", {
      ...hiddenIn(beside, "/issues/HAR-2/comments"),
      choice: "Steel",
    });
    expect(answer.to).toMatch(new RegExp(`^/issues\\?open=HAR-2&${did("answered.HAR-2")}\\.\\w+$`));
    expect(wordsOf(partOf((await see(answer.to)).html, 'class="toast"'))).toContain("HAR-2 is answered: “Steel” Undo");
  });

  it("change the state of an issue beside the list, and back again", async () => {
    const { html } = await see("/issues?open=PIE-1");
    expect(wordsOf(read(html, "right")), "of which project it is").toContain("Project Pier");
    expect(partOf(html, 'data-region="right"'), "in the colour of that").toMatch(/<section [^>]*style="--h:\d+"/);
    const menu = partOf(html, 'class="menu stands"').split("</details>")[0]!;
    const [, back] = /name="back" value="([^"]*)"/.exec(menu)!;
    const moved = await send("/issues/PIE-1", { state: "in_review", back: back!.replaceAll("&amp;", "&") });
    expect(moved.to).toBe(`/issues?open=PIE-1&${did("moved.PIE-1.todo.in_review")}`);
    const line = partOf((await see(moved.to)).html, 'class="toast"');
    expect(wordsOf(line)).toContain("PIE-1 is now in “In review” Undo");
    const undone = await send("/issues/PIE-1", { state: "todo", ...hiddenIn(line, "/issues/PIE-1") });
    expect(wordsOf(partOf((await see(undone.to)).html, 'class="toast"'))).toMatch(/^role="status"> Undone|^Undone/);
  });

  it("let nobody know of a project that is closed to them", async () => {
    for (const path of [
      "/issues",
      "/issues?q=lock",
      "/issues?open=VAU-1",
      "/issues?issues.label=Keys",
      "/pages",
      "/pages?q=keys",
      "/pages?pages.label=secret",
      "/activity",
    ]) {
      const { status, html } = await see(path, guest);
      expect(status, path).toBe(200);
      const shown = html.replace(/value="[^"]*"|aria-label="[^"]*"|href="[^"]*"|<title>[\s\S]*?<\/title>/g, "");
      for (const secret of ["Vault", "Change the lock", "Where the keys are"])
        expect(shown, `${path}: ${secret}`).not.toContain(secret);
    }
    expect(await places("/issues", guest)).toBe("Issues 3 Pages 2 Activity");
    expect(chips(await centre("/issues", guest))).toContain("In progress 1");
    expect(wordsOf(partOf(await centre("/issues", guest), 'class="pop"'))).not.toContain("Keys");
    expect(read((await see("/issues?open=VAU-1", guest)).html, "right")).toBe(
      read((await see("/issues?open=VAU-99")).html, "right"),
    );
  });

  it("ask who is not signed in to sign in, and the database at most three times", async (t) => {
    for (const path of ["/issues?open=HAR-1&q=crane", "/issues?issues.waiting=true", "/pages", "/activity"]) {
      expect(await see(path, { ...owner, cookie: "" })).toMatchObject({ status: 302 });
      const calls = t.mock.method(D1.prototype, "batch");
      await see(path);
      const reads = calls.mock.calls.filter(({ arguments: [all] }) =>
        all.some(({ sql }) => /^\s*(select|with)/i.test(sql)),
      );
      calls.mock.restore();
      expect(reads.length, path).toBeLessThanOrEqual(3);
    }
  });

  it("notice what is new while they stay open, but nobody notices what is closed to them", async () => {
    const pulse = async (who = owner): Promise<string> => JSON.parse((await see("/pulse", who)).html).pulse;
    for (const who of [owner, guest])
      expect((await see("/issues", who)).html).toContain(`data-pulse="${await pulse(who)}" data-pulse-at="/pulse"`);
    /** Who notices it. */
    const noticed = async (what: () => Promise<unknown>) => {
      const before = [await pulse(), await pulse(guest)];
      await new Promise((later) => setTimeout(later, 2)); // times have milliseconds
      await what();
      const after = [await pulse(), await pulse(guest)];
      return ["owner", "guest"].filter((_, k) => before[k] !== after[k]);
    };
    expect(await noticed(() => issue("Pier", "Sweep"))).toEqual(["owner", "guest"]);
    expect(await noticed(() => page(null, "Another leaf"))).toEqual(["owner", "guest"]);
    expect(await noticed(() => issue("Vault", "Oil the hinge"))).toEqual(["owner"]);
    expect(await noticed(() => page("Vault", "Plan of the vault"))).toEqual(["owner"]);
    expect(await noticed(async () => {})).toEqual([]);
  });
});

describe("an address of an earlier version", () => {
  it("leads to where that is now", async () => {
    for (const [then, now] of [
      ["/?all=1", "/pages"],
      ["/?project=Harbor", "/p/Harbor"],
      ["/?project=Old harbor", "/p/Old%20harbor"],
      ["/?project=", "/pages?project="],
      ["/?label=coast", "/pages?pages.label=coast"],
      ["/?label=coast&project=Harbor", "/p/Harbor/pages?pages.label=coast"],
      ["/issues?project=Harbor", "/p/Harbor/issues"],
      ["/issues?project=Harbor&state=done&page=2", "/p/Harbor/issues?issues.state=done"],
      ["/issues?project=Harbor&state=deciding", "/p/Harbor/issues?issues.waiting=true"],
      ["/issues?waiting=true", "/issues?issues.waiting=true"],
      [
        "/issues?project=Harbor&label=Gear&milestone=Summer&q=crane",
        "/p/Harbor/issues?issues.label=Gear&issues.milestone=Summer&q=crane",
      ],
      ["/issues?project=Harbor&milestone=none", "/p/Harbor/issues"],
      ["/issues?view=board", "/issues?as=board"],
      ["/issues?view=board&project=Harbor&label=Gear&state=done", "/p/Harbor/issues?issues.label=Gear&as=board"],
      ["/pages?project=Harbor", "/p/Harbor"],
    ] as const)
      expect(await see(then), then).toMatchObject({ status: 302, to: now });
  });

  it("does not take a list as it is now for one of them", async () => {
    for (const path of ["/issues?q=crane", "/issues?issues.state=done", "/pages?pages.label=coast", "/"])
      expect((await see(path)).status, path).toBe(200);
  });
});
