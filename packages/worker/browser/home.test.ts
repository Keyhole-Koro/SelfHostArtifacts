/** The first screen of the site: answering what waits, and going on to a project. */
import { beforeAll, describe, it } from "@codesk/testing";
import type { Page } from "playwright";
import { browserPost } from "../test/support/helpers.ts";
import { env } from "../test/support/runtime.ts";
import { DESK, expect, open, PHONE } from "./browser.ts";
import { problems } from "./checks.ts";
import { press, said } from "./project.ts";
import { issue, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  await issue("Which rope?", { decision: "Hemp or steel?", choices: ["Hemp", "Steel"] });
  await issue("Which day?", { project: "Lantern", key: "LAN", decision: "When do we light it?" });
  await issue("Paint the pier", { state: "in_progress" });
  await published("Map of the harbour", "# Map\n\nEast is right.", { project: "Harbor" });
});

const questions = (page: Page) => page.getByRole("main").locator("details.q");
const cardsOf = (page: Page) => page.getByRole("main").getByRole("navigation", { name: "Projects" });
const opened = (page: Page) => page.getByRole("main").locator("details.q[open]");

describe("home", () => {
  it("shows one question at a time, and the next one when that is answered", async () => {
    const page = await open("/", mika);
    await expect(questions(page)).toHaveCount(2);
    await expect(opened(page)).toHaveCount(1);
    await expect(opened(page)).toContainText("Hemp or steel?");
    await opened(page)
      .getByRole("button", { name: /^\d Steel/ })
      .click();
    await expect(questions(page)).toHaveCount(1);
    await expect(page).toHaveURL(/\/(\?.*)?$/);
    await expect(opened(page)).toContainText("When do we light it?");
    await opened(page).getByRole("textbox").fill("On Friday.");
    await opened(page).getByRole("button", { name: "Answer" }).click();
    await expect(page.getByRole("main")).toContainText("Nothing waits for your answer.");
  });

  it("takes an answer back, and has its question open again", async () => {
    const key = await issue("Which bell?", {
      decision: "Brass or iron?",
      choices: ["Brass", "Iron"],
      priority: "urgent",
    });
    const page = await open("/", mika, PHONE);
    await opened(page).getByRole("button", { name: /Iron/ }).click();
    await expect(said(page)).toHaveText(`${key} is answered: “Iron”Undo`);
    await expect(opened(page)).toHaveCount(0);
    await press(said(page), "Undo");
    await expect(opened(page)).toContainText("Brass or iron?");
    await opened(page).getByRole("button", { name: /Brass/ }).click();
    await expect(said(page)).toHaveText(`${key} is answered: “Brass”Undo`);
  });

  it("stays where one is after an answer, with the next question from its title on", async () => {
    for (const title of ["Which mast?", "Which flag?"])
      await issue(title, { decision: "Red or blue?\n\n".repeat(9), choices: ["Red", "Blue"] });
    const page = await open("/", mika, { ...PHONE, viewport: { width: 390, height: 500 } });
    let loads = 0;
    page.on("load", () => loads++);
    const red = opened(page).getByRole("button", { name: /^\d Red/ });
    await red.click();
    await expect(opened(page).getByText("Which flag?")).toBeInViewport({ ratio: 1 });
    await red.click();
    await expect(page.getByRole("main")).toContainText("Nothing waits for your answer.");
    expect(loads).toBe(0);
  });

  it("leads to a project by its card, and to the issue by its key", async () => {
    await issue("Which sail?", { decision: "The red one?" });
    const page = await open("/", mika);
    await page.getByRole("link", { name: /HAR-\d+$/ }).click();
    await expect(page.getByRole("heading", { name: "Which sail?" })).toBeVisible();
    await page.goBack();
    await cardsOf(page)
      .getByRole("link", { name: /^Harbor/ })
      .click();
    await expect(page).toHaveURL(/\/p\/Harbor$/);
  });

  it("says the day that it is for whoever looks, wherever that is", async () => {
    await env.DB.prepare("update artifacts set updated_at = '2026-12-24T23:30:00.000Z'").run();
    for (const [timezoneId, time] of [
      ["Asia/Tokyo", "Dec 25"],
      ["America/New_York", "Dec 24"],
    ]) {
      const page = await open("about:blank", mika, { ...DESK, timezoneId: timezoneId!, locale: "en-US" });
      await page.clock.install({ time: new Date("2027-01-10T03:00:00Z") });
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        timezoneId === "Asia/Tokyo" ? /January 10|Jan 10/ : /January 9|Jan 9/,
      );
      await expect(page.locator(".latest time").first()).toHaveText(new RegExp(time!));
    }
  });

  it("has the urgent first, then the news, what waits, what is to be received and the pages, with no gap for what is not there", async () => {
    const order = async (size: typeof DESK) => {
      const page = await open("/", mika, size);
      return page.evaluate(() => {
        const sheets = [...document.querySelectorAll(".home > :not(.head, .cards)")].map((sheet) => {
          const { top, bottom } = sheet.getBoundingClientRect();
          return { name: sheet.classList.item(sheet.classList.length - 1), top, bottom };
        });
        sheets.sort((a, b) => a.top - b.top);
        const from = document.querySelector(".home > .head")!.getBoundingClientRect().bottom;
        const cards = document.querySelector(".home > .cards")!.getBoundingClientRect();
        const isBeside = cards.left > innerWidth / 2;
        return {
          names: sheets.map(({ name }) => name),
          gaps: sheets.flatMap(({ top }, i) =>
            !isBeside && sheets[i]!.name === "latest" ? [] : Math.round(top - (sheets[i - 1]?.bottom ?? from)),
          ),
        };
      });
    };
    await issue("Which knot?", { decision: "This one?" });
    await issue("Mend the rails", { state: "in_review" });
    expect(await order(DESK)).toEqual({ names: ["waiting", "to-review", "latest"], gaps: [0, 10, 10] });
    expect(await order(PHONE)).toEqual({ names: ["waiting", "to-review", "latest"], gaps: [0, 10] });
    await published("Morning paper", "<p>Wind.</p>", { labels: ["news"], closed: true, description: "The mast is up" });
    const mast = await issue("The mast has a crack");
    await browserPost(`/issues/${mast}`, mika.cookie, { csrf: mika.csrf, priority: "urgent" });
    const names = ["alarms", "news", "waiting", "to-review", "latest"];
    expect(await order(DESK)).toEqual({ names, gaps: [0, 10, 10, 10, 10] });
    expect(await order(PHONE)).toEqual({ names, gaps: [0, 10, 10, 10] });
  });

  it("has all of it on a phone, and nothing beyond its edge", async () => {
    const page = await open("/", mika, PHONE);
    await expect(cardsOf(page)).toBeVisible();
    expect(await problems(page, { byFinger: true })).toEqual([]);
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });
});
