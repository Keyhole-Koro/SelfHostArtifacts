/** Arranging the blocks of a project's screen by hand: with a finger, with the mouse, and with the buttons for it. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Locator, Page } from "playwright";
import { BROWSER, DESK, expect, open, TABLET } from "./browser.ts";
import { bar, blocks, centre, follow, panel, place, press, project, pull, right, said } from "./project.ts";
import { type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

describe("arranging the blocks", () => {
  /** The blocks of a pane by their names, in their order. */
  const inOrder = (pane: Locator) =>
    pane.locator("[data-block] > a").evaluateAll((all) => all.map((one) => one.ariaLabel));
  const grip = (page: Page, name: string) => page.getByRole("link", { name, exact: true }).locator(".grip");
  const arrange = async (name: string, key: string, screen = DESK) => {
    await project(name, key);
    const page = await open(`/p/${name}?panel=ask`, mika, screen);
    await follow(panel(page), "Arrange the blocks");
    await expect.poll(() => inOrder(centre(page))).toEqual(["Waiting for you", "In flight", "Next up"]);
    return page;
  };

  it("is done with buttons, and undone as a whole", async () => {
    const page = await arrange("Reef", "REE");
    const tools = bar(page, "Arrange the blocks");
    await page.getByRole("link", { name: "Next up" }).press("Enter");
    await expect(tools).toContainText("Next up");
    await press(tools, "One place earlier");
    await expect.poll(() => inOrder(centre(page))).toEqual(["Waiting for you", "Next up", "In flight"]);
    await press(tools, "Right");
    await expect.poll(() => inOrder(right(page))).toEqual(["Next up"]);
    await press(tools, "Take this block off the screen");
    await expect.poll(() => inOrder(right(page))).toEqual([]);
    await follow(tools, "Done");
    await expect(said(page)).toContainText("The new arrangement is in use");
    await press(said(page), "Undo");
    await expect(blocks(centre(page))).toContainText(["Waiting for you", "Next up"]);
  });

  it("is done by pulling a block to its place", async () => {
    const page = await arrange("Cove", "COV");
    const [from, to] = [await place(grip(page, "Next up")), await place(grip(page, "Waiting for you"))];
    await pull(grip(page, "Next up"), 0, to.y - from.y - 30);
    await expect.poll(() => inOrder(centre(page))).toEqual(["Next up", "Waiting for you", "In flight"]);
    const slot = await place(right(page));
    const at = await place(grip(page, "In flight"));
    await pull(grip(page, "In flight"), slot.x - at.x, slot.y - at.y);
    await expect.poll(() => inOrder(right(page))).toEqual(["In flight"]);
    await page.reload();
    await expect.poll(() => inOrder(right(page))).toEqual(["In flight"]);
  });

  it("is done by a finger, under which nothing scrolls", async () => {
    if (BROWSER === "webkit") return; // Playwright moves a finger only through the protocol of Chromium.
    const page = await arrange("Creek", "CRE", TABLET);
    const [from, to] = [await place(grip(page, "Next up")), await place(grip(page, "Waiting for you"))];
    const finger = await page.context().newCDPSession(page);
    const touch = (type: string, y?: number) =>
      finger.send("Input.dispatchTouchEvent", {
        type: type as "touchStart",
        touchPoints: y === undefined ? [] : [{ x: from.x, y }],
      });
    await touch("touchStart", from.y);
    for (let i = 1; i <= 10; i++) await touch("touchMove", from.y + ((to.y - 30 - from.y) * i) / 10);
    await touch("touchEnd");
    await expect.poll(() => inOrder(centre(page))).toEqual(["Next up", "Waiting for you", "In flight"]);
  });
});
