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

describe("the bar of a phone, for somebody who reads with large letters", () => {
  /** How the names of the bar lie: whether one is cut or runs into its neighbour, and how many can be seen. */
  const names = (page: Page) =>
    page.locator(".dock").evaluate((bar) => {
      const places = [...bar.querySelectorAll("a")];
      const spans = places.map((place) => place.querySelector<HTMLElement>("span:not([class])")!);
      // A name that is put away is cut down to nothing: it is still read out.
      const seen = spans.filter((span) => getComputedStyle(span).clipPath === "none");
      const fits = seen.every((span) => {
        const [name, place] = [span.getBoundingClientRect(), span.parentElement!.getBoundingClientRect()];
        return name.left >= place.left && name.right <= place.right;
      });
      return {
        places: places.length,
        seen: seen.length,
        fits,
        wide: document.documentElement.scrollWidth - innerWidth,
      };
    });

  for (const lang of ["en", "ja"] as const)
    it(`shows the signs alone when the names have no room, and never a name that is cut: ${lang}`, async () => {
      await project("Harbor", "HAR");
      const boat = await published("Boat", "# Boat\n\nIt is red.", { project: "Harbor" });
      const page = await open(boat, mika, lang === "en" ? PHONE : { ...PHONE, locale: "ja-JP" });
      expect(await names(page)).toEqual({ places: 5, seen: 5, fits: true, wide: 0 });
      for (const [percent, seen] of [
        [125, 5],
        [150, 0],
        [200, 0],
      ] as const) {
        await page.addStyleTag({ content: `html { font-size: ${percent}% !important }` });
        await expect
          .poll(() => names(page), `letters at ${percent} %`)
          .toEqual({ places: 5, seen, fits: true, wide: 0 });
        // Each place is as easy to hit as before, and says what it is.
        for (const place of await page.locator(".dock a").all()) {
          const { width, height } = (await place.boundingBox())!;
          expect(Math.min(width, height)).toBeGreaterThanOrEqual(40);
          expect(await place.textContent()).toMatch(/\S/);
        }
      }
      await expect(
        page.locator(".dock").getByRole("link", { name: lang === "en" ? "This page" : "このページ" }),
      ).toBeVisible();
    });
});

describe("the board of a project on a phone", () => {
  it("is at the column that one was looking at when the phone is turned on its side, and turned back", async () => {
    await project("Pier", "PIE");
    const page = await open("/p/Pier/issues?as=board", mika, PHONE);
    const board = page.locator(".board");
    /** The columns by their names, each with how far it is from the left edge of the window. */
    const columns = () =>
      page
        .locator(".column")
        .evaluateAll((all) =>
          all.map((one) => [
            one.querySelector("h3")?.textContent?.trim(),
            Math.round(one.getBoundingClientRect().left),
          ]),
        );
    const first = async () => (await columns()).find(([, left]) => Number(left) >= 0)?.[0];
    /** The window has told the screen of its size: Safari's engine does so with the next picture. */
    const drawn = () =>
      page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect((await columns()).length).toBeGreaterThan(3);
    const third = (await columns())[2]![0];
    // A finger comes down on the board and moves it to the third column.
    const touch = () => page.locator(".column h3").filter({ visible: true }).last().tap();
    await touch();
    await board.evaluate((one) => one.scrollTo({ left: 2 * one.clientWidth * 0.86, behavior: "instant" }));
    await expect.poll(first).toBe(third);
    await drawn();
    const upright = await columns();
    for (let turn = 0; turn < 2; turn++) {
      await page.setViewportSize({ width: 844, height: 390 });
      await expect.poll(() => board.evaluate((one) => one.clientWidth)).toBeGreaterThan(700);
      await drawn();
      await page.setViewportSize(PHONE.viewport);
      await expect.poll(columns).toEqual(upright);
    }
    // Where one has gone on its side is where one is, upright again.
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => board.evaluate((one) => one.clientWidth)).toBeGreaterThan(700);
    await drawn();
    await touch();
    await board.evaluate((one) => one.scrollTo({ left: 0, behavior: "instant" }));
    await expect.poll(() => board.evaluate((one) => one.scrollLeft)).toBe(0);
    await page.setViewportSize(PHONE.viewport);
    await expect.poll(first).toBe((await columns())[0]![0]);
    await expect.poll(async () => (await columns())[0]![1]).toBe(upright[2]![1]);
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
