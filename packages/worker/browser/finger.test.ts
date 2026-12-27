/** What a finger meets on a phone and a tablet, on every kind of screen: where things are for it, and how large. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { expect, open, PHONE, TABLET } from "./browser.ts";
import { textOf } from "./page.ts";
import { dock, left, project, UPRIGHT } from "./project.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

describe("the bar of a phone", () => {
  it("has Menu at the same spot in a project, on a page and on an issue: a second tap there opens it again", async () => {
    await project("Harbor", "HAR");
    const page = await open("/p/Harbor", mika, PHONE);
    const menu = dock(page).getByRole("link", { name: "Menu" });
    const spot = (await menu.boundingBox())!;
    const [x, y] = [spot.x + spot.width / 2, spot.y + spot.height / 2];
    await page.touchscreen.tap(x, y);
    await expect(left(page)).toBeInViewport();
    await left(page).getByRole("link", { name: "Map of the harbour" }).first().tap();
    await expect(page).toHaveURL(/\/a\/\w+$/);
    await expect(left(page)).toBeHidden();
    // Whoever goes on from here by the Menu has it under the thumb.
    await page.touchscreen.tap(x, y);
    await expect(page).toHaveURL(/\/a\/\w+#left$/);
    await expect(left(page)).toBeInViewport();
    await page.goto("/issues/HAR-1");
    expect((await menu.boundingBox())!.x).toBe(spot.x);
  });

  it("opens the Menu with a double tap, and not the row of it that comes up under the thumb", async () => {
    await project("Quay", "QUA");
    const guide = await published("Guide to the quay", "# Guide\n\nStart here.", { project: "Quay" });
    for (const title of ["Berths", "Cranes", "Lamps", "Ropes", "Sheds", "Tides"])
      await published(title, `# ${title}\n\nA page.`, { project: "Quay", parent: guide.slice(3) });
    const page = await open(guide, mika, PHONE);
    const spot = (await dock(page).getByRole("link", { name: "Menu" }).boundingBox())!;
    const [x, y] = [spot.x + spot.width / 2, spot.y + spot.height / 2];
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(120);
    // What lies there now is a row of the sheet, or what closes it: the second tap was on its way to the bar.
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(400);
    await expect(page).toHaveURL(new RegExp(`${guide}#left$`));
    await expect(left(page)).toBeInViewport();
    // Whoever has read the sheet presses what they mean.
    await page.waitForTimeout(300);
    await page.touchscreen.tap(x, y);
    await expect(page).not.toHaveURL(new RegExp(`${guide}(#left)?$`));
  });
});

/** The keyboard comes up over the lower part of the window, so high, as the browser of a phone or a tablet tells it. */
const keysUp = (page: Page, high: number) =>
  page.evaluate((high) => {
    Object.defineProperty(visualViewport, "height", { get: () => innerHeight - high, configurable: true });
    visualViewport?.dispatchEvent(new Event("resize"));
  }, high);

describe("the keyboard of a tablet or a phone, in the text of a page", () => {
  const lines = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} about the tide and the harbour.`).join("\n\n");
  /** How far the caret is above the keys. Less than nothing: under them. */
  const room = (page: Page) =>
    page.evaluate(() => {
      const caret = getSelection()!.getRangeAt(0).getBoundingClientRect();
      return caret.top < 0 ? -1 : visualViewport!.height - caret.bottom;
    });

  for (const [size, screen, high] of [
    ["a tablet", TABLET, 420],
    ["an upright tablet", UPRIGHT, 330],
    ["a phone", PHONE, 336],
  ] as const)
    it(`leaves the line in sight that was tapped, before a letter is written: on ${size}`, async () => {
      const boat = await published("Boat", `# Boat\n\n${lines}\n`);
      const page = await open(`${boat}/edit`, mika, screen);
      await expect(textOf(page)).toBeVisible();
      // The last line of those in sight: the keys come up over it.
      const low = await textOf(page).evaluate((text) => {
        const seen = [...text.children].filter((one) => one.getBoundingClientRect().bottom < innerHeight - 60);
        return seen.at(-1)!.textContent;
      });
      const line = textOf(page).getByText(low, { exact: true });
      const at = (await line.boundingBox())!;
      expect(at.y).toBeGreaterThan(screen.viewport.height - high);
      await page.touchscreen.tap(at.x + 40, at.y + at.height / 2);
      await expect(textOf(page)).toBeFocused();
      // The keys of a device come up a while after the tap, when the text knows where its caret is.
      await page.waitForTimeout(150);
      await keysUp(page, high);
      await expect(page.locator(".app")).toHaveClass(/typing/);
      await expect.poll(() => room(page)).toBeGreaterThan(0);
      // And it is the line that was tapped still.
      await page.keyboard.type("X");
      const written = textOf(page).locator("p", { hasText: "X" });
      await expect(written).toBeInViewport();
      expect((await written.textContent())?.replace("X", "")).toBe(low);
      expect(await room(page)).toBeGreaterThan(0);
    });
});
