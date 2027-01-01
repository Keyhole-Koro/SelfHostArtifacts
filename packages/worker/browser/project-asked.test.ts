/** The questions that wait, one under the other: opening them, and answering one after the other. */
import { beforeAll, describe, it } from "@codesk/testing";
import type { Locator, Page } from "playwright";
import { comeBack, DESK, expect, open, PHONE, TABLET } from "./browser.ts";
import {
  askAtTheRight,
  asked,
  beside,
  centre,
  change,
  choose,
  panel,
  place,
  press,
  project,
  said,
  send,
  titles,
  UPRIGHT,
} from "./project.ts";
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
    await expect(beside(page, "DOC-1")).toBeVisible();
    expect(await opened(page)).toEqual([]);
    expect((await place(row)).y).toBe(y);
  });

  it("that comes after one has folded them all is folded as well, however urgent it is", async () => {
    await project("Cove", "COV");
    const page = await open("/p/Cove", mika);
    await titleOf(page, "Which rope?").click();
    const urgent = { project: "Cove", key: "COV", decision: "When?", choices: ["Friday"], priority: "urgent" };
    await issue("Which day?", urgent);
    await comeBack(page);
    await expect(questions(page).first()).toContainText("Which day?");
    expect(await opened(page)).toEqual([]);
  });

  it("is open where one sees it, wherever the questions stand, and in a narrow window above all else", async () => {
    await project("Pier", "PIE");
    await change("Pier", 0, askAtTheRight, asked);
    for (const [size, screen] of Object.entries(SIZES)) {
      const page = await open("/p/Pier", mika, screen);
      expect(await opened(page), size).toEqual(["Which rope?"]);
      const [first] = await centre(page).locator(".block:visible").all();
      await expect(first!, size).toContainText(
        size === "desk" || size === "tablet" ? "Repair the crane" : "Which rope?",
      );
      await page.close();
    }
  });

  it("is one press away while something else stands in its place, and nothing moves for that", async () => {
    await project("Slope", "SLO");
    await change("Slope", 0, askAtTheRight, asked);
    const page = await open("/p/Slope", mika, TABLET);
    const back = page.getByRole("banner").getByText("Waiting for you");
    await expect(back).toBeHidden();
    const row = centre(page).getByRole("link", { name: "Repair the crane" });
    const { y } = await place(row);
    await row.click();
    await expect(beside(page, "SLO-1")).toBeVisible();
    expect((await place(row)).y).toBe(y);
    await back.click();
    await expect(titleOf(page, "Which rope?")).toBeVisible();
    await expect(back).toBeHidden();
    await page.getByRole("button", { name: "Right pane" }).click();
    await expect(titleOf(page, "Which rope?")).toBeHidden();
    await back.click();
    await expect(titleOf(page, "Which rope?")).toBeVisible();
  });

  it("is so too at the left, where the panel takes the room of that pane", async () => {
    await project("Fjord", "FJO");
    await change("Fjord", 0, [{ put: { id: "ask" }, in: "left" }], asked);
    const page = await open("/p/Fjord?panel=ask", mika, { viewport: { width: 1080, height: 800 } });
    const back = page.getByRole("banner").getByText("Waiting for you");
    await expect(titleOf(page, "Which rope?")).toBeHidden();
    await back.click();
    await expect(titleOf(page, "Which rope?")).toBeVisible();
    await expect(back).toBeHidden();
    await page.setViewportSize({ width: 1194, height: 800 });
    await page.goto("/p/Fjord?panel=ask");
    await expect(titleOf(page, "Which rope?"), "with room for both").toBeVisible();
    await expect(back).toBeHidden();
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
});

describe("the last answer", () => {
  it("leaves a list that says that nothing waits, and leads on to the open issues", async () => {
    await ask("Skerry", "SKE", ["Only rope"]);
    const page = await open("/p/Skerry/issues?issues.waiting=true", mika);
    await choose(question(page, "Only rope"), "Wire");
    await expect(said(page)).toContainText("SKE-1 is answered");
    await expect(centre(page).getByText("Nothing waits for your answer.")).toBeVisible();
    await expect(centre(page).getByText("Nothing fits.")).toHaveCount(0);
    await centre(page).getByRole("link", { name: "Show the open issues" }).click();
    await expect(page).toHaveURL(/\/p\/Skerry\/issues$/);
    await expect.poll(() => titles(page)).toContain("Only rope");
  });
});

describe("an answer that is taken back", () => {
  it("in the line that says so has its question open again, in sight", async () => {
    await ask("Sluice", "SLU", FIVE);
    for (const path of ["/p/Sluice", "/p/Sluice/issues?issues.waiting=true"]) {
      const page = await open(path, mika, low(PHONE));
      await titleOf(page, "Second rope").click();
      await choose(question(page, "Second rope"), "Wire");
      await expect(said(page)).toHaveText("SLU-2 is answered: “Wire”Undo");
      await expect(question(page, "Second rope")).toHaveCount(0);
      expect(await opened(page), path).toEqual(["Third rope"]);
      await press(said(page), "Undo");
      await expect(said(page)).toHaveText("Undone");
      expect(await opened(page), path).toEqual(["Second rope"]);
      await expect(titleOf(page, "Second rope"), path).toBeInViewport({ ratio: 1 });
      await page.close();
    }
  });
});

describe("a double tap", () => {
  /** At what the first tap brings under the finger, the second does nothing. After a look at it one means it. */
  async function isMeantOnce(page: Page, first: () => Promise<void>, second: Locator): Promise<void> {
    await page.clock.pauseAt(Date.now() + 1000);
    await first();
    await second.scrollIntoViewIfNeeded(); // which waits until it has come to its place
    const { x, y } = await place(second);
    const sent: string[] = [];
    page.on("request", (request) => request.method() === "POST" && sent.push(request.url()));
    page.on("popup", (other) => sent.push(other.url()));
    await page.mouse.click(x, y);
    await page.clock.runFor(1000);
    expect(sent).toEqual([]);
    await page.mouse.click(x, y);
    await expect.poll(() => sent).toHaveLength(1);
  }
  const hemp = (where: Locator) => where.getByRole("button", { name: /Hemp/ });

  it("on an answer does not answer what is asked next", async () => {
    await ask("Wharf", "WHA", FIVE);
    const list = await open("/p/Wharf", mika, TABLET);
    await isMeantOnce(list, () => hemp(question(list, "First rope")).click(), hemp(question(list, "Second rope")));

    await project("Slip", "SLI");
    await send("/issues/SLI-3/comments", { body: "Which colour?", ask: true, choices: ["Red", "Blue"] });
    const page = await open("/p/Slip?open=SLI-3", mika);
    const pane = beside(page, "SLI-3");
    await isMeantOnce(page, () => hemp(pane).click(), pane.getByRole("button", { name: /Red/ }));
  });

  it("on what opens a question does not answer it", async () => {
    await ask("Creek", "CRE", FIVE);
    const list = await open("/p/Creek", mika);
    await isMeantOnce(list, () => titleOf(list, "Second rope").click(), hemp(question(list, "Second rope")));

    const page = await open("/p/Creek/issues", mika, PHONE);
    const row = centre(page).getByRole("link", { name: "First rope" });
    await isMeantOnce(page, () => row.click(), hemp(beside(page, "CRE-1")));
  });

  it("on what opens an issue in review does not go on to what was made, or to its pull request", async () => {
    const key = await issue("Paint the pier", { project: "Shoal", key: "SHO", state: "in_review" });
    const url = "https://github.com/x/shoal/pull/7";
    const pull = { url, title: key, state: "open", branch: "pier", body: "", into_default: true, by: "sam" };
    await send("/issues/pulls", { pulls: [pull] });
    const open7 = async () => {
      const page = await open("/p/Shoal/issues", mika, PHONE);
      await page.context().route(url, (route) => route.fulfill({ body: "Pull request 7" }));
      return { page, row: centre(page).getByRole("link", { name: "Paint the pier" }) };
    };
    const first = await open7();
    const toPull = beside(first.page, key).locator(".review").getByText("View PR");
    await isMeantOnce(first.page, () => first.row.click(), toPull);
  });

  it("on what takes a sentence for an agent back leaves the next one there", async () => {
    await project("Jetty", "JET");
    const page = await open("/p/Jetty?panel=ask", mika, TABLET);
    await page.clock.install();
    const [first, second] = ["Put the map", "Hide the boats"].map((wish) =>
      panel(page).getByRole("listitem").filter({ hasText: wish }).getByRole("button", { name: "Take away" }),
    ) as [Locator, Locator];
    for (const wish of ["Put the map", "Hide the boats"]) {
      await panel(page).getByRole("textbox").fill(wish);
      await press(panel(page), "Send");
      await expect(panel(page).getByRole("textbox")).toHaveValue("");
    }
    const takeBack = async () => {
      await first.click();
      await expect(first).toHaveCount(0);
    };
    await isMeantOnce(page, takeBack, second);
  });
});
