/** Issues on a board: a column for each state, from which they are carried to the next one. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { sessionCookie } from "./support/helpers.ts";
import {
  begin,
  chips,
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

const HARBOR = "/p/Harbor/issues?as=board";
const centre = async (path: string, who = owner) => partOf((await see(path, who)).html, 'data-region="centre"');
/** The columns by their headings, with the issues in them. */
const board = (html: string): Record<string, string[]> =>
  Object.fromEntries(
    html
      .split('<section class="column"')
      .slice(1)
      .map((column) => {
        const [head, slips = ""] = column.split('class="slips"');
        const titles = [...slips.matchAll(/<span class="w"[^>]*>([^<]*)</g)].map(([, title]) => title!);
        return [wordsOf(partOf(head!, "<h3").split("</h3>")[0]!), titles];
      }),
  );
/** The keys of the issues that one may carry. */
const carried = (html: string): string[] => [...html.matchAll(/data-key="([^"]+)"/g)].map(([, key]) => key!).sort();

beforeAll(async () => {
  await begin();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  await json("POST", "/api/v1/issues/milestones", { project: "Harbor", name: "Summer", due: "2027-06-01" });
  const gear = { labels: ["Gear"] };
  await issue("Harbor", "Repair the crane", {
    ...gear,
    state: "in_progress",
    priority: "urgent",
    milestone: "Summer",
    body: "- [x] Sand\n- [ ] Paint",
  });
  await issue("Harbor", "Order paint", { state: "backlog" });
  await issue("Harbor", "Paint the pier", { state: "todo", priority: "high", blocked_by: ["HAR-2"] });
  await issue("Harbor", "Which rope?", { state: "todo", decision: "Hemp or steel?", choices: ["Hemp", "Steel"] });
  await issue("Harbor", "Count the boats", { ...gear, state: "done" });
  await issue("Harbor", "Sell the tug", { ...gear, state: "canceled" });
});

describe("the board of a project", () => {
  it("has the issues in a column for each state, but for what was given up", async () => {
    const html = await centre(HARBOR);
    expect(board(html)).toEqual({
      "Backlog 1": ["Order paint"],
      "Not begun 2": ["Paint the pier", "Which rope?"],
      "In progress 1": ["Repair the crane"],
      "In review": [],
      "Done 1": ["Count the boats"],
    });
    const words = wordsOf(html);
    expect(words, "what a row says, but for when it changed").toContain(
      "Repair the crane HAR-1 Urgent Summer Gear 1 of 2 In review",
    );
    expect(words).toContain(
      "Paint the pier HAR-3 High priority blocked by HAR-2 Which rope? HAR-4 Waiting for you In progress",
    );
    expect(linkTo(html, "Paint the pier"), "an issue opens beside it").toBe(`${HARBOR}&open=HAR-3`);
    const beside = (await see(`${HARBOR}&open=HAR-3`)).html;
    expect(partOf(beside, 'data-region="right"')).toContain("Paint the pier");
    expect(partOf(beside, 'data-region="centre"')).toMatch(/data-key="HAR-3"[^>]* aria-current="true"/);
  });

  it("is another way to see the list, and both are narrowed alike", async () => {
    const narrowed = "issues.label=Gear&q=the";
    const list = await centre(`/p/Harbor/issues?${narrowed}&issues.state=done&page=1`);
    expect(linkTo(list, "Board"), "it has all states").toBe(`/p/Harbor/issues?${narrowed}&as=board`);
    const html = await centre(linkTo(list, "Board")!);
    expect(board(html)).toMatchObject({ "In progress 1": ["Repair the crane"], "Done 1": ["Count the boats"] });
    expect(chips(html)).toEqual(["[Gear]"]);
    expect(linkTo(html, "List")).toBe(`/p/Harbor/issues?${narrowed}`);
    expect(html, "looking for something else stays on it").toMatch(/<input type="hidden" name="as" value="board"/);
    expect(board(await centre(`${HARBOR}&issues.milestone=Summer`))).toMatchObject({ "Not begun": [] });
    expect(board(await centre(`${HARBOR}&issues.state=done`)), "a state narrows nothing").toHaveProperty("Backlog 1");

    const nothing = await centre(`${HARBOR}&q=zeppelin`);
    expect(wordsOf(nothing)).toContain("List Board New issue Nothing fits. Show all");
    expect(linkTo(nothing, "Show all")).toBe(HARBOR);
  });

  it("is what a browser gets again in which it was chosen last, where the address names no other way", async () => {
    const remembers = (way: string) => ({ ...owner, cookie: `${owner.cookie}; issues.Harbor=${way}` });
    const isBoard = (html: string) => html.includes('class="board"');
    const onBoard = remembers("board");
    const plain = await centre("/p/Harbor/issues", onBoard);
    expect(isBoard(plain)).toBe(true);
    expect(linkTo(plain, "List"), "which has to be said then").toBe("/p/Harbor/issues?as=list");
    expect(linkTo(plain, "Board")).toBe(HARBOR);
    expect(isBoard(await centre("/p/Harbor/issues?issues.label=Gear&q=the", onBoard)), "narrowed too").toBe(true);

    const list = await centre("/p/Harbor/issues?as=list", onBoard);
    expect(isBoard(list)).toBe(false);
    expect(linkTo(list, "Open 4"), "whoever looks at the list stays in it").toBe("/p/Harbor/issues?as=list");
    expect(linkTo(list, "Not begun 2")).toBe("/p/Harbor/issues?as=list&issues.state=todo");
    // A board has all states and no questions: an address that names one of these means the list.
    for (const narrowed of ["issues.state=todo", "issues.waiting=true", "issues.state=done&page=1"]) {
      const html = await centre(`/p/Harbor/issues?${narrowed}`, onBoard);
      expect(isBoard(html), narrowed).toBe(false);
      expect(linkTo(html, "List"), narrowed).toBe(`/p/Harbor/issues?${narrowed.replace("&page=1", "")}&as=list`);
    }

    expect(isBoard(await centre("/p/Harbor/issues", remembers("list")))).toBe(false);
    expect(isBoard(await centre("/p/Harbor/issues", remembers("anything")))).toBe(false);
    expect(isBoard(await centre(HARBOR, remembers("list"))), "the address comes first").toBe(true);
    expect(linkTo(await centre(HARBOR, remembers("list")), "List")).toBe("/p/Harbor/issues");
    expect(isBoard(await centre("/p/Harbor/issues")), "and it is this project alone").toBe(false);
    expect(isBoard(await centre("/issues", onBoard)), "the issues of all projects are remembered by themselves").toBe(
      false,
    );
    expect(isBoard(await centre("/issues", { ...owner, cookie: `${owner.cookie}; issues.=board` }))).toBe(true);
    // What says which way a press chooses is for the script, which keeps it (ui/frame/ways.browser.ts).
    expect(plain).toMatch(/<a href="\/p\/Harbor\/issues\?as=list" data-remember="issues\.Harbor=list">List<\/a>/);
    expect(plain).toMatch(/data-remember="issues\.Harbor=board" aria-current="true">Board</);
  });

  it("has the first of what only grows, and leads to all of it", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Long", key: "LONG" });
    await env.DB.batch([
      env.DB.prepare(
        `insert into issues (id, project, number, title, body, state, author_name, created_at, updated_at, closed_at)
         with recursive n(k) as (select 1 union all select k + 1 from n where k < 165)
         select 'long' || k, 'Long', k, 'Plank ' || k, '', case when k <= 35 then 'backlog' else 'done' end, 'Sam',
           '2025-01-01T00:00:00.000Z', '2025-01-01T00:' || printf('%02d:%02d', k / 60, k % 60) || '.000Z',
           case when k > 35 then '2025-01-01T00:' || printf('%02d:%02d', k / 60, k % 60) || '.000Z' end from n`,
      ),
      env.DB.prepare("insert into issue_labels select id, 'Wood' from issues where project = 'Long'"),
    ]);
    const html = await centre("/p/Long/issues?as=board&issues.label=Wood");
    const those = board(html);
    expect(those["Backlog 35"]).toHaveLength(30);
    expect(those["Backlog 35"]![0]).toBe("Plank 35");
    expect(those["Done 100+"], "what was done last").toEqual(Array.from({ length: 10 }, (_, i) => `Plank ${165 - i}`));
    for (const words of ["Done 100+", "All 100+"])
      expect(linkTo(html, words), words).toBe("/p/Long/issues?issues.label=Wood&issues.state=done");
    expect(linkTo(html, "All 35")).toBe("/p/Long/issues?issues.label=Wood&issues.state=backlog");
  });
});

describe("carrying an issue on a board", () => {
  it("is a form that the script fills in, whose answer can be undone", async () => {
    const { html } = await see(`${HARBOR}&issues.label=Gear`);
    expect(carried(html)).toEqual(["HAR-1", "HAR-5"]);
    expect(html, "where it will stand among the others").toMatch(/data-key="HAR-1" data-rank="1"/);
    const { state, back } = hiddenIn(html, "/issues/");
    expect(state).toBe("");
    expect(back).toBe(`${HARBOR}&issues.label=Gear&${did("moved")}`);
    const moved = await send("/issues/HAR-1", { state: "in_review", back: `${back}.HAR-1.in_progress` });
    expect(moved.to).toBe(`${back}.HAR-1.in_progress.in_review`);

    const after = (await see(moved.to)).html;
    expect(board(after)).toMatchObject({ "In progress": [], "In review 1": ["Repair the crane"] });
    const line = partOf(after, 'class="toast"');
    expect(wordsOf(line)).toContain("HAR-1 is now in “In review” Undo");
    await send("/issues/HAR-1", hiddenIn(line, "/issues/HAR-1"));
    expect(board(await centre(HARBOR))).toHaveProperty("In progress 1");
  });

  it("is for who may change it, as is beginning a new one in a state", async () => {
    const mine = await centre(HARBOR);
    expect(mine).toContain('href="/issues/new?project=Harbor&amp;state=in_review" aria-label="New issue: In review"');
    expect(mine, "nobody begins what is done").not.toContain("project=Harbor&amp;state=done");

    const editor = await sessionCookie("viewer");
    await json("POST", "/api/v1/issues/trackers", { project: "Pier", key: "PIE" });
    await issue("Pier", "Lay planks", { state: "todo" });
    await env.DB.batch([
      env.DB.prepare("update spaces set access = 'members' where name = 'Pier'"),
      env.DB.prepare("insert into space_members (space, user_id, role) values ('Pier', ?, 'editor')").bind(
        editor.userId,
      ),
    ]);
    const all = await centre("/issues?as=board", editor);
    expect(board(all)["Not begun 3"], "all that they see").toEqual(["Paint the pier", "Lay planks", "Which rope?"]);
    expect(carried(all), "but these are theirs").toEqual(["PIE-1"]);

    const [theirs, looking] = [await centre(HARBOR, guest), await sessionCookie("root")];
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
    for (const html of [theirs, await centre(HARBOR, looking)]) {
      expect(board(html)).toHaveProperty("Not begun 2");
      expect(carried(html)).toEqual([]);
      expect(html).not.toMatch(/data-carried|New issue/);
    }
    expect(wordsOf(theirs), "nobody else hears of a question to the owner").not.toContain("Waiting for you");
  });
});

describe("the board of all projects", () => {
  it("has each issue with its project, and nothing that is closed to the reader", async () => {
    const html = await centre("/issues?as=board");
    expect(wordsOf(html)).toMatch(/Paint the pier Harbor HAR-3 High priority/);
    expect(wordsOf(html)).toMatch(/Lay planks Pier PIE-1/);
    expect(linkTo(html, "Pi Lay planks")).toBe("/issues?as=board&open=PIE-1");
    expect(wordsOf(await centre("/issues?as=board", guest))).not.toContain("Lay planks");
  });
});
