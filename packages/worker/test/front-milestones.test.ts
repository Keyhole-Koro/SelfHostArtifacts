import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { overtakenBy } from "./support/overtaken.ts";
import { agent, begin, blocks, change, front, issue, json, read, see, send } from "./support/project.ts";
import { env } from "./support/runtime.ts";

// Blocks name milestones, which are renamed and deleted elsewhere.

const how = { asked: "Show me how far it is" };
const far = (milestone: string) => ({ label: "Sailing", of: "issues", take: "done", where: { milestone } });
const numbers = (...items: object[]) => ({ put: { id: "far", show: "facts", items }, in: "header" }) as FrontStep;
const next = {
  put: { id: "next", show: "list", of: "issues", where: { milestone: "Launch" } },
  in: "right",
} as FrontStep;

/** Two issues are in the milestone "Launch" of a project, and one of them is done. */
async function plan(project: string): Promise<void> {
  await json("POST", "/api/v1/issues/trackers", { project, key: project.toUpperCase() });
  await save(project, { name: "Launch" });
  await issue(project, "Paint the hull", { milestone: "Launch" });
  await issue(project, "Sew the sails", { milestone: "Launch", state: "done" });
}
const save = (project: string, says: object) => json("POST", "/api/v1/issues/milestones", { project, ...says });
const rename = (project: string, to: string) => save(project, { name: "Launch", rename: to });
const shown = async (project: string, region: string) => read((await see(`/p/${project}`)).html, region);
/** The number of the change in force, and what the block with this id says. */
async function found(project: string, id: string) {
  const { change: n, shape } = await front(project);
  return {
    n,
    block: Object.values<any[]>(shape.frame)
      .flat()
      .find((block) => block.id === id),
  };
}

beforeAll(begin);

describe("a milestone that gets another name", () => {
  it("is named so by the blocks of the front, which is a change like any other", async () => {
    await plan("Dock");
    await change("Dock", 0, [numbers(far("Launch")), next], how);
    await rename("Dock", "First sail");

    expect((await found("Dock", "far")).block.items[0].where).toEqual({ milestone: "First sail" });
    expect(await found("Dock", "next")).toMatchObject({ n: 2, block: { where: { milestone: "First sail" } } });
    const [last] = (await front("Dock")).history;
    expect(last).toMatchObject({ change: 2, state: "counts", what: "Launch → First sail", by: "laptop" });
    expect(await shown("Dock", "header")).toContain("Sailing 1 of 2");
    expect(await shown("Dock", "right")).toContain("Paint the hull");
  });

  it("is so too when only its spelling is another, or when it stands among others", async () => {
    await plan("Mole");
    await save("Mole", { name: "Moorings" });
    const where = { milestone: ["Moorings", "Launch"] };
    await change("Mole", 0, [{ ...next, put: { ...(next as any).put, where } }], how);
    await rename("Mole", "LAUNCH");
    expect((await found("Mole", "next")).block.where).toEqual({ milestone: ["Moorings", "LAUNCH"] });
  });

  it("gives its name to what has the same one, and to nothing else", async () => {
    await plan("Sound");
    const items = [
      { ...far("Launch"), label: "Launch" },
      { label: "Launch", text: "in June" },
    ];
    await change("Sound", 0, [numbers(...items), { put: { ...(next as any).put, title: "Launch" }, in: "right" }], how);
    await rename("Sound", "First sail");
    expect(await shown("Sound", "header")).toContain("First sail 1 of 2 Launch in June");
    expect((await found("Sound", "next")).block.title).toBe("First sail");
  });

  it("changes nothing on a front that does not name it", async () => {
    await plan("Reef");
    await change("Reef", 0, [numbers({ label: "Launch", text: "Launch" })], how);
    await rename("Reef", "First sail");
    await save("Reef", { name: "First sail", due: "2027-06-01" });
    expect((await front("Reef")).change).toBe(1);
  });

  it("is known in what an agent has added by itself, so that it can be removed", async () => {
    await plan("Wharf");
    expect(await change("Wharf", 0, [numbers(far("Launch"))])).toMatchObject({ change: 1, became: "counts" });
    await rename("Wharf", "First sail");
    expect(blocks((await see("/p/Wharf")).html, "header")).toEqual(["now", "far"]);
    expect((await send("/p/Wharf/front/changes/1/remove")).to).toContain("took.3");
    expect(blocks((await see("/p/Wharf")).html, "header")).toEqual(["now"]);
  });

  it("is known in it to the agent too, which can still take it back", async () => {
    await plan("Haven");
    await change("Haven", 0, [numbers(far("Launch"))]);
    await rename("Haven", "First sail");
    const undo = { project: "Haven", base: 2, undo: 1, what: "Not needed" };
    expect(await json("POST", "/api/v1/fronts", undo)).toMatchObject({ became: "counts" });
    expect(blocks((await see("/p/Haven")).html, "header")).toEqual(["now"]);
  });

  it("is known in an idea that waits, also when it changes a block that names the milestone", async () => {
    await plan("Cove");
    await change("Cove", 0, [next], how);
    const left = { ...far("Launch"), label: "Left", take: "count" };
    const steps = [{ put: { id: "next", limit: 3 } }, numbers(far("Launch"), left)] as FrontStep[];
    expect(await change("Cove", 1, steps)).toMatchObject({ change: 2, became: "waits" });
    await rename("Cove", "First sail");
    expect((await send("/p/Cove/front/changes/2/accept")).status).toBe(303);
    expect(await shown("Cove", "header")).toContain("Sailing 1 of 2 Left 1");
    expect((await found("Cove", "next")).block).toMatchObject({ limit: 3, where: { milestone: "First sail" } });
  });

  it("is known in an idea that waits, also when the front does not name the milestone", async () => {
    await plan("Bay");
    await change("Bay", 0, [{ take_out: "next" }, numbers(far("Launch"))]);
    await rename("Bay", "First sail");
    expect((await front("Bay")).change).toBe(0);
    expect((await send("/p/Bay/front/changes/1/accept")).status).toBe(303);
    expect(await shown("Bay", "header")).toContain("Sailing 1 of 2");
  });

  it("does not stand in the way of an idea about something else of the same block", async () => {
    await plan("Shoal");
    await change("Shoal", 0, [next], how);
    const fewer = { put: { id: "next", limit: 3 } } as FrontStep;
    expect(await change("Shoal", 1, [fewer])).toMatchObject({ change: 2, became: "waits" });
    await rename("Shoal", "First sail");
    expect((await send("/p/Shoal/front/changes/2/accept")).status).toBe(303);
    expect((await found("Shoal", "next")).block).toMatchObject({ limit: 3, where: { milestone: "First sail" } });
  });

  it("is known in what the owner did not want, whenever they said so", async () => {
    await plan("Firth");
    const list = (id: string, milestone: string | string[]) =>
      ({ put: { id, show: "list", of: "issues", where: { milestone } }, in: "left" }) as FrontStep;
    const again = (step: FrontStep) => expect(change("Firth", 2, [step], how)).rejects.toThrow("turned this down");
    await change("Firth", 0, [numbers(far("Launch"))]);
    await send("/p/Firth/front/changes/1/remove");
    await change("Firth", 2, [{ take_out: "changed" }, list("goals", "Launch")]);
    await rename("Firth", "First sail");
    await send("/p/Firth/front/changes/3/refuse");
    await again(numbers(far("First sail")));
    await again(list("goals", "First sail"));
    await save("Firth", { name: "First sail", rename: "Maiden voyage" });
    await again(numbers(far("Maiden voyage")));
    await again(list("aims", ["Maiden voyage"]));
  });

  it("is known in what was taken off the front, and comes back only with a yes", async () => {
    await plan("Sker");
    await change("Sker", 0, [numbers(far("Launch"))], how);
    await change("Sker", 1, [{ take_out: "far" }], how);
    await rename("Sker", "First sail");
    expect(await change("Sker", 2, [numbers(far("First sail"))])).toMatchObject({
      became: "waits",
      because: "it brings back what change 2 took off",
    });
  });

  it("is known in an idea that the owner accepts in the same moment", async () => {
    await plan("Ness");
    await change("Ness", 0, [{ take_out: "next" }, next]);
    const body = { project: "Ness", name: "Launch", rename: "First sail" };
    const accepted = overtakenBy(() => send("/p/Ness/front/changes/1/accept"));
    expect((await accepted(agent, "POST", "/api/v1/issues/milestones", body)).status).toBe(200);
    expect(await found("Ness", "next")).toMatchObject({ n: 2, block: { where: { milestone: "First sail" } } });
  });

  it("is named so on a front that somebody else changes in the same moment", async () => {
    await plan("Slip");
    await change("Slip", 0, [next], how);
    const crew = numbers({ label: "Crew", text: "4" });
    const body = { project: "Slip", name: "Launch", rename: "First sail" };
    const res = await overtakenBy(() => change("Slip", 1, [crew], how))(
      agent,
      "POST",
      "/api/v1/issues/milestones",
      body,
    );
    expect(res.status).toBe(200);
    expect(await found("Slip", "next")).toMatchObject({ n: 3, block: { where: { milestone: "First sail" } } });
    expect(await shown("Slip", "header")).toContain("Crew 4");
  });

  it("is named so on a front that begins to name it in the same moment", async () => {
    await plan("Groyne");
    const body = { project: "Groyne", name: "Launch", rename: "First sail" };
    const named = overtakenBy(() => change("Groyne", 0, [next], how));
    expect((await named(agent, "POST", "/api/v1/issues/milestones", body)).status).toBe(200);
    expect(await found("Groyne", "next")).toMatchObject({ n: 2, block: { where: { milestone: "First sail" } } });
  });

  it("changes neither when another one gets the name in the same moment", async () => {
    await plan("Weir");
    await change("Weir", 0, [next], how);
    const body = { project: "Weir", name: "Launch", rename: "First sail" };
    const taken = overtakenBy(() => save("Weir", { name: "first SAIL" }));
    expect((await taken(agent, "POST", "/api/v1/issues/milestones", body)).status).toBe(409);
    expect(await found("Weir", "next")).toMatchObject({ n: 1, block: { where: { milestone: "Launch" } } });
  });

  it("is named so when it comes from another tracker", async () => {
    const bring = (...names: string[]) =>
      json("POST", "/api/v1/issues/import", {
        from: "linear",
        project: "Quay",
        key: "QUAY",
        highest: 1,
        milestones: names.map((name, i) => ({ id: `m${i}`, name, created_at: "2027-01-01T00:00:00Z" })),
      });
    await bring("Launch", "Moorings");
    await issue("Quay", "Paint the hull", { milestone: "Launch" });
    await change("Quay", 0, [next], how);
    await bring("First sail", "Berths");
    expect(await found("Quay", "next")).toMatchObject({ n: 2, block: { where: { milestone: "First sail" } } });
    expect((await front("Quay")).history[0].what, "only what the front names").toBe("Launch → First sail");
  });
});

describe("a milestone that two people change in the same moment", () => {
  const saveAfter = async (first: () => Promise<unknown>, says: object) =>
    (await overtakenBy(first)(agent, "POST", "/api/v1/issues/milestones", says)).status;
  const milestones = async (project: string) =>
    (
      await env.DB.prepare(
        "select id, name, due, closed_at is not null as closed from issue_milestones where project = ? order by name",
      )
        .bind(project)
        .all<{ id: string; name: string }>()
    ).results;

  it("becomes what both of them say", async () => {
    await plan("Ebb");
    const due = () => save("Ebb", { name: "Launch", due: "2027-03-01" });
    expect(await saveAfter(due, { project: "Ebb", name: "Launch", closed: true })).toBe(200);
    expect(await milestones("Ebb")).toMatchObject([{ name: "Launch", due: "2027-03-01", closed: 1 }]);
  });

  it("keeps the name that one of them gives it, on the front too", async () => {
    await plan("Tide");
    await change("Tide", 0, [next], how);
    const { id } = (await milestones("Tide"))[0]!;
    const says = { project: "Tide", name: "Launch", due: "2027-03-01" };
    expect(await saveAfter(() => rename("Tide", "First sail"), says), "another one, as a moment later").toBe(201);
    expect(await milestones("Tide")).toMatchObject([
      { id, name: "First sail", due: null },
      { name: "Launch", due: "2027-03-01" },
    ]);
    expect((await found("Tide", "next")).block.where).toEqual({ milestone: "First sail" });
  });

  it("does not come again when one of them deletes it", async () => {
    await plan("Neap");
    const { id } = (await milestones("Neap"))[0]!;
    const remove = () => env.DB.prepare("delete from issue_milestones where id = ?").bind(id).run();
    expect(await saveAfter(remove, { project: "Neap", name: "Launch", rename: "First sail" })).toBe(404);
    expect(await milestones("Neap")).toEqual([]);
  });
});

describe("a milestone that is gone", () => {
  const ja = { "accept-language": "ja" };
  beforeAll(async () => {
    await plan("Pier");
    await save("Pier", { name: "Moorings" });
    await issue("Pier", "Check the ropes", { milestone: "Moorings" });
    const both = {
      id: "both",
      show: "list",
      of: "issues",
      title: "Both",
      where: { milestone: ["Launch", "Moorings"] },
    };
    const left = { id: "left", show: "facts", items: [far("Launch"), far("Moorings")] };
    await change(
      "Pier",
      0,
      [numbers(far("Launch")), next, { put: both, in: "right" }, { put: left, in: "left" }] as FrontStep[],
      how,
    );
    const { id } = (await env.DB.prepare(
      "select id from issue_milestones where project = 'Pier' and name = 'Launch'",
    ).first()) as any;
    await send("/projects/Pier/milestones/delete", { id });
  });

  it("is said by each block that names it, in place of a number or of none", async () => {
    const { html } = await see("/p/Pier");
    expect(read(html, "header")).toContain("Sailing “Launch” is gone");
    expect(read(html, "left")).toContain("Sailing “Launch” is gone Sailing 0 of 1");
    const [, first, second] = read(html, "right").split("There is no milestone “Launch” any more.");
    expect(first).toBe(" Both 1 ");
    expect(second).toContain("Check the ropes");
  });

  it("takes nothing from what stands beside the blocks", async () => {
    for (const [address, region, words] of [
      ["panel=ask", "panel", "Arrange the blocks"],
      ["panel=past", "panel", "Show me how far it is"],
      ["open=PIER-1", "right", "Paint the hull"],
    ] as const)
      expect(read((await see(`/p/Pier?${address}`)).html, region), address).toContain(words);
  });

  it("is said in Japanese too", async () => {
    const { html } = await see("/p/Pier", undefined, ja);
    expect(read(html, "header")).toContain("Sailing 「Launch」はもうありません");
    expect(read(html, "right")).toContain("マイルストーン「Launch」は、もうありません。");
  });

  it("is told to agents, as is all that has become wrong in a front by itself", async () => {
    const say = 'where.milestone: There is no value "Launch". There is only Moorings.';
    const { wrong } = await front("Pier");
    expect(wrong).toEqual([
      `header.far: "Sailing": ${say}`,
      `left.left: "Sailing": ${say}`,
      `right.next: ${say}`,
      `right.both: ${say}`,
    ]);
    await plan("Buoy");
    expect((await front("Buoy")).wrong).toBe(undefined);
  });

  it("is no reason to keep a block where it is, by hand or by an agent", async () => {
    const byHand = await send("/p/Pier/front/arrange", { base: "1", block: "next", to: "centre" });
    expect(byHand.status, byHand.text).toBe(303);
    const { n } = await found("Pier", "next");
    expect(await change("Pier", n, [{ put: { id: "next" }, in: "left" }], how)).toMatchObject({ became: "counts" });
    expect(blocks((await see("/p/Pier")).html, "left")).toContain("next");
  });

  it("is said in an earlier screen, which has the name of that time", async () => {
    await plan("Strand");
    await change("Strand", 0, [next], how);
    await rename("Strand", "First sail");
    expect(read((await see("/p/Strand?look=1")).html, "right")).toContain("There is no milestone “Launch” any more.");
    expect(read((await see("/p/Strand")).html, "right")).not.toContain("any more");
  });
});
