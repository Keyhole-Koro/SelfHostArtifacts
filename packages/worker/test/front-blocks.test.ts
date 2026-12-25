/** What the blocks of a front say on a screen: how many rows there are besides those that they show, and where to. */
import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { begin, change, issue, json, linkTo, partOf, see, wordsOf } from "./support/project.ts";

/** How often the front of a project was changed, for the next change. */
const changed = new Map<string, number>();
/** Puts a block into the right pane of a project, or changes the one that it has there, as the user asked. */
async function putRight(project: string, says: object): Promise<string> {
  const n = changed.get(project) ?? 0;
  await change(project, n, [{ put: { id: "one", ...says }, in: "right" } as FrontStep], { asked: "Do that, please" });
  changed.set(project, n + 1);
  return partOf((await see(`/p/${project}`)).html, 'data-region="right"');
}
const milestone = (project: string, name: string, more: object = {}) =>
  json("POST", "/api/v1/issues/milestones", { project, name, ...more });

beforeAll(async () => {
  await begin();
});

describe("a list", () => {
  it("leads to all rows when it shows some of them, also when it has groups", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
    for (let n = 1; n <= 8; n++) {
      await milestone("Harbor", `Goal ${n}`);
      await issue("Harbor", `Thing ${n}`, { milestone: `Goal ${n}` });
    }
    for (const title of ["Loose rope", "Loose plank"]) await issue("Harbor", title);
    const goals = { show: "list", of: "issues", group: "milestone" };
    const some = await putRight("Harbor", { ...goals, limit: 5 });
    expect(wordsOf(some)).toMatch(/^Goal 1 1 Thing 1 .* Goal 5 1 Thing 5 [^G]* All 10$/);
    expect(linkTo(some, "All 10")).toBe("/p/Harbor/issues");
    // One of those that are in no milestone is left out.
    expect(linkTo(await putRight("Harbor", { limit: 9 }), "All 10")).toBe("/p/Harbor/issues");
    expect(linkTo(await putRight("Harbor", { limit: 10 }), "All")).toBeUndefined();
  });
});
