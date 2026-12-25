import type { FrontStep, Shape } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { all, sql } from "../src/core/sql.ts";
import type { Actor, Work } from "../src/core/work.ts";
import { frontOf } from "../src/fronts/fronts.ts";
import {
  accept,
  arrange,
  goBackTo,
  keep,
  refuse,
  remove,
  reopen,
  takeBack,
  takeBackMoves,
} from "../src/fronts/owner.ts";
import { historyOf } from "../src/fronts/store.ts";
import { createTestUser } from "./support/helpers.ts";
import { begin, change, issue, json, page } from "./support/project.ts";
import { env } from "./support/runtime.ts";

let mio: Work;
let ren: Work;

const workOf = (actor: Actor): Work =>
  ({
    db: env.DB,
    actor,
    config: { origin: "https://site.example" },
    request: { id: null, ip: null, userAgent: null },
  }) as unknown as Work;

beforeAll(async () => {
  await begin();
  // More than one person can own a site.
  [mio, ren] = (await Promise.all(
    ["Mio", "Ren"].map(async (name) => {
      const id = await createTestUser("root", name);
      return workOf({ type: "user", id, name, role: "root" });
    }),
  )) as [Work, Work];
});

const put = (id: string, says: object = {}, more: object = {}): FrontStep =>
  ({ put: { id, ...says }, ...more }) as FrontStep;
const guides = put("guides", { show: "list", of: "pages" }, { in: "centre" });

const shapeOf = async (project: string): Promise<Shape> => (await frontOf(mio, project))!.shape;
const idsOf = async (project: string, region: "left" | "centre" | "right" = "centre") =>
  (await shapeOf(project)).frame[region]?.map(({ id }) => id) ?? [];
const newest = async (project: string) => (await frontOf(mio, project))!.newest;
const markOf = async (project: string, n: number) =>
  (
    await all<{ mark: string | null }>(
      env.DB,
      sql`select mark from front_changes where project = ${project} and n = ${n}`,
    )
  )[0]!.mark;
/** An agent does it by itself. */
const idea = (project: string, base: number, steps: FrontStep[]) => change(project, base, steps, { why: "It helps" });
const asked = (project: string, base: number, steps: FrontStep[]) => change(project, base, steps, { asked: "Do it" });
/** Moves a block by hand. */
const move = async (work: Work, project: string, step: FrontStep) =>
  arrange(work, project, { base: (await frontOf(work, project))!.n, steps: () => [step], what: "Arranged by hand" });
const back = ({ what }: { what: string }) => `Back: ${what}`;
const off = () => "Taken off";

describe("what an agent has added by itself", () => {
  /** A project for reading, with a list of guides that an agent has added. */
  const withGuides = async (project: string) => {
    await page(project, "Planks");
    expect(await idea(project, 0, [guides])).toMatchObject({ change: 1, became: "counts" });
    expect(await markOf(project, 1)).toBe("new");
  };
  const comesAgain = (project: string) =>
    newest(project).then((n) =>
      idea(project, n, [guides]).then(
        () => true,
        (error: Error) => error.message,
      ),
    );

  it("goes from wherever it stands when the owner does not want it, and does not come again", async () => {
    await withGuides("Pier");
    await move(mio, "Pier", put("guides", {}, { in: "right" }));
    expect(await markOf("Pier", 1), "it is the same one there").toBe("new");
    expect(await remove(mio, "Pier", 1, off)).toBe(3);
    expect([await idsOf("Pier"), await idsOf("Pier", "right")]).toEqual([["page"], []]);
    expect(await comesAgain("Pier")).toContain("The user turned this down on the site (change 1)");
  });

  it("goes alone: what they asked for stays, also when it says the same", async () => {
    await page("Weir", "Gauge");
    const pages = { label: "Pages", of: "pages", take: "count" };
    const facts = (...items: object[]) => put("numbers", { show: "facts", items }, { in: "footer" });
    await idea("Weir", 0, [facts(pages)]);
    await asked("Weir", 1, [facts(pages, { ...pages, label: "To read" })]);
    await remove(mio, "Weir", 1, off);
    expect((await shapeOf("Weir")).frame.footer?.at(-1)).toMatchObject({ items: [{ label: "To read" }] });
    expect(await markOf("Weir", 1)).toBe("unwanted");
  });

  it("is not wanted either when they took it off by hand, or went back to before it", async () => {
    await withGuides("Dock");
    await move(mio, "Dock", { take_out: "guides" });
    expect(await markOf("Dock", 1)).toBe("unwanted");
    expect(await comesAgain("Dock")).toContain("turned this down");
    expect(await remove(mio, "Dock", 1, off), "from another window, a moment later").toBeUndefined();

    await withGuides("Jetty");
    await goBackTo(mio, "Jetty", 0, () => "Back");
    expect(await markOf("Jetty", 1)).toBe("unwanted");
  });

  it("is not wanted either when they say so after an agent has taken it away", async () => {
    await withGuides("Mast");
    await json("POST", "/api/v1/fronts", { project: "Mast", base: 1, undo: 1, what: "Not needed" });
    expect(await remove(mio, "Mast", 1, off), "from a screen that still had the button").toBeUndefined();
    expect(await comesAgain("Mast")).toContain("turned this down");
  });

  it("stays while the centre has nothing else", async () => {
    await withGuides("Sail");
    await move(mio, "Sail", { take_out: "page" });
    await expect(remove(mio, "Sail", 1, off)).rejects.toThrow("centre: needs a block");
    expect(await markOf("Sail", 1)).toBe("new");
  });

  it("is not forgotten when something else that they asked for gets its id", async () => {
    await withGuides("Slip");
    await remove(mio, "Slip", 1, off);
    await asked("Slip", 2, [put("guides", { show: "list", of: "pages", as: "tree" }, { in: "right" })]);
    expect(await markOf("Slip", 1)).toBe("unwanted");
    const more = put("more", { show: "list", of: "pages" }, { in: "centre" });
    await expect(idea("Slip", 3, [more])).rejects.toThrow("turned this down");
  });

  it("is new again when its removal is undone, and stays when they say so", async () => {
    await withGuides("Quay");
    const removal = (await remove(mio, "Quay", 1, off))!;
    await takeBack(mio, "Quay", removal, back);
    expect(await idsOf("Quay")).toEqual(["page", "guides"]);
    expect(await markOf("Quay", 1)).toBe("new");
    await keep(mio, "Quay", 1);
    expect(await markOf("Quay", 1)).toBe("kept");
    await remove(mio, "Quay", 1, off);
    expect(await markOf("Quay", 1), "from a screen that still had the button").toBe("unwanted");
    await expect(keep(mio, "Quay", 1), "it cannot stay when it is gone").rejects.toThrow("any more");
  });

  it("can be taken back by an agent, and nothing else is added for a week all the same", async () => {
    await withGuides("Raft");
    expect(
      await json("POST", "/api/v1/fronts", { project: "Raft", base: 1, undo: 1, what: "Not needed" }),
    ).toMatchObject({
      became: "counts",
    });
    expect(await markOf("Raft", 1)).toBe("withdrawn");
    expect(await idea("Raft", 2, [guides])).toMatchObject({ became: "waits" });
  });

  it("can be asked for again when they had an agent take it away: that was no word on the site", async () => {
    await withGuides("Buoy");
    await asked("Buoy", 1, [{ take_out: "guides" }]);
    expect(await markOf("Buoy", 1)).toBe("withdrawn");
    expect(await asked("Buoy", 2, [guides])).toMatchObject({ became: "counts" });
    expect(await markOf("Buoy", 1), "it is not new to them").toBe("kept");
  });

  it("goes with a yes to an idea that has no place for it, and is back when they undo that", async () => {
    await withGuides("Float");
    const better = put("latest", { show: "list", of: "pages", sort: "-updated", title: "Latest" }, { in: "right" });
    await idea("Float", 1, [{ take_out: "guides" }, better]);
    await accept(mio, "Float", 2);
    expect(await markOf("Float", 1), "that is no word against it").toBe("withdrawn");
    await takeBack(mio, "Float", 2, back);
    expect(await markOf("Float", 1)).toBe("new");
  });
});

describe("what stood on the front and was taken off", () => {
  const brings = (n: number) => ({ became: "waits", because: `it brings back what change ${n} took off` });

  it("waits for a yes when an agent brings it back by itself, also by undoing what took it off", async () => {
    await issue("Canal", "Dredge it", { key: "CAN", state: "todo" });
    await move(mio, "Canal", { take_out: "next" });
    const undo = { project: "Canal", base: 1, undo: 1, what: "Shows what comes next" };
    expect(await json("POST", "/api/v1/fronts", undo)).toMatchObject(brings(1));
    expect(await json("POST", "/api/v1/fronts", { ...undo, asked: "Undo that" })).toMatchObject({ became: "counts" });
  });

  it("does so whoever had asked for it, and whatever took it off", async () => {
    await issue("Creek", "Cut the reeds", { key: "CRE" });
    await asked("Creek", 0, [guides]);
    await move(mio, "Creek", { take_out: "guides" });
    expect(await idea("Creek", 2, [guides]), "though the latest pages stand there still").toMatchObject(brings(2));

    await page("Inlet", "Sand");
    await idea("Inlet", 0, [put("guides", { show: "list", of: "pages" }, { in: "right" })]);
    await accept(mio, "Inlet", 1);
    await takeBack(mio, "Inlet", 1, back);
    expect(await idea("Inlet", 2, [guides]), "an idea that they used, and did not like").toMatchObject(brings(2));

    await page("Marsh", "Reeds");
    await idea("Marsh", 0, [guides]);
    await idea("Marsh", 1, [{ take_out: "guides" }, put("page", { title: "Now" })]);
    await accept(mio, "Marsh", 2);
    expect(await idea("Marsh", 2, [guides]), "with a yes to another one").toMatchObject(brings(2));
  });

  it("does not hide what they said no to, nor what waits, however much of it there is", async () => {
    await page("Sluice", "Gates");
    await idea("Sluice", 0, [guides]);
    await remove(mio, "Sluice", 1, off);
    await idea("Sluice", 2, [put("page", { title: "Now" })]);
    const week = (n: number) => put("week", { show: "facts", items: [{ label: `Week ${n}`, text: "At sea" }] });
    await asked("Sluice", 2, [{ ...week(4), in: "right" } as FrontStep]);
    for (let n = 4; n < 105; n++) await asked("Sluice", n, [week(n + 1)]);
    await expect(asked("Sluice", 105, [guides])).rejects.toThrow("turned this down");
  });
});

describe("an idea that waits", () => {
  it("is answered once: a yes and a no at the same moment do not both count", async () => {
    await page("Yard", "Weeds");
    await idea("Yard", 0, [put("page", { title: "Now" })]);
    const answers = await Promise.allSettled([refuse(mio, "Yard", 1, null), accept(ren, "Yard", 1)]);
    expect(answers.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(refuse(mio, "Yard", 1, null)).rejects.toThrow("does not wait for an answer any more");
    await expect(accept(mio, "Yard", 1)).rejects.toThrow("does not wait for an answer any more");

    await page("Lawn", "Moss");
    await idea("Lawn", 0, [put("page", { title: "Now" })]);
    // The no of the other one comes when all is read for the yes, and nothing is written.
    const batch = async (writes: D1PreparedStatement[]) => {
      await refuse(ren, "Lawn", 1, null);
      return env.DB.batch(writes);
    };
    const db = { prepare: (query: string) => env.DB.prepare(query), batch } as D1Database;
    await expect(accept({ ...mio, db }, "Lawn", 1)).rejects.toThrow("in the same moment");
    expect(await historyOf(env.DB, "Lawn", 1)).toMatchObject([{ n: 1, state: "turned_down" }]);
  });

  it("stands in the history where it came into force, and not where it was made", async () => {
    await page("Hedge", "Holly");
    await idea("Hedge", 0, [put("page", { title: "Now" })]);
    await asked("Hedge", 0, [guides]);
    await env.DB.prepare(
      "update front_changes set created_at = '2026-01-01', decided_at = iif(n = 2, '2026-01-02', null) where project = 'Hedge'",
    ).run();
    await accept(mio, "Hedge", 1);
    expect((await historyOf(env.DB, "Hedge", 2)).map(({ n }) => n)).toEqual([1, 2]);
  });

  it("is not used when it does not fit any more, whatever took its place", async () => {
    await page("Shed", "Tools");
    await idea("Shed", 0, [put("map", { show: "page", page: "home" }, { in: "centre" }), { take_out: "page" }]);
    await asked("Shed", 0, [put("page", { title: "Tools" })]);
    await expect(accept(mio, "Shed", 1), "the same block was changed").rejects.toThrow("does not fit any more");
    await refuse(mio, "Shed", 1, null);

    const lists = (...ids: string[]) => ids.map((id) => put(id, { show: "list", of: "pages" }, { in: "right" }));
    await idea("Shed", 2, lists("a"));
    await asked("Shed", 2, lists("b", "c", "d"));
    await expect(accept(mio, "Shed", 3), "there is no room").rejects.toThrow("does not fit any more");
  });

  it("takes along what somebody said about the same thing before", async () => {
    await page("Loft", "Ropes");
    await idea("Loft", 0, [guides]);
    await remove(mio, "Loft", 1, off);
    await json("POST", "/api/v1/fronts", {
      project: "Loft",
      base: 2,
      steps: [put("page", { title: "Now" })],
      what: "A title",
      why: "x",
    });
    await refuse(mio, "Loft", 3, "No titles");
    await reopen(mio, "Loft", 3);
    await accept(mio, "Loft", 3);
    expect(await markOf("Loft", 1), "a yes to one thing says nothing about another").toBe("unwanted");
  });
});

describe("taking back", () => {
  it("one change of several leaves the others, and what somebody changed since", async () => {
    await page("Mill", "Flour");
    await asked("Mill", 0, [guides, put("page", { title: "Now" })]);
    await asked("Mill", 1, [put("pages", { title: "All pages" })]);
    await move(mio, "Mill", put("guides", {}, { in: "right" }));
    const taken = await takeBack(mio, "Mill", 1, back);
    expect(taken).toEqual({ n: 4, stays: ["block:guides"] });
    const { frame } = await shapeOf("Mill");
    expect(frame.left).toMatchObject([{ id: "pages", title: "All pages" }]);
    expect(frame.centre).toEqual([{ id: "page", show: "page", page: "stopped" }]);
    expect(await takeBack(mio, "Mill", 1, back), "a second time nothing is left").toEqual({ stays: ["block:guides"] });
  });

  it("is checked like any other change", async () => {
    await page("Barn", "Hay");
    await asked("Barn", 0, [guides]);
    await asked("Barn", 1, [{ take_out: "page" }]);
    await expect(takeBack(mio, "Barn", 1, back)).rejects.toThrow("centre: needs a block");
  });

  it("goes back to a front that names what is gone since, and says so there", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Farm", key: "FAR" });
    await issue("Farm", "Sow", { labels: ["field"] });
    await asked("Farm", 0, [put("next", { where: { label: "field" } })]);
    await asked("Farm", 1, [put("next", { where: null })]);
    await env.DB.prepare("delete from issue_labels").run();
    expect(await goBackTo(mio, "Farm", 1, () => "Back")).toBe(3);
    await asked("Farm", 3, [put("next", { limit: 2 })]);
    expect((await shapeOf("Farm")).frame.centre?.at(-1)).toMatchObject({ where: { label: "field" }, limit: 2 });
  });
});

describe("moving blocks by hand", () => {
  const said = async (project: string) => (await historyOf(env.DB, project, 10)).map(({ n, what }) => `${n} ${what}`);

  it("is one line of the history until somebody else does something, or half an hour goes by", async () => {
    await page("Inn", "Beds");
    await asked("Inn", 0, [guides]);
    for (const region of ["left", "right", "centre"]) await move(mio, "Inn", put("guides", {}, { in: region }));
    expect(await said("Inn")).toEqual(["4 Arranged by hand", "1 Changes the front"]);
    await move(ren, "Inn", put("guides", {}, { in: "left" }));
    await move(mio, "Inn", put("guides", {}, { in: "right" }));
    expect((await said("Inn"))[0]).toBe("6 Arranged by hand");
    expect(await said("Inn")).toHaveLength(4);
    await env.DB.prepare("update front_changes set created_at = '2026-01-01T00:00:00.000Z' where n = 6").run();
    await move(mio, "Inn", put("guides", {}, { in: "centre" }));
    await move(mio, "Inn", put("guides", {}, { in: "left" }));
    expect(await said("Inn")).toHaveLength(5);

    const line = await takeBack(mio, "Inn", 8, back);
    expect([line.n, await idsOf("Inn", "right")], "a line is taken back as a whole").toEqual([9, ["guides"]]);
  });

  it("is taken back at once, but nothing that somebody else did meanwhile", async () => {
    await page("Mews", "Doors");
    await asked("Mews", 0, [guides, put("more", { show: "list", of: "pages" }, { in: "right" })]);
    const before = await shapeOf("Mews");
    await move(mio, "Mews", put("guides", {}, { in: "right" }));
    await move(mio, "Mews", put("more", {}, { in: "left" }));
    await asked("Mews", 3, [put("pages", { title: "All pages" }), put("more", { limit: 3 })]);
    await move(mio, "Mews", put("guides", {}, { in: "left" }));
    await move(ren, "Mews", { take_out: "steps" });
    const taken = await takeBackMoves(mio, "Mews", 1, "Taken back");
    expect(taken.stays, "an agent has changed it since").toEqual(["block:more"]);
    const { frame } = await shapeOf("Mews");
    expect(frame.centre).toEqual(before.frame.centre);
    expect(frame.left).toMatchObject([
      { id: "pages", title: "All pages" },
      { id: "more", limit: 3 },
    ]);
    expect(frame.footer, "that was not them").toBeUndefined();
    expect(await takeBackMoves(mio, "Mews", 1, "Taken back"), "once").toEqual({ stays: ["block:more"] });
  });

  it("is taken back so also after more than a hundred moves", async () => {
    await page("Row", "Boats");
    await asked("Row", 0, [guides]);
    for (let i = 0; i <= 100; i++) await move(mio, "Row", put("guides", {}, { in: i % 2 ? "centre" : "right" }));
    await takeBackMoves(mio, "Row", 0, "Taken back");
    expect([await idsOf("Row"), await idsOf("Row", "right")]).toEqual([["page", "guides"], []]);
  });
});
