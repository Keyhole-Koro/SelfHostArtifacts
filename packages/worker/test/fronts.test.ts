import { FRONT_FIELDS, type FrontField, type FrontKind, type FrontStep, type Shape } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { loadConfig } from "../src/core/env.ts";
import { all, sql } from "../src/core/sql.ts";
import type { Actor, Work } from "../src/core/work.ts";
import { cleanup } from "../src/cron.ts";
import { fill, type Rows } from "../src/fronts/blocks/index.ts";
import { frontOf } from "../src/fronts/fronts.ts";
import { arrange, decide, goBackTo, takeBack } from "../src/fronts/owner.ts";
import { insertWish, readFront, seeMarked, visited } from "../src/fronts/store.ts";
import { createTestUser, signedFetch, signedJson } from "./support/helpers.ts";
import { agent, begin, issue, page } from "./support/project.ts";
import { env } from "./support/runtime.ts";

let owner: Actor;

beforeAll(async () => {
  await begin();
  owner = { type: "user", id: await createTestUser("root", "Mio"), name: "Mio", role: "root" };
});

// --- As an agent ---

const read = async (project: string) => {
  const res = await signedFetch(agent, "GET", `/api/v1/fronts?project=${encodeURIComponent(project)}`);
  return { status: res.status, body: (await res.json()) as any };
};
const change = async (project: string, body: object) => {
  const res = await signedJson(agent, "POST", "/api/v1/fronts", {
    project,
    base: 0,
    what: "Changes the front",
    ...body,
  });
  return { status: res.status, body: (await res.json()) as any };
};
/** Does it because the user asked. */
const asked = (project: string, base: number, steps: FrontStep[]) =>
  change(project, { base, steps, asked: "Do that, please" });
const refusal = async (answer: Promise<{ status: number; body: any }>) => {
  const { status, body } = await answer;
  return `${status} ${body.error?.message}`;
};

const startIssues = (project: string, key: string) =>
  signedJson(agent, "POST", "/api/v1/issues/trackers", { project, key });

// --- As the owner, or somebody invited ---

const workOf = (actor: Actor): Work =>
  ({
    db: env.DB,
    actor,
    config: { origin: "https://site.example" },
    request: { id: null, ip: null, userAgent: null },
  }) as unknown as Work;
const shapeOf = async (project: string) => (await frontOf(workOf(owner), project))!.shape;
const idsOf = async (project: string) => (await shapeOf(project)).frame.centre!.map((block) => block.id);

const put = (id: string, says: object, more: object = {}): FrontStep =>
  ({ put: { id, ...says }, ...more }) as FrontStep;
const guides = put("guides", { show: "list", of: "pages" }, { in: "centre" });

describe("the front that a project starts with", () => {
  it("is none while there is nothing", async () => {
    expect(await refusal(read("Empty"))).toBe(
      '404 There is nothing in the project "Empty" yet, so it has no front. Publish a page in it, or start its issues, first.',
    );
  });

  it("is for reading where there are only pages, and stays that when issues come", async () => {
    await page("Almanac", "Tides");
    const { body } = await read("Almanac");
    expect(body).toMatchObject({
      project: "Almanac",
      change: 0,
      standard: "read",
      now: { pages: 1, issues: 0, waiting: 0 },
    });
    expect(body.url).toMatch(/\/p\/Almanac$/);
    expect(body.shows).toEqual([
      "left.pages: 1 page",
      'centre.page: the page "Tides"',
      "footer.steps: the pages before and after",
    ]);
    await startIssues("Almanac", "ALM");
    await issue("Almanac", "Print it");
    expect((await read("Almanac")).body).toMatchObject({ standard: "read", now: { issues: 1 } });
  });

  it("is for working where there are open issues", async () => {
    await startIssues("Harbor", "HAR");
    await issue("Harbor", "Repair the crane", { state: "in_progress" });
    await issue("Harbor", "Paint the pier", { state: "todo" });
    await issue("Harbor", "Count the boats", { state: "done" });
    await issue("Harbor", "Which rope?", { decision: "Hemp or steel?", choices: ["Hemp", "Steel"] });
    await page("Harbor", "Map of the harbour");
    const { body } = await read("Harbor");
    expect(body.standard).toBe("work");
    expect(body.now).toEqual({ pages: 1, issues: 3, waiting: 1 });
    expect(body.shows).toEqual([
      "header.now: issues 1",
      "left.changed: 1 page",
      "centre.ask: 1 question that waits",
      "centre.work: 1 issue",
      "centre.next: 1 issue",
    ]);
    expect(body.guide).toContain("Most projects are fine with the front that the site gives");
  });

  it("is found under any spelling of the name", async () => {
    expect((await read("harbor")).body.project).toBe("Harbor");
  });
});

describe("an agent changes a front", () => {
  it("at once when the user asked for it, and hears in words what came of it", async () => {
    await page("Boats", "Fleet");
    const { status, body } = await change("Boats", {
      steps: [guides, put("page", { title: "Reading" }, { in: "centre", after: "guides" }), { fold: ["left"] }],
      asked: "Show the list of pages above",
      what: "The pages stand above",
      why: "They look for one more often than they read",
    });
    expect(status, JSON.stringify(body)).toBe(200);
    expect(body).toMatchObject({ change: 1, became: "counts" });
    expect(body.changed).toEqual([
      'centre: "guides" is new, a list of pages.',
      'centre: "page" says title "Reading".',
      "Folded at first: left.",
    ]);
    expect(body.shows).toContain("centre.guides: 1 page");
    const after = (await read("Boats")).body;
    expect(after).toMatchObject({ change: 1, at_last_change: { pages: 1, issues: 0, waiting: 0 } });
    expect(after.history).toMatchObject([
      {
        change: 1,
        state: "counts",
        what: "The pages stand above",
        asked: "Show the list of pages above",
        by: "laptop",
      },
    ]);
  });

  it("not when it is wrong: it hears what is, and nothing happens", async () => {
    const wrong = await asked("Boats", 1, [
      put("work", { show: "list", of: "issues", where: { milestone: "Lunch" }, sort: "state" }, { in: "centre" }),
    ]);
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toEqual({
      code: "bad_front",
      message:
        'centre.work: sort: There is no field "state". There are priority, opened and updated.\n' +
        'centre.work: where.milestone: There is no value "Lunch". There are none yet.',
    });
    expect(await refusal(asked("Boats", 1, [put("guides", {})]))).toContain("409 This changes nothing");
    expect(await refusal(asked("Boats", 9, [guides]))).toContain(
      "400 There is no change 9. The front of Boats is at change 1",
    );
    expect((await read("Boats")).body.change).toBe(1);
  });

  it("on what somebody else has changed since, unless both changed the same", async () => {
    await arrange(workOf(owner), "Boats", { base: 1, steps: () => [put("guides", { limit: 5 })], what: "By hand" });
    expect(await refusal(asked("Boats", 1, [put("guides", { title: "Guides" })]))).toContain(
      '409 Since you read this front, somebody else changed the block "guides" (change 2, by Mio: "By hand"). Read it again',
    );
    expect((await asked("Boats", 1, [put("page", { title: null })])).body).toMatchObject({
      change: 3,
      became: "counts",
    });
    expect((await shapeOf("Boats")).frame.centre).toMatchObject([{ id: "guides", limit: 5 }, { id: "page" }]);
  });

  it("only where its steps differ from what it had read, and only that is remembered", async () => {
    await page("Bridge", "Bolts");
    await asked("Bridge", 0, [guides, put("pages", { title: "All pages" })]);
    await arrange(workOf(owner), "Bridge", {
      base: 1,
      steps: () => [put("pages", {}, { in: "right" })],
      what: "By hand",
    });
    const { body } = await asked("Bridge", 1, [
      put("guides", { title: "Guides" }),
      put("pages", { title: "All pages" }, { in: "left", after: null }),
    ]);
    expect(body.changed).toEqual(['centre: "guides" says title "Guides".']);
    const [stored] = await all<{ steps: string }>(
      env.DB,
      sql`select steps from front_changes where project = 'Bridge' and n = 3`,
    );
    expect(JSON.parse(stored!.steps)).toEqual([put("guides", { title: "Guides" })]);
  });

  it("back again, but not what was changed since", async () => {
    const { body } = await change("Boats", { base: 3, undo: 1, asked: "As it was, please" });
    expect(body.changed).toEqual(["Folded at first: nothing."]);
    expect(body.stays, "what was changed again stays, unless it is as it was").toEqual(['the block "guides"']);
    expect((await read("Boats")).body.history[0]).toMatchObject({ change: 4, undoes: 1 });
    expect(await refusal(change("Boats", { base: 4, undo: 9 }))).toContain("400 There is no change 9");
  });

  it("not at all, and says so", async () => {
    const { body } = await change("Boats", { base: 4, what: "It is fine as it is", why: "One page needs no more" });
    expect(body).toMatchObject({ change: 5, became: "noted", changed: [] });
    expect((await read("Boats")).body).toMatchObject({
      change: 4,
      history: [{ change: 5, state: "looked" }, { change: 4 }, {}, {}, {}],
    });
  });

  it("as one of several at the same moment: each of them counts", async () => {
    await page("Rush", "Bell");
    const all = await Promise.all(
      ["a", "b", "c", "d"].map((id) => asked("Rush", 0, [put(id, { show: "list", of: "pages" }, { in: "right" })])),
    );
    const counted = all.filter(({ status }) => status === 200).length;
    expect((await shapeOf("Rush")).frame.right, JSON.stringify(all.map(({ body }) => body.error))).toHaveLength(3);
    expect(counted, "the fourth has no room").toBe(3);
  });
});

describe("an agent's own idea", () => {
  const next = put("next", { limit: 9 });

  it("stands there marked as new when it only adds something, until the owner has seen it on three days", async () => {
    await page("Pier", "Planks");
    expect((await change("Pier", { steps: [guides] })).body).toMatchObject({ became: "counts" });
    const mark = async () =>
      (await all<{ mark: string }>(env.DB, sql`select mark from front_changes where project = 'Pier' and n = 1`))[0]!
        .mark;
    for (const day of ["2027-01-01", "2027-01-01", "2027-01-02"]) await seeMarked(env.DB, "Pier", day);
    expect(await mark()).toBe("new");
    await seeMarked(env.DB, "Pier", "2027-01-03");
    expect(await mark()).toBe("kept");
  });

  it("goes away when the owner does not want it, and does not come again", async () => {
    await page("Dock", "Cranes");
    await change("Dock", { steps: [guides] });
    await takeBack(workOf(owner), "Dock", 1, { what: () => "Not wanted", unwanted: "I know them all" });
    expect(await idsOf("Dock")).toEqual(["page"]);
    expect(await refusal(change("Dock", { base: 2, steps: [guides] }))).toBe(
      '409 The user turned this down already (change 1): "I know them all". Leave it, unless they ask for it.',
    );
  });

  it("waits for the owner when it changes what they know, and one waits at a time", async () => {
    const { body } = await change("Harbor", { steps: [next, { take_out: "changed" }], why: "Nine fit" });
    expect(body).toMatchObject({ change: 1, became: "waits", because: "it is an idea of yours" });
    expect(await idsOf("Harbor"), "nothing has changed yet").toEqual(["ask", "work", "next"]);
    expect(await refusal(change("Harbor", { steps: [{ take_out: "work" }] }))).toContain(
      "409 Change 1 still waits for the user's answer",
    );

    await arrange(workOf(owner), "Harbor", {
      base: 0,
      steps: () => [put("work", {}, { after: "next" })],
      what: "By hand",
    });
    await decide(workOf(owner), "Harbor", 1, { yes: true, answer: null });
    const front = (await frontOf(workOf(owner), "Harbor"))!;
    expect(front.n).toBe(1);
    expect(front.shape.frame.left).toBeUndefined();
    expect(front.shape.frame.centre, "with what was changed while it waited").toMatchObject([
      { id: "ask" },
      { id: "next", limit: 9 },
      { id: "work" },
    ]);
    await expect(decide(workOf(owner), "Harbor", 1, { yes: true, answer: null })).rejects.toThrow(
      "does not wait for an answer any more",
    );
  });

  it("is not in force after a no, and an agent can take it back before", async () => {
    await change("Harbor", { base: 1, steps: [{ take_out: "work" }] });
    await decide(workOf(owner), "Harbor", 3, { yes: false, answer: "I need it" });
    expect(await refusal(change("Harbor", { base: 1, steps: [{ take_out: "work" }] }))).toContain('"I need it"');
    expect((await change("Harbor", { base: 1, steps: [put("ask", { limit: 1 })] })).body).toMatchObject({
      change: 4,
      became: "waits",
    });
    expect((await change("Harbor", { base: 1, undo: 4 })).body).toMatchObject({ change: 4, became: "noted" });
    await expect(decide(workOf(owner), "Harbor", 4, { yes: true, answer: null })).rejects.toThrow("does not wait");
  });

  it("does not fit any more when the owner has changed the same since", async () => {
    await page("Buoys", "Lights");
    await change("Buoys", { steps: [put("page", { title: "Light" })] });
    await arrange(workOf(owner), "Buoys", {
      base: 0,
      steps: () => [put("page", { title: "Lights" })],
      what: "By hand",
    });
    await expect(decide(workOf(owner), "Buoys", 1, { yes: true, answer: null })).rejects.toThrow(
      "does not fit any more",
    );
  });
});

describe("a link to somewhere new", () => {
  const link = (address: string) =>
    put("site", { show: "facts", items: [{ label: "Site", link: address }] }, { in: "footer" });

  it("waits for a yes even if the user asked for it; that host is known as long as a link to it stands", async () => {
    await page("Lights", "Lamps");
    const first = await asked("Lights", 0, [link("https://lights.example/a")]);
    expect(first.body).toMatchObject({
      became: "waits",
      because: "it leads to lights.example, where this front does not lead yet",
    });
    await decide(workOf(owner), "Lights", 1, { yes: true, answer: null });
    expect((await asked("Lights", 1, [link("https://lights.example/b")])).body).toMatchObject({ became: "counts" });
    const evil = await asked("Lights", 2, [link("https://lights.example.evil.example/a")]);
    expect(evil.body.became, "a host that only begins alike").toBe("waits");
    await decide(workOf(owner), "Lights", 3, { yes: false, answer: null });

    for (const n of [2, 1]) await takeBack(workOf(owner), "Lights", n, { what: () => "Not there" });
    expect((await asked("Lights", 5, [link("https://lights.example/a")])).body.became, "the owner took it away").toBe(
      "waits",
    );
  });
});

describe("a sentence that the owner leaves on the site", () => {
  it("waits for an agent, whose change it stands behind", async () => {
    await page("Ropes", "Knots");
    await insertWish(env.DB, "Ropes", "Show the knots first", new Date().toISOString());
    const [wish] = (await read("Ropes")).body.wishes;
    expect(wish.text).toBe("Show the knots first");
    const { body } = await change("Ropes", { steps: [guides, { take_out: "pages" }], wish: wish.wish });
    expect(body.became, "it was asked for").toBe("counts");
    const after = (await read("Ropes")).body;
    expect(after.wishes).toEqual([]);
    expect(after.history[0]).toMatchObject({ asked: "Show the knots first" });
    expect(await refusal(change("Ropes", { base: 1, steps: [{ fold: ["left"] }], wish: wish.wish }))).toContain(
      "404 No sentence",
    );
  });
});

describe("the owner", () => {
  it("goes back to an earlier front, and to the one that the site gave", async () => {
    await page("Sails", "Cloth");
    await asked("Sails", 0, [guides, { take_out: "steps" }]);
    const one = await shapeOf("Sails");
    await asked("Sails", 1, [{ take_out: "page" }, put("guides", { limit: 3 })]);
    await goBackTo(workOf(owner), "Sails", 1, () => "Back to the first one");
    expect(await shapeOf("Sails")).toEqual(one);
    await goBackTo(workOf(owner), "Sails", 0, () => "Back to the beginning");
    expect((await readFront(env.DB, "Sails")).n).toBe(4);
    expect(await idsOf("Sails")).toEqual(["page"]);
  });

  it("takes back all that was done since a change", async () => {
    const before = await shapeOf("Sails");
    await arrange(workOf(owner), "Sails", { base: 4, steps: () => [guides], what: "By hand" });
    await arrange(workOf(owner), "Sails", {
      base: 5,
      steps: () => [put("page", {}, { after: "guides" })],
      what: "By hand",
    });
    expect(await idsOf("Sails")).toEqual(["guides", "page"]);
    await goBackTo(workOf(owner), "Sails", 4, () => "Taken back");
    expect(await shapeOf("Sails")).toEqual(before);
  });
});

describe("what the blocks show", () => {
  const look = async (
    project: string,
    block: object,
    { as = owner, picked = {} }: { as?: Actor; picked?: object } = {},
  ) => {
    const shape = { v: 1, frame: { centre: [{ id: "one", ...block }] } } as Shape;
    return (await fill(shape, { reader: { db: env.DB, actor: as }, project, picked })).filled.get("one") as any[];
  };
  const titles = async (...args: Parameters<typeof look>) => (await look(...args)).map((row) => row.title);
  const work = { show: "list", of: "issues" };

  beforeAll(async () => {
    await startIssues("Quay", "QUA");
    for (const [name, due] of [
      ["Autumn", null],
      ["Summer", "2027-06-01"],
    ])
      await signedJson(agent, "POST", "/api/v1/issues/milestones", { project: "Quay", name, due });
    await issue("Quay", "Nets", { state: "todo", priority: "low", milestone: "Autumn", labels: ["Gear"] });
    await issue("Quay", "Hull", {
      state: "in_progress",
      priority: "urgent",
      milestone: "Summer",
      body: "- [x] Sand\n- [ ] Paint",
    });
    await issue("Quay", "Mast", { state: "in_review", milestone: "Summer", labels: ["Gear", "Wood"] });
    await issue("Quay", "Oars", { state: "done", milestone: "Summer" });
    await issue("Quay", "Raft", { state: "canceled", milestone: "Summer" });
  });

  it("are open issues unless a state is named, in the order in which they are taken up", async () => {
    expect(await titles("Quay", work)).toEqual(["Mast", "Hull", "Nets"]);
    expect(await titles("Quay", { ...work, where: { state: ["done", "canceled"] } })).toEqual(["Oars", "Raft"]);
    expect(await titles("Quay", { ...work, sort: "priority" })).toEqual(["Hull", "Nets", "Mast"]);
    expect(await titles("Quay", { ...work, sort: "-opened" })).toEqual(["Mast", "Hull", "Nets"]);
    expect(await titles("Quay", { ...work, group: "milestone" })).toEqual(["Mast", "Hull", "Nets"]);
    const [first] = await look("Quay", {
      ...work,
      limit: 1,
      fields: ["title", "boxes", "label", "milestone"],
      where: { priority: "urgent" },
    });
    expect(first).toEqual({
      id: "QUA-2",
      state: "in_progress",
      waiting: 0,
      title: "Hull",
      boxes: "[1,2]",
      label: "[]",
      milestone: "Summer",
      in_group: null,
      total: 1,
    });
    expect((await look("Quay", { ...work, limit: 1 }))[0].total, "how many there are in all").toBe(3);
  });

  it("are narrowed by what is picked, except the place where it is picked", async () => {
    const picked = { issues: { milestone: "Summer" } };
    expect(await titles("Quay", work, { picked })).toEqual(["Mast", "Hull"]);
    const goals = await look("Quay", { show: "pick", of: "issues", field: "milestone" }, { picked });
    expect(goals).toEqual([
      { value: "Summer", count: 2 },
      { value: "Autumn", count: 1 },
    ]);
    expect(await look("Quay", { show: "pick", of: "issues", field: "label" }, { picked })).toMatchObject([
      { value: "Gear", count: 1 },
      { value: "Wood", count: 1 },
    ]);
    const items = [
      { label: "Summer", of: "issues", take: "done" },
      { of: "issues", take: "count", where: { state: ["in_review"] } },
      { label: "Berths", text: "42" },
    ];
    const [facts] = (await look("Quay", { show: "facts", items }, { picked })) as Rows["facts"];
    expect(facts).toEqual({ 0: "[1,3]", 1: 1, 2: null });
  });

  it("can be any field that a front can name", async () => {
    await page("Quay", "Chart", { labels: ["guide"] });
    for (const [of, all] of Object.entries(FRONT_FIELDS) as [FrontKind, Record<string, FrontField>][]) {
      const fields = Object.keys(all);
      const [row] = await look("Quay", { show: "list", of, fields });
      for (const field of fields.filter((field) => field !== "key"))
        expect(row, `${of}.${field}`).toHaveProperty(field);
      for (const [field, { narrows, sorts, values }] of Object.entries(all)) {
        const name = `${of}.${field}`;
        if (sorts)
          for (const sort of [field, `-${field}`])
            expect((await look("Quay", { show: "list", of, sort })).length, name).toBeGreaterThan(0);
        if (narrows === "one")
          expect((await look("Quay", { show: "list", of, group: field })).length, name).toBeGreaterThan(0);
        if (narrows) {
          expect((await look("Quay", { show: "pick", of, field })).length, name).toBeGreaterThan(0);
          await look("Quay", { show: "list", of, where: { [field]: values?.[0] ?? "Gear" } });
        }
      }
    }
  });

  it("is the page that the reader read last, the home page before that, and the newest where there is none", async () => {
    const shown = async (which: string, as?: Actor) =>
      (await titles("Shelf", { show: "page", page: which }, { ...(as ? { as } : {}) }))[0];
    const first = await page("Shelf", "Old");
    await page("Shelf", "New");
    expect(await shown("stopped")).toBe("New");
    await page("Shelf", "Start", { labels: ["home", "sea"] });
    await page("Shelf", "Newest", { top: true });
    expect(await shown("stopped")).toBe("Start");
    await visited(env.DB, (owner as { id: string }).id, first, new Date().toISOString());
    expect(await shown("stopped")).toBe("Old");
    expect(await shown("home")).toBe("Start");
    expect(await shown(first)).toBe("Old");
    const other = { type: "user", id: await createTestUser(), name: "Ren", role: "viewer" } as const;
    expect(await shown("stopped", other), "where somebody else stopped is theirs").toBe("Start");
  });

  it("shows nobody a page or a question that they may not see", async () => {
    const guest = { type: "user", id: await createTestUser(), name: "Ren", role: "viewer" } as const;
    const secret = await page("Shelf", "Letters", { labels: ["private"] });
    await env.DB.prepare("update artifacts set restriction = 'view' where id = ?").bind(secret).run();
    const pages = { show: "list", of: "pages", limit: 100 };
    expect(await titles("Shelf", pages)).toContain("Letters");
    const seen = await look("Shelf", pages, { as: guest });
    expect(seen.map((row) => row.title)).not.toContain("Letters");
    expect(seen[0].total, "the number tells nothing either").toBe(seen.length);
    const labels = { show: "pick", of: "pages", field: "label" };
    expect((await look("Shelf", labels)).map(({ value }) => value).sort()).toEqual(["private", "sea"]);
    expect(await look("Shelf", labels, { as: guest })).toEqual([{ value: "sea", count: 1 }]);
    expect(await look("Shelf", { show: "page", page: secret }, { as: guest })).toEqual([]);
    expect(await titles("Shelf", { ...pages, as: "tree" }, { as: guest })).not.toContain("Letters");
    const [facts] = (await look(
      "Shelf",
      { show: "facts", items: [{ of: "pages", take: "count" }] },
      { as: guest },
    )) as Rows["facts"];
    expect(facts).toEqual({ 0: seen.length });
    expect(await look("Harbor", { show: "ask" })).toHaveLength(1);
    expect(await look("Harbor", { show: "ask" }, { as: guest }), "questions are for the owner").toEqual([]);
  });

  it("is missing alone when it cannot be asked", async (t) => {
    const log = t.mock.method(console, "error", () => {});
    const shape = {
      v: 1,
      frame: {
        centre: [
          { id: "bad", ...work, limit: "x" },
          { id: "good", ...work },
          { id: "later", show: "hologram" },
        ],
      },
    } as unknown as Shape;
    const { filled } = await fill(shape, { reader: { db: env.DB, actor: owner }, project: "Quay", picked: {} });
    expect(filled.get("bad")).toBeUndefined();
    expect(filled.get("good")).toHaveLength(3);
    expect(filled.has("later")).toBe(false);
    expect(log.mock.callCount(), "the log says which").toBe(1);
  });
});

describe("the daily cleanup", () => {
  const inDays = (days: number) => cleanup(env, loadConfig(env), new Date(Date.now() + days * 864e5));

  it("ends the waiting of an idea to which nobody has said a word for a month", async () => {
    await page("Lagoon", "Map");
    const lists = ["left", "right"].map((region) => ({ put: { id: region, show: "list", of: "pages" }, in: region }));
    expect((await change("Lagoon", { steps: lists, why: "There are many" })).body.became).toBe("waits");
    const states = async () => (await read("Lagoon")).body.history.map(({ state }: { state: string }) => state);
    await inDays(29);
    expect(await states()).toEqual(["waits"]);
    await inDays(31);
    expect(await states()).toEqual(["lapsed"]);
  });

  it("forgets where people stopped after three months, and in pages that are gone", async () => {
    const reader = await createTestUser();
    const [kept, gone] = [await page("Lagoon", "Tides"), await page("Lagoon", "Winds")];
    const now = new Date().toISOString();
    for (const id of [kept, gone]) await visited(env.DB, reader, id, now);
    await env.DB.prepare("delete from artifacts where id = ?").bind(gone).run();
    const left = () => all(env.DB, sql`select artifact_id as id from visits where user_id = ${reader}`);
    await inDays(1);
    expect(await left()).toEqual([{ id: kept }]);
    await inDays(91);
    expect(await left()).toEqual([]);
  });
});
