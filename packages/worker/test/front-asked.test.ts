/** What waits for the owner on the front of a project: where it stands, and what it says. */
import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import {
  begin,
  below,
  blocks,
  change,
  guest,
  issue,
  json,
  linkTo,
  owner,
  page,
  partOf,
  read,
  see,
} from "./support/project.ts";

const asked = { asked: "Do that, please" };
const move = (id: string, to: "left" | "right") => ({ put: { id }, in: to }) as FrontStep;

/** A project with a question, work that is under way, and a page. */
async function forWork(project: string, key: string): Promise<void> {
  await json("POST", "/api/v1/issues/trackers", { project, key });
  await issue(project, "Repair the crane", { state: "in_progress" });
  await issue(project, "Which rope?", { decision: "Hemp or steel?", choices: ["Hemp", "Steel"] });
  await page(project, "Map");
}

beforeAll(async () => {
  await begin();
});

describe("questions that stand beside the centre", () => {
  const idsIn = (html: string) => [...html.matchAll(/data-block="([^"]+)"/g)].map(([, id]) => id);

  it("come before all else where there is no room for their pane, and the rest of it after all else", async () => {
    await forWork("Harbor", "HAR");
    await change("Harbor", 0, [move("changed", "right"), move("ask", "right")], asked);
    const { html } = await see("/p/Harbor");
    expect(blocks(html, "right"), "with room they stand where the front has them").toEqual(["changed", "ask"]);
    expect(below(html).map(idsIn)).toEqual([["ask"], ["changed"]]);
    const [centre] = html.split('data-region="centre"')[1]!.split("</main>");
    expect(idsIn(centre!)).toEqual(["ask", "work", "next", "changed"]);

    await change("Harbor", 1, [move("ask", "left")], asked);
    expect(below((await see("/p/Harbor")).html).map(idsIn)).toEqual([["ask"], ["changed"]]);
  });

  it("have a way back to them while something else stands in their place, or their pane is folded", async () => {
    await forWork("Quay", "QUA");
    const way = async (path: string, who = owner) =>
      linkTo(partOf((await see(path, who)).html, 'class="acts'), "Waiting for you 1");
    expect(await way("/p/Quay"), "they stand in the centre").toBeUndefined();
    await change("Quay", 0, [move("ask", "right")], asked);
    expect(await way("/p/Quay?issues.priority=none&open=QUA-1")).toBe("/p/Quay?issues.priority=none");
    expect(await way("/p/Quay?panel=ask&say=1")).toBe("/p/Quay");
    expect(await way("/p/Quay"), "which unfolds the pane").toBe("#right");
    expect(await way("/p/Quay?open=QUA-1", guest)).toBeUndefined();
    expect(await way("/p/Quay?issues.priority=high&open=QUA-1"), "there are none").toBeUndefined();
    expect(await way("/p/Quay?arrange=0"), "the blocks are being moved").toBeUndefined();
  });
});

describe("an issue that waits without a question", () => {
  it("says what it is about, and beside a list not twice", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Loft", key: "LOF" });
    const key = await issue("Loft", "The big sail", { body: "It is torn at the foot." });
    await json("PATCH", `/api/v1/issues/${key}`, { waiting: true });
    const says = "It waits for you, but nobody has written a question.";
    expect(read((await see("/p/Loft")).html, "centre")).toContain(`${says} It is torn at the foot. Answer`);
    const beside = read((await see(`/p/Loft?open=${key}`)).html, "right");
    expect(beside).toContain(`${says} Answer`);
    expect(beside.split("It is torn at the foot.")).toHaveLength(2);
  });
});
