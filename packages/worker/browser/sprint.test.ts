/** The owner plans a sprint, starts it, and says of what comes up on the way whether it can wait. */
import { beforeAll, describe, it } from "@codesk/testing";
import type { Page } from "playwright";
import { signedJson } from "../test/support/helpers.ts";
import { DESK, expect, mayLog, open, PHONE } from "./browser.ts";
import { centre, choose, dock, follow, left, places, press, said, UPRIGHT } from "./project.ts";
import { agent, changed, issue, type Person, person, started, takesUp } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** What an agent proposes for the next sprint of a project: "Row 1", "Row 2" and so on. */
async function proposed(project: string, key: string, count = 3, goal?: string): Promise<string[]> {
  const keys: string[] = [];
  for (let n = 1; n <= count; n++) keys.push(await issue(`Row ${n}`, { project, key }));
  const plan = { project, goal, add: keys.map((one) => ({ key: one })) };
  const answer = await signedJson(await agent(), "POST", "/api/v1/sprints/plan", plan);
  if (!answer.ok) throw new Error(await answer.text());
  await takesUp(project);
  return keys;
}
const block = (page: Page, id: string) => centre(page).locator(`[data-block="${id}"]`);
const order = (page: Page) => block(page, "order").locator(".plan > li > .held > .row .w").allTextContents();
const goal = (page: Page) => block(page, "goal").getByRole("heading", { level: 2 });

describe("planning a sprint", () => {
  for (const [size, screen] of [
    ["a desk", DESK],
    ["an upright tablet", UPRIGHT],
    ["a phone", PHONE],
  ] as const)
    it(`takes a proposed goal, puts the issues in order and starts, on ${size}`, async () => {
      const name = `Pier ${size}`;
      const [first, second, third] = await proposed(name, `P${size.length}`, 3, "Boats find their berth");
      const page = await open(`/p/${name}/plan`, mika, screen);
      await choose(block(page, "goal"), "Boats find their berth");
      await expect(goal(page)).toHaveText("Boats find their berth");
      await press(centre(page), `Move ${third} up`);
      await expect.poll(() => order(page)).toEqual(["Row 1", "Row 3", "Row 2"]);
      await press(centre(page), `Take ${first} out`);
      await expect.poll(() => order(page)).toEqual(["Row 3", "Row 2"]);
      await press(said(page), "Undo");
      await expect.poll(() => order(page)).toEqual(["Row 3", "Row 2", "Row 1"]);

      const start = centre(page).getByRole("button", { name: "Start with 3" });
      await expect(start, "it is in sight without going there").toBeInViewport({ ratio: 1 });
      await start.click();
      await expect(said(page)).toContainText("1");
      await expect(page).toHaveURL(/\/sprint/);
      await expect(goal(page)).toHaveText("Boats find their berth");
      expect(await block(page, "rest").locator(".row .w").allTextContents()).toEqual(["Row 3", "Row 2", "Row 1"]);
      await page.goto(`/issues/${second}`);
      await expect(centre(page)).toContainText("Reviewed");
    });

  it("says who does an issue and who receives it, and keeps a goal that is being written", async () => {
    const robin = await person("Robin");
    await proposed("Quay", "QUA", 2);
    const page = await open("/p/Quay/plan", mika);
    const field = block(page, "goal").getByRole("textbox", { name: "Goal" });
    await field.fill("Half a sentence");
    const does = centre(page).locator("summary[aria-label^='Done by']").first();
    await does.click();
    await press(centre(page), "Robin");
    await expect(does).toHaveText(/Robin/);
    await expect(field).toHaveValue("Half a sentence");
    await press(block(page, "goal"), "Save");
    await expect(goal(page)).toHaveText("Half a sentence");
    await press(centre(page), "Start with 2");
    await expect(block(page, "rest")).toContainText("Robin does it");

    // Whoever does something sees it as theirs, and is not asked to plan.
    const theirs = await open("/p/Quay", robin);
    await follow(places(theirs), "Sprint");
    await expect(block(theirs, "doing")).toContainText("Row 1");
    await expect(centre(theirs).getByRole("button")).toHaveCount(0);
  });

  it("asks for a goal with words that are to be read whole, on two lines if need be", async () => {
    await proposed("Ness", "NES", 1);
    const page = await open("/p/Ness/plan", mika, { ...PHONE, locale: "ja" });
    const field = block(page, "goal").getByRole("textbox");
    const { height } = (await field.boundingBox())!;
    await field.fill((await field.getAttribute("placeholder"))!);
    expect((await field.boundingBox())!.height, "as high as with the same words written in it").toBe(height);
  });

  it("does not start what one has not read: it shows what is different now", async () => {
    mayLog(/409/);
    const [key] = await proposed("Cove", "COV", 1);
    const page = await open("/p/Cove/plan", mika);
    await changed(key!, { title: "Row 1, and the harbor wall" });
    await press(centre(page), "Start with 1");
    await expect(said(page)).toBeVisible();
    await expect.poll(() => order(page)).toEqual(["Row 1, and the harbor wall"]);
    await press(centre(page), "Start with 1");
    await expect(page).toHaveURL(/\/sprint/);
  });
});

describe("the sprint that runs", () => {
  it("has what comes up put by or done now, and leads to what is to be received", async () => {
    const [key] = await proposed("Reef", "REE", 2);
    await started("Reef", mika);
    await issue("A gull", { project: "Reef", key: "REE" });
    await issue("A leak", { project: "Reef", key: "REE" });
    const page = await open("/p/Reef", mika, PHONE);
    await follow(dock(page), "Menu");
    await follow(left(page), "Sprint");
    const row = (title: string) => block(page, "came-up").locator(".held", { hasText: title });
    await press(row("A gull"), "Later");
    await expect(said(page)).toContainText("put by");
    await expect(row("A gull")).toHaveCount(0);
    await press(row("A leak"), "Do it now");
    await expect(block(page, "came-up")).toHaveCount(0);
    await expect(block(page, "rest").locator(".row .w").first()).toHaveText("A leak");
    await follow(centre(page), "Next plan");
    await expect(block(page, "candidates")).toContainText("A gull");

    await changed(key!, { report: "It is done." });
    await page.goto("/p/Reef/sprint");
    await follow(centre(page), "Look at 1");
    await expect(centre(page).getByRole("heading", { level: 2, name: "Row 1" })).toBeVisible();
  });
});
