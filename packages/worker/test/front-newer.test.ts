import type { FrontStep, Region } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { begin, blocks, change, front, issue, json, read, see, send } from "./support/project.ts";
import { env } from "./support/runtime.ts";

// Whoever goes back to an older version of the site has fronts that the newer one has written.

const CANNOT = "This version of the site cannot show this block.";
const crew = { put: { id: "one", show: "facts", items: [{ label: "Crew", text: "4" }] } };

/** A project whose front has a block in it as if this version had let it through. */
async function store(project: string, block: object, region: Region = "right"): Promise<void> {
  await json("POST", "/api/v1/issues/trackers", { project, key: project.toUpperCase() });
  await issue(project, "Paint the pier", { state: "in_progress" });
  await change(project, 0, [{ ...crew, in: region } as FrontStep], { asked: "Say how many we are" });
  await env.DB.prepare("update front_changes set shape = json_set(shape, ?, json(?)) where project = ?")
    .bind(`$.frame.${region}[#-1]`, JSON.stringify({ id: "one", ...block }), project)
    .run();
}

beforeAll(begin);

describe("a block that this version of the site does not know", () => {
  const list = { show: "list", of: "issues" };
  const NEWER: [what: string, block: object][] = [
    ["shows something else", { show: "chart", of: "issues" }],
    ["has rows of another kind", { ...list, of: "records" }],
    ["has only some rows", { ...list, where: { size: "L" } }],
    ["has the first rows in another order", { ...list, sort: "-size", limit: 1 }],
    ["is in two orders at once", { ...list, sort: ["priority", "-updated"] }],
    ["has other groups", { ...list, group: "size" }],
    ["leaves out some rows", { ...list, where: { milestone: { not: "Launch" } } }],
    ["has a name in each language", { ...list, title: { en: "Work", ja: "作業" } }],
    ["is another choice", { show: "pick", of: "issues", field: "size" }],
    ["is another number", { show: "facts", items: [{ label: "Load", of: "issues", take: "sum" }] }],
    ["counts another kind", { show: "facts", items: [{ label: "Load", of: "records", take: "count" }] }],
    ["leads somewhere else", { show: "facts", items: [{ link: "/a/map" }] }],
    ["leads to a script", { show: "facts", items: [{ label: "Load", link: "javascript:alert(1)" }] }],
    ["has its numbers from elsewhere", { show: "facts", from: "tides" }],
  ];

  for (const [i, [what, block]] of NEWER.entries()) {
    const project = `Pier${i}`;
    it(`says so by itself when it ${what}, and everything else is there`, async () => {
      await store(project, block);
      const { status, html } = await see(`/p/${project}`);
      expect(status).toBe(200);
      expect(read(html, "right")).toBe(CANNOT);
      expect(read(html, "centre")).toContain("Paint the pier");
      for (const path of ["?arrange=1", "?panel=past", "?look=0", "/issues"])
        expect((await see(`/p/${project}${path}`)).status, path).toBe(200);
      expect((await see("/")).html).toContain(project);
      expect((await front(project)).shows).toContain("right.one: cannot be shown");
    });

    it(`goes when it ${what}, by hand or by an agent`, async () => {
      const off = await send(`/p/${project}/front/arrange`, { base: "1", block: "one", to: "off" });
      expect(off.status, off.text).toBe(303);
      expect(blocks((await see(`/p/${project}`)).html, "right")).toEqual([]);
      await send(`/p/${project}/front/changes/2/undo`);
      expect(blocks((await see(`/p/${project}`)).html, "right")).toEqual(["one"]);
      const steps = [{ take_out: "one" }, { put: { ...crew.put, id: "two" }, in: "right" }] as FrontStep[];
      expect(await change(project, 3, steps, { asked: "Repair it" })).toMatchObject({ became: "counts" });
    });
  }

  it("does not name a number that it cannot tell, where only the first one of a front is shown", async () => {
    await store("Quay", { show: "facts", items: [{ label: "Load", of: "issues", take: "sum" }] }, "header");
    expect((await see("/")).html).not.toContain("Load");
  });

  it("is drawn without what only adds to it", async () => {
    await store("Jetty", { ...list, fields: ["title", "size"], as: "cards", colour: "red" });
    expect(read((await see("/p/Jetty")).html, "right")).toBe("Issues 1 Paint the pier");
  });
});

describe("a front in another form", () => {
  const OTHER: [what: string, path: string, value: unknown][] = [
    ["a region that is no list", "$.frame.right", { rows: [] }],
    ["a block that is none", "$.frame.right[0]", null],
    ["a fact that is none", "$.frame.header[0].items[0]", null],
    ["a condition that is none", "$.frame.centre[1].where", null],
    ["no regions", "$.frame", null],
    ["folded panes that are no list", "$.folded", "left"],
    ["a sign in one word", "$.look", "map"],
  ];

  for (const [i, [what, path, value]] of OTHER.entries()) {
    it(`breaks no screen when it has ${what}, and can be changed`, async () => {
      const project = `Berth${i}`;
      await store(project, crew.put);
      await env.DB.prepare("update front_changes set shape = json_set(shape, ?, json(?)) where project = ?")
        .bind(path, JSON.stringify(value), project)
        .run();
      for (const at of ["", "?arrange=1", "?panel=past", "?look=0", "/issues"])
        expect((await see(`/p/${project}${at}`)).status, at).toBe(200);
      expect((await see("/")).html).toContain(project);
      const more = { put: { id: "two", show: "list", of: "pages" }, in: "centre" } as FrontStep;
      expect(await change(project, 1, [more], { asked: "Show the pages" })).toMatchObject({ became: "counts" });
      expect((await send(`/p/${project}/front/changes/0/return`)).status).toBe(303);
    });
  }
});

describe("a sign that this version of the site does not have", () => {
  it("leaves the project its first letters", async () => {
    await store("Mole", crew.put);
    await env.DB.prepare("update front_changes set shape = json_set(shape, '$.look', json(?)) where project = 'Mole'")
      .bind(JSON.stringify({ sign: "boat", colour: "red" }))
      .run();
    expect((await see("/p/Mole")).html).toMatch(/<span class="tile"[^>]*>Mo<\/span>/);
  });
});

describe("an idea with a step that this version of the site does not know", () => {
  const sailing = { label: "Sailing", of: "issues", take: "done", where: { milestone: "Launch" } };

  beforeAll(async () => {
    await store("Slip", { show: "facts", items: [sailing] });
    await json("POST", "/api/v1/issues/milestones", { project: "Slip", name: "Launch" });
    await change("Slip", 1, [{ put: { id: "work", title: "At sea" } }]);
    await env.DB.prepare("update front_changes set steps = ? where project = 'Slip' and n = 2")
      .bind(JSON.stringify([{ rename: "work", to: "sea" }]))
      .run();
  });

  it("keeps nobody from giving a milestone another name", async () => {
    await json("POST", "/api/v1/issues/milestones", { project: "Slip", name: "Launch", rename: "First sail" });
    const [last] = (await front("Slip")).history;
    expect(last.what).toBe("Launch → First sail");
  });

  it("can only be turned down", async () => {
    const { status, html } = await see("/p/Slip?idea=2");
    expect(status, html).toBe(200);
    expect(html).toContain("does not fit");
    expect((await send("/p/Slip/front/changes/2/accept")).status).toBe(409);
    expect((await send("/p/Slip/front/changes/2/refuse")).status).toBe(303);
  });
});
