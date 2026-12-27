/** Arranging the blocks of a project's screen by hand: with a finger, with the mouse, and with the buttons for it. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { answered, BROWSER, DESK, expect, hold, mayLog, open, PHONE, TABLET } from "./browser.ts";
import {
  asked,
  bar,
  blocks,
  centre,
  change,
  follow,
  left,
  panel,
  place,
  press,
  project,
  pull,
  right,
  said,
} from "./project.ts";
import { type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** The blocks of a pane by their names, in their order. */
const inOrder = (pane: Locator) =>
  pane.locator("[data-block] > a").evaluateAll((all) => all.map((one) => one.ariaLabel));
const block = (page: Page, name: string) => centre(page).getByRole("link", { name, exact: true });
const grip = (page: Page, name: string) => block(page, name).locator(".grip");
const tools = (page: Page) => bar(page, "Arrange the blocks");
/** What the finger has of the block that it holds. */
const ghost = (page: Page) => page.locator(".ghost");

/** The screen of a new project, whose blocks one can move. */
async function arrange(name: string, key: string, screen: object = DESK): Promise<Page> {
  await project(name, key);
  const page = await open(`/p/${name}?panel=ask`, mika, screen);
  await follow(panel(page), "Arrange the blocks");
  await expect.poll(() => inOrder(centre(page))).toEqual(["Waiting for you", "In review / In progress", "Next up"]);
  return page;
}

describe("the buttons for arranging", () => {
  it("move a block, take it off, and undo all of it", async () => {
    const page = await arrange("Reef", "REE");
    await block(page, "Next up").press("Enter");
    await expect(tools(page)).toContainText("Next up");
    await press(tools(page), "Up");
    await expect.poll(() => inOrder(centre(page))).toEqual(["Waiting for you", "Next up", "In review / In progress"]);
    await press(tools(page), "Right");
    await expect.poll(() => inOrder(right(page))).toEqual(["Next up"]);
    await press(tools(page), "Take off");
    await expect(said(page)).toContainText("Removed “Next up”");
    await press(said(page), "Undo");
    await expect.poll(() => inOrder(right(page)), "only that is undone").toEqual(["Next up"]);
    await press(tools(page), "Take off");
    await expect.poll(() => inOrder(right(page))).toEqual([]);
    await follow(tools(page), "Done");
    await expect(said(page)).toContainText("The new arrangement is in use");
    await press(said(page), "Undo");
    await expect(blocks(centre(page))).toContainText(["Waiting for you", "Next up"]);
  });

  it("count each press, also while the move before is on its way", async () => {
    const page = await arrange("Quay", "QUA");
    await block(page, "Waiting for you").click();
    const goOn = await hold(page, /\/front\/arrange$/);
    for (const _ of [1, 2]) await press(tools(page), "Down");
    goOn();
    await expect.poll(() => inOrder(centre(page))).toEqual(["In review / In progress", "Next up", "Waiting for you"]);
  });

  it("count each press also for whoever is done before the moves are", async () => {
    const page = await arrange("Basin", "BAS");
    await block(page, "Waiting for you").click();
    const goOn = await hold(page, /\/front\/arrange$/);
    for (const _ of [1, 2]) await press(tools(page), "Down");
    await follow(tools(page), "Done");
    goOn();
    await expect(said(page)).toContainText("The new arrangement is in use");
    await expect(blocks(centre(page))).toContainText(["Next up", "Waiting for you"]);
  });

  it("keep it in sight on a phone, where the regions stand under each other", async () => {
    const page = await arrange("Buoy", "BUO", { ...PHONE, viewport: { width: 390, height: 600 } });
    await block(page, "Next up").click();
    const isInSight = () =>
      page.evaluate(() => {
        const [it, bar] = [".chosen", ".mode"].map((one) => document.querySelector(one)!.getBoundingClientRect());
        return it!.top >= 0 && it!.bottom <= bar!.top;
      });
    for (const to of ["Left", "Right"]) {
      await press(tools(page), to);
      await expect(tools(page)).toContainText(`Moved to the ${to.toLowerCase()}`);
      expect(await isInSight(), to).toBe(true);
    }
  });
});

describe("pulling a block", () => {
  /** Takes a block by its grip and holds it there: so far from where it was, or at this height of the window. */
  async function take(page: Page, name: string, to: { down: number } | { at: number }): Promise<void> {
    const { x, y } = await place(grip(page, name));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, "at" in to ? to.at : y + to.down, { steps: 8 });
    await expect(ghost(page)).toBeVisible();
  }

  it("brings it to its new place", async () => {
    const page = await arrange("Cove", "COV");
    const [from, to] = [await place(grip(page, "Next up")), await place(grip(page, "Waiting for you"))];
    await pull(grip(page, "Next up"), 0, to.y - from.y - 30);
    await expect.poll(() => inOrder(centre(page))).toEqual(["Next up", "Waiting for you", "In review / In progress"]);
    const slot = await place(right(page));
    const at = await place(grip(page, "In review / In progress"));
    await pull(grip(page, "In review / In progress"), slot.x - at.x, slot.y - at.y);
    await expect.poll(() => inOrder(right(page))).toEqual(["In review / In progress"]);
    await page.reload();
    await expect.poll(() => inOrder(right(page))).toEqual(["In review / In progress"]);
  });

  it("has it in the hand as it was, with the same letters", async () => {
    const page = await arrange("Mooring", "MOO");
    const fact = page.locator("[data-block=now]");
    const { x, y } = await place(fact.locator(".grip"));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y);
    const width = (what: Locator) => what.locator(".as-is").evaluate((it) => (it as HTMLElement).offsetWidth);
    expect(await width(ghost(page))).toBe(await width(fact.first()));
    await page.mouse.up();
  });

  it("goes on with the next one while the last is on its way", async () => {
    const page = await arrange("Pier", "PIE");
    const goOn = await hold(page, /\/front\/arrange$/);
    const top = (await place(grip(page, "Waiting for you"))).y - 30;
    for (const name of ["In review / In progress", "Next up"]) {
      await take(page, name, { at: top });
      await page.mouse.up();
    }
    await take(page, "Waiting for you", { down: 30 });
    const both = answered(page, /\/p\/Pier\?arrange/, 2);
    goOn();
    await both;
    await expect(ghost(page)).toBeVisible();
    await page.mouse.up();
    await page.reload();
    await expect.poll(() => inOrder(centre(page))).toEqual(["Next up", "In review / In progress", "Waiting for you"]);
  });

  it("leaves alone what somebody else has moved or taken off meanwhile", async () => {
    const page = await arrange("Haven", "HAV");
    const goOn = await hold(page, /\/front\/arrange$/);
    const top = (await place(grip(page, "Waiting for you"))).y - 30;
    for (const name of ["In review / In progress", "Next up"]) {
      await take(page, name, { at: top });
      await page.mouse.up();
    }
    await take(page, "In review / In progress", { down: 30 });
    await change("Haven", 0, [{ put: { id: "ask" }, in: "right" }, { take_out: "work" }], asked);
    goOn();
    await expect(ghost(page)).toHaveCount(0);
    await page.mouse.up();
    await expect.poll(() => inOrder(centre(page))).toEqual(["Next up"]);
    await expect.poll(() => inOrder(right(page))).toEqual(["Waiting for you"]);
  });

  it("is given up on Escape, which closes nothing then", async () => {
    const page = await arrange("Dock", "DOC");
    await take(page, "Next up", { down: -300 });
    await page.keyboard.press("Escape");
    await expect(ghost(page)).toHaveCount(0);
    await page.mouse.move(0, 0);
    await page.mouse.up();
    expect(await inOrder(centre(page))).toEqual(["Waiting for you", "In review / In progress", "Next up"]);
    await expect(tools(page)).toBeVisible();
    await expect(page).not.toHaveURL(/block=/);
  });

  it("scrolls the pane at its edge, and lands where the line is then", async () => {
    const page = await arrange("Strand", "STR", { ...TABLET, viewport: { width: 1194, height: 420 } });
    const { y, height } = (await centre(page).boundingBox())!;
    await take(page, "Waiting for you", { at: y + height - 30 });
    await expect(page.locator("main > .here:last-child")).toHaveCount(1);
    await page.mouse.up();
    await expect.poll(() => inOrder(centre(page))).toEqual(["In review / In progress", "Next up", "Waiting for you"]);
  });

  it("scrolls a phone above the bar, which covers its lower edge", async () => {
    const page = await arrange("Wharf", "WHA", PHONE);
    await take(page, "Waiting for you", { at: (await tools(page).boundingBox())!.y - 30 });
    const below = () =>
      page.locator(".arranging").evaluate((all) => all.scrollHeight - all.clientHeight - all.scrollTop);
    await expect.poll(below).toBeLessThan(2);
  });

  it("puts it back when that cannot be sent", async () => {
    const page = await arrange("Delta", "DEL");
    mayLog(/Failed to load resource/);
    await page.context().setOffline(true);
    await pull(grip(page, "Next up"), 0, -300);
    await expect(said(page)).toHaveText("No answer from the site. Check your connection.");
    expect(await inOrder(centre(page))).toEqual(["Waiting for you", "In review / In progress", "Next up"]);
  });
});

describe("pulling a block with a finger", { skip: BROWSER === "webkit" }, () => {
  /** Touches the screen, with a finger or the thumb (1). Playwright does that only through the protocol of Chromium. */
  async function hand(page: Page) {
    const protocol = await page.context().newCDPSession(page);
    return (type: "touchStart" | "touchMove" | "touchEnd", ...touchPoints: { x: number; y: number; id?: number }[]) =>
      protocol.send("Input.dispatchTouchEvent", { type, touchPoints });
  }

  it("scrolls nothing", async () => {
    const page = await arrange("Creek", "CRE", TABLET);
    const touch = await hand(page);
    const [from, to] = [await place(grip(page, "Next up")), await place(grip(page, "Waiting for you"))];
    await touch("touchStart", from);
    for (let i = 1; i <= 10; i++) await touch("touchMove", { x: from.x, y: from.y + ((to.y - 30 - from.y) * i) / 10 });
    await touch("touchEnd");
    await expect.poll(() => inOrder(centre(page))).toEqual(["Next up", "Waiting for you", "In review / In progress"]);
  });

  it("does not mind a thumb that rests on the screen", async () => {
    const page = await arrange("Shoal", "SHO", TABLET);
    const touch = await hand(page);
    const thumb = { ...(await place(left(page))), id: 1 };
    const [from, to] = [await place(grip(page, "Next up")), await place(grip(page, "Waiting for you"))];
    const finger = { x: from.x, y: to.y - 30, id: 0 };
    await touch("touchStart", from);
    await touch("touchMove", finger);
    await touch("touchStart", finger, thumb);
    await touch("touchMove", finger, { ...thumb, y: thumb.y + 9 });
    await touch("touchEnd", { ...thumb, y: thumb.y + 9 });
    await expect(ghost(page)).toBeVisible();
    await touch("touchEnd");
    await expect.poll(() => inOrder(centre(page))).toEqual(["Next up", "Waiting for you", "In review / In progress"]);
  });
});
