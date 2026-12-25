/** The questions that wait, one under the other: opening them, and answering one after the other. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Locator, Page } from "playwright";
import { DESK, expect, open, PHONE, TABLET } from "./browser.ts";
import { askAtTheRight, asked, centre, change, choose, place, project, UPRIGHT } from "./project.ts";
import { issue, type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const SIZES = { desk: DESK, tablet: TABLET, upright: UPRIGHT, phone: PHONE };
/** A window in which a question of eight lines has not enough room. */
const low = <Screen extends { viewport: object }>(screen: Screen) => ({
  ...screen,
  viewport: { ...screen.viewport, height: 480 },
});

const questions = (where: Page | Locator) => where.locator("details.q:visible");
const question = (page: Page, title: string) => questions(page).filter({ hasText: title });
const titleOf = (page: Page, title: string) => question(page, title).locator("summary").first();
/** The titles of those that are open and can be seen. */
const opened = (page: Page) => page.locator("details.q[open]:visible > summary .t").allTextContents();

const FIVE = ["First rope", "Second rope", "Third rope", "Fourth rope", "Fifth rope"];
/** Questions of some lines each, in the order in which they are to be answered, and work below them. */
async function ask(project: string, key: string, titles: string[], lines = 7): Promise<void> {
  const decision = "The rope of the crane is worn.\n\n".repeat(lines);
  for (const title of titles) await issue(title, { project, key, decision, choices: ["Hemp", "Steel", "Wire"] });
  for (let i = 1; i < 9; i++) await issue(`Repair crane ${i}`, { project, key, state: "in_progress" });
}

/** How far a title is from where it would stand so many pixels below the upper edge of what scrolls. */
const offFrom = (depth: number, title: Locator): Promise<number> =>
  title.evaluate((title, depth) => {
    const pane = title.closest(".pane, main")!;
    return title.getBoundingClientRect().top - pane.getBoundingClientRect().top - depth;
  }, depth);
const isOff = async (depth: number, title: Locator) => Math.abs(await offFrom(depth, title)) > 1;

/** Opens a question whose title stands that far below the upper edge. */
async function openAt(depth: number, page: Page, title: string): Promise<void> {
  const one = titleOf(page, title);
  const off = await offFrom(depth, one);
  await one.evaluate((title, off) => title.closest(".pane, main")!.scrollBy(0, off), off);
  expect(await isOff(depth, one)).toBe(false);
  await one.click({ position: { x: 60, y: 12 } });
  await expect.poll(() => opened(page)).toEqual([title]);
}

describe("a question", () => {
  it("opens under the finger, where it has room, and the one before folds", async () => {
    await ask("Harbor", "HAR", FIVE, 1);
    const page = await open("/p/Harbor", mika, PHONE);
    expect(await opened(page)).toEqual(["First rope"]);
    await titleOf(page, "Fourth rope").click();
    await openAt(60, page, "Fifth rope");
    expect(await isOff(60, titleOf(page, "Fifth rope"))).toBe(false);
    await titleOf(page, "Fifth rope").click();
    await expect.poll(() => opened(page)).toEqual([]);
  });

  it("goes up as far as it takes to read it from its title on", async () => {
    await ask("Quay", "QUA", FIVE);
    for (const [size, screen] of Object.entries(SIZES)) {
      const page = await open("/p/Quay", mika, low(screen));
      await openAt(200, page, "Third rope");
      await expect.poll(() => isOff(0, titleOf(page, "Third rope")), size).toBe(false);
      await page.close();
    }
  });

  it("that one has folded stays folded, and what one presses then stays in its place", async () => {
    await project("Dock", "DOC");
    const page = await open("/p/Dock", mika);
    await titleOf(page, "Which rope?").click();
    await expect.poll(() => opened(page)).toEqual([]);
    const row = centre(page).getByRole("link", { name: "Repair the crane" });
    const { y } = await place(row);
    await row.click();
    await expect(page.getByRole("complementary", { name: "DOC-1" })).toBeVisible();
    expect(await opened(page)).toEqual([]);
    expect((await place(row)).y).toBe(y);
  });

  it("is open where one sees it, wherever the questions stand", async () => {
    await project("Pier", "PIE");
    await change("Pier", 0, askAtTheRight, asked);
    for (const [size, screen] of Object.entries(SIZES)) {
      const page = await open("/p/Pier", mika, screen);
      expect(await opened(page), size).toEqual(["Which rope?"]);
      await page.close();
    }
  });
});

describe("an answer", () => {
  it("has the next question open, in sight from its title on", async () => {
    await ask("Strand", "STR", FIVE);
    for (const [path, screen, answered, next] of [
      ["/p/Strand", PHONE, "First rope", "Second rope"],
      ["/p/Strand/issues?issues.waiting=true", TABLET, "Fourth rope", "Fifth rope"],
      ["/p/Strand", TABLET, "Fifth rope", "Third rope"],
    ] as const) {
      const page = await open(path, mika, low(screen));
      if (answered !== "First rope") await titleOf(page, answered).click();
      await choose(question(page, answered), "Wire");
      await expect(question(page, answered)).toHaveCount(0);
      expect(await opened(page), path).toEqual([next]);
      expect(await offFrom(0, titleOf(page, next)), path).toBeGreaterThan(-1);
      await page.close();
    }
  });

  it("is given once, however often one taps", async () => {
    await ask("Wharf", "WHA", FIVE);
    const page = await open("/p/Wharf", mika, TABLET);
    await page.clock.pauseAt(Date.now() + 1000);
    const hemp = (title: string) => question(page, title).getByRole("button", { name: /Hemp/ });
    await hemp("First rope").click();
    await expect(hemp("Second rope")).toBeVisible();
    const { x, y } = await place(hemp("Second rope"));
    const answers: string[] = [];
    page.on("request", (request) => request.method() === "POST" && answers.push(request.url()));
    await page.mouse.click(x, y);
    await page.clock.runFor(1000);
    expect(answers).toEqual([]);
    await page.mouse.click(x, y);
    await expect(question(page, "Second rope")).toHaveCount(0);
  });
});
