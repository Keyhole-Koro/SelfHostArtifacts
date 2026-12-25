/** The words by which a screen that stays open notices that something is new. */
import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { signedFetch } from "./support/helpers.ts";
import { agent, begin, change, guest, issue, json, owner, page, see, send } from "./support/project.ts";
import { env } from "./support/runtime.ts";

const pulse = async (project = "Harbor", who = owner): Promise<string> =>
  JSON.parse((await see(`/p/${project}/pulse`, who)).html).pulse;
/** Who notices it. */
async function noticed(what: () => Promise<unknown>): Promise<string[]> {
  const before = [await pulse(), await pulse("Harbor", guest)];
  await new Promise((later) => setTimeout(later, 2)); // times have milliseconds
  await what();
  const after = [await pulse(), await pulse("Harbor", guest)];
  return ["owner", "guest"].filter((_, k) => before[k] !== after[k]);
}
const askAtTheRight: FrontStep[] = [{ put: { id: "ask" }, in: "right" }];

let map: string;
beforeAll(async () => {
  await begin();
  for (const [project, key] of Object.entries({ Harbor: "HAR", Pier: "PIE" }))
    await json("POST", "/api/v1/issues/trackers", { project, key });
  await issue("Harbor", "Repair the crane");
  map = await page("Harbor", "Map");
});

describe("whether something is new in a project", () => {
  it("is told by the same words as on the screen that was drawn last", async () => {
    for (const who of [owner, guest]) {
      const { html } = await see("/p/Harbor", who);
      expect(html).toContain(`data-pulse="${await pulse("Harbor", who)}" data-pulse-at="/p/Harbor/pulse"`);
      expect(await pulse("Harbor", who)).toBe(await pulse("Harbor", who));
    }
  });

  it("is noticed by all who see it", async () => {
    const everybody = ["owner", "guest"];
    expect(await noticed(() => issue("Harbor", "Paint the pier"))).toEqual(everybody);
    expect(await noticed(() => json("PATCH", "/api/v1/issues/HAR-1", { state: "done" }))).toEqual(everybody);
    let comment = "";
    const talk = "/api/v1/issues/HAR-1/comments";
    expect(
      await noticed(async () => {
        comment = (await json("POST", talk, { body: "It lifts agian." })).id;
      }),
    ).toEqual(everybody);
    expect(await noticed(() => json("PATCH", `${talk}/${comment}`, { body: "It lifts again." }))).toEqual(everybody);
    expect(await noticed(() => send(`/issues/HAR-1/comments/${comment}/delete`))).toEqual(everybody);
    expect(await noticed(() => page("Harbor", "Tides"))).toEqual(everybody);
    expect(await noticed(() => json("POST", `/api/v1/artifacts/${map}/comments`, { body: "East?" }))).toEqual(
      everybody,
    );
    expect(await noticed(() => change("Harbor", 0, askAtTheRight, { asked: "Do that" }))).toEqual(everybody);
    const launch = { project: "Harbor", name: "Launch" };
    expect(await noticed(() => json("POST", "/api/v1/issues/milestones", launch))).toEqual(everybody);
    const { id } = (await env.DB.prepare("select id from issue_milestones").first())!;
    expect(await noticed(() => send("/projects/Harbor/milestones/delete", { id: String(id) }))).toEqual(everybody);
    expect(await noticed(async () => {})).toEqual([]);
  });

  it("is noticed by the owner alone where nobody else may know of it", async () => {
    const onlyTheOwner = ["owner"];
    expect(await noticed(() => change("Harbor", 1, [{ put: { id: "ask" }, in: "centre" }]))).toEqual(onlyTheOwner);
    expect(await noticed(() => send("/p/Harbor/front/changes/2/refuse"))).toEqual(onlyTheOwner);
    expect(await noticed(() => send("/p/Harbor/front/wishes", { text: "Put the tides first" }))).toEqual(onlyTheOwner);
    // The rail tells what waits in all projects.
    expect(await noticed(() => issue("Pier", "Which rope?", { decision: "Hemp?" }))).toEqual(onlyTheOwner);
    expect(await noticed(() => change("Pier", 0, askAtTheRight))).toEqual(onlyTheOwner);

    const plan = await page("Harbor", "Plan");
    await env.DB.prepare("update artifacts set restriction = 'view' where id = ?").bind(plan).run();
    expect(await noticed(() => json("POST", `/api/v1/artifacts/${plan}/comments`, { body: "Not yet" }))).toEqual(
      onlyTheOwner,
    );
    expect(await noticed(() => signedFetch(agent, "DELETE", `/api/v1/artifacts/${plan}`))).toEqual(onlyTheOwner);
  });

  it("is told to nobody who may not know that there is such a project", async () => {
    await page("Vault", "Keys");
    await env.DB.prepare("update spaces set access = 'members' where name = 'Vault'").run();
    await page("Attic", "Letters");
    await env.DB.prepare("update artifacts set restriction = 'view' where project = 'Attic'").run();
    for (const project of ["Vault", "Attic"]) expect((await see(`/p/${project}/pulse`)).status).toBe(200);
    for (const project of ["Vault", "Attic", "Nowhere"])
      expect((await see(`/p/${project}/pulse`, guest)).status, project).toBe(404);
    expect(await see("/p/Harbor/pulse", { ...owner, cookie: "" })).toMatchObject({ status: 302 });
  });
});
