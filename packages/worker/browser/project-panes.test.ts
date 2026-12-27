/** The panes of a project: folded, as sheets on a phone, and in a window that changes its size. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, ViewportSize } from "playwright";
import { BROWSER, expect, hold, holdAnswer, open, PHONE } from "./browser.ts";
import {
  asked,
  beside,
  centre,
  change,
  choose,
  dock,
  finger,
  follow,
  heading,
  left,
  place,
  places,
  press,
  project,
  pull,
  rail,
  said,
  UPRIGHT,
} from "./project.ts";
import { issue, type Person, person } from "./seed.ts";

/** How light something is as it is drawn on the ground of the screen, of 255. */
const lightness = (it: Locator): Promise<number> =>
  it.evaluate((element) => {
    const canvas = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D;
    for (const drawn of [document.body, element]) {
      canvas.fillStyle = getComputedStyle(drawn).backgroundColor;
      canvas.fillRect(0, 0, 1, 1);
    }
    return canvas.getImageData(0, 0, 1, 1).data[0] as number;
  });

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

describe("a sheet on a phone", () => {
  it("is open when the address names it", async () => {
    await project("Strand", "STR");
    for (const [name, sheet] of [
      ["left", left],
      ["projects", rail],
    ] as const) {
      const page = await open(`/p/Strand#${name}`, mika, PHONE);
      await expect(sheet(page)).toBeInViewport();
      await page.close();
    }
  });

  it("can be pulled down", async () => {
    await project("Basin", "BAS");
    await project("Inlet", "INL");
    const page = await open("/p/Basin", mika, PHONE);
    await expect(left(page)).toBeHidden();
    await follow(dock(page), "Menu");
    await expect(left(page).getByText("Map of the harbour")).toBeInViewport();
    await pull(left(page).getByRole("link", { name: "Close" }), 0, 220);
    await expect(left(page)).toBeHidden();

    await centre(page).getByRole("link", { name: "Repair the crane" }).click();
    await expect(beside(page, "BAS-1")).toBeInViewport();
    await pull(beside(page, "BAS-1").getByRole("link", { name: "Close" }).first(), 0, 260);
    await expect(beside(page, "BAS-1")).toHaveCount(0);

    await page.getByRole("banner").getByRole("link", { name: "Basin" }).click();
    await follow(rail(page), "Inlet");
    await expect(page).toHaveURL(/\/p\/Inlet$/);
  });

  it("closes when something in it is chosen, and the way back leads to where it was opened", async () => {
    await project("Harbor", "HAR");
    const page = await open("/p/Harbor", mika, PHONE);
    await follow(dock(page), "Menu");
    await follow(left(page), "Issues");
    await expect(heading(page, "Issues")).toBeVisible();
    await expect(left(page)).toBeHidden();
    await follow(centre(page), "Paint the pier");
    await expect(beside(page, "HAR-2")).toBeInViewport();
    await page.goBack();
    await expect(beside(page, "HAR-2")).toHaveCount(0);
    await page.goBack();
    await expect(heading(page, "Waiting for you")).toBeVisible();
    await expect(left(page)).toBeHidden();
    await expect(page).toHaveURL(/\/p\/Harbor$/);
    await page.goForward();
    await expect(heading(page, "Issues")).toBeVisible();
  });

  it("closes in place when its address has opened it, and needs no network for that", async () => {
    await project("Dock", "DOC");
    const page = await open("/p/Dock#left", mika, PHONE);
    await page.context().setOffline(true);
    await page.keyboard.press("Escape");
    await expect(left(page)).toBeHidden();
    await expect(page).toHaveURL(/\/p\/Dock$/);
    await follow(dock(page), "Menu");
    await expect(left(page)).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(left(page)).toBeHidden();
    await expect(page).toHaveURL(/\/p\/Dock$/);
  });

  it("closes with a press at its upper edge, also when the hand is not quite still", async () => {
    await project("Lagoon", "LAG");
    const page = await open("/p/Lagoon#left", mika, PHONE);
    await pull(left(page).getByRole("link", { name: "Close" }), 1, 3);
    await expect(left(page)).toBeHidden();
  });

  it("has room for its menu, also when it has little else", async () => {
    await project("Sound", "SOU");
    const page = await open("/p/Sound?open=SOU-2", mika, PHONE);
    await beside(page, "SOU-2").locator("summary", { hasText: "Not begun" }).click();
    const last = beside(page, "SOU-2").getByRole("button", { name: "Canceled" });
    await expect(last).toBeInViewport({ ratio: 1 });
    await last.click();
    await expect(said(page)).toContainText("SOU-2 is now in “Canceled”");
  });

  it("leads where one goes in it, also while one still waits for the way back", async () => {
    await project("Fjord", "FJO");
    const page = await open("/p/Fjord", mika, PHONE);
    await follow(dock(page), "Issues");
    await expect(heading(page, "Issues")).toBeVisible();
    await page.reload(); // It has not kept the screen before any more.
    await hold(page, /\/p\/Fjord$/);
    await page.goBack();
    await follow(dock(page), "Menu");
    await follow(left(page), "Pages");
    await expect(heading(page, "Pages")).toBeVisible();
    await expect(page).toHaveURL(/\/pages$/);
    await expect(left(page)).toBeHidden();
  });

  it("is not there any more when one comes back from another project", async () => {
    await project("Pier", "PIE");
    await project("Wharf", "WHA");
    const page = await open("/p/Pier", mika, PHONE);
    await page.getByRole("banner").getByRole("link", { name: "Pier" }).click();
    await follow(rail(page), "Wharf");
    await expect(page).toHaveURL(/\/p\/Wharf$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/p\/Pier$/);
    await expect(rail(page)).toBeHidden();
  });
});

describe("the sheet of an issue under a finger", { skip: BROWSER !== "chromium" }, () => {
  /** How far down its upper edge is. */
  const top = async (sheet: Locator) => Math.round((await sheet.boundingBox())!.y);

  it("is pulled down by its head too, and comes back when it is let go early", async () => {
    await project("Mole", "MOL");
    const page = await open("/p/Mole/issues", mika, PHONE);
    await centre(page).getByRole("link", { name: "Repair the crane" }).tap();
    const sheet = beside(page, "MOL-1");
    await expect(sheet).toBeInViewport();
    const from = await place(sheet.getByRole("heading", { name: "Repair the crane" }));
    const rest = await top(sheet);
    const hand = await finger(page);
    await hand.put(from);
    await hand.move(from, { x: from.x, y: from.y + 40 });
    // A browser gives the first of the way to nobody, until it knows that this is no press.
    await expect.poll(() => top(sheet), "it follows the finger").toBeGreaterThan(rest + 10);
    expect(await top(sheet)).toBeLessThanOrEqual(rest + 40);
    await hand.lift();
    await expect.poll(() => top(sheet)).toBe(rest);

    await hand.put(from);
    await hand.move(from, { x: from.x + 6, y: from.y + 150 });
    await hand.lift();
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/\/p\/Mole\/issues$/);
    await expect(centre(page).getByRole("link", { name: "Repair the crane" })).toBeInViewport();
  });

  it("is scrolled by a finger that goes up on its head, and what one presses there is pressed", async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} about the tide.`).join("\n\n");
    const key = await issue("Read the tide tables", { project: "Spit", key: "SPI", body: lines });
    const page = await open(`/p/Spit/issues?open=${key}`, mika, PHONE);
    const sheet = beside(page, key);
    await expect(sheet).toBeInViewport();
    const from = await place(sheet.getByRole("heading", { name: "Read the tide tables" }));
    const rest = await top(sheet);
    const hand = await finger(page);
    await hand.put(from);
    await hand.move(from, { x: from.x, y: from.y - 120 });
    await hand.lift();
    await expect.poll(() => sheet.evaluate((one) => one.scrollTop)).toBeGreaterThan(50);
    expect(await top(sheet)).toBe(rest);
    // Where it is scrolled, a finger that goes down scrolls it back, and pulls nothing.
    const lower = { x: from.x, y: rest + 60 };
    await hand.put(lower);
    await hand.move(lower, { x: lower.x, y: lower.y + 150 });
    await hand.lift();
    await expect(sheet).toBeVisible();
    await expect.poll(() => top(sheet)).toBe(rest);

    await sheet.evaluate((one) => one.scrollTo(0, 0));
    await sheet.locator("summary", { hasText: "Not begun" }).tap();
    await expect(sheet.getByRole("button", { name: "Canceled" })).toBeVisible();
  });
});

describe("a phone on its side", { skip: BROWSER === "webkit" }, () => {
  it("has nothing below its camera, neither in a sheet nor in the line that says what was done", async () => {
    await project("Groyne", "GRO");
    const page = await open("/p/Groyne?open=GRO-3", mika, { ...PHONE, viewport: { width: 693, height: 320 } });
    const protocol = await page.context().newCDPSession(page);
    await protocol.send("Emulation.setSafeAreaInsetsOverride", { insets: { left: 44, right: 44 } });
    await choose(beside(page, "GRO-3"), "Steel");
    await expect(said(page)).toBeVisible();
    for (const what of [beside(page, "GRO-3"), said(page)]) {
      const { x, width } = (await what.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(44);
      expect(x + width).toBeLessThanOrEqual(693 - 44);
    }
  });
});

describe("a phone at twice the size", () => {
  it("has all buttons in the window, and nothing over the other", async () => {
    await project("Skerry", "SKE");
    for (const locale of ["en-US", "ja-JP"])
      for (const address of ["/p/Skerry", "/p/Skerry?arrange=1&block=next", "/p/Skerry?panel=ask"]) {
        const page = await open(address, mika, { ...PHONE, viewport: { width: 195, height: 422 }, locale });
        const beyond = await page
          .locator(":is(.dock, .mode, .panel) :is(a, button):visible")
          .evaluateAll((all) =>
            all.filter((one) => one.getBoundingClientRect().right > innerWidth).map((one) => one.textContent),
          );
        expect(beyond, `${address} in ${locale}`).toEqual([]);
        for (const name of await page.locator(".dock a > span:not([class])").all())
          await expect(name).toHaveCSS("clip-path", "inset(50%)");
        await page.close();
      }
  });
});

describe("a pane that one folds", () => {
  it("stays folded in this browser, and only in that project", async () => {
    await project("Cove (old)", "COV");
    await project("Inlet", "INL");
    const page = await open("/p/Cove (old)", mika);
    const fold = page.getByRole("button", { name: "Left pane" });
    await expect(fold).toHaveAttribute("aria-expanded", "true");
    await fold.click();
    await expect(left(page)).toBeHidden();
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    await follow(rail(page), "Inlet");
    await expect(left(page)).toBeVisible();
    await follow(rail(page), "Cove (old)");
    await expect(left(page)).toBeHidden();
    await page.reload();
    await expect(left(page)).toBeHidden();
    await fold.click();
    await expect(left(page)).toBeVisible();
  });

  it("stays folded on the screen that is on its way, and on the way back", async () => {
    await project("Haven", "HAV");
    const page = await open("/p/Haven", mika);
    await follow(places(page), "Issues");
    await expect(heading(page, "Issues")).toBeVisible();
    const show = await holdAnswer(page, /open=HAV-2$/, () => follow(centre(page), "Paint the pier"));
    await press(page, "Left pane");
    await expect(left(page)).toBeHidden();
    show();
    await expect(beside(page, "HAV-2")).toBeVisible();
    await expect(left(page)).toBeHidden();

    const goOn = await hold(page, /\/p\/Haven$/);
    for (const _ of [1, 2]) await page.goBack();
    await expect(left(page)).toBeHidden();
    goOn();
    await expect(heading(page, "Waiting for you")).toBeVisible();
    await expect(left(page)).toBeHidden();
  });
});

describe("the left pane", () => {
  it("marks what one has picked otherwise than the place where one is, by day and by night", async () => {
    await project("Spit", "SPI");
    await change("Spit", 0, [{ put: { id: "states", show: "pick", of: "issues", field: "state" }, in: "left" }], asked);
    const page = await open("/p/Spit", mika);
    const top = left(page).getByRole("link", { name: "Top" });
    const all = left(page).getByRole("link", { name: "All", exact: true });
    await expect(all).toHaveAttribute("aria-current", "true");
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const [ground, here, picked] = await Promise.all([page.locator("body"), top, all].map(lightness));
      expect(Math.abs(picked! - ground!), colorScheme).toBeGreaterThan(5);
      expect(Math.abs(here! - picked!), "one can tell them apart").toBeGreaterThan(12);
    }
  });
});

describe("the left pane of an upright tablet", () => {
  it("is closed by its button, also when it was a sheet before the screen was turned", async () => {
    await project("Marina", "MAR");
    const page = await open("/p/Marina#left", mika, UPRIGHT);
    await expect(left(page)).toBeVisible();
    await press(page, "Left pane");
    await expect(left(page)).toBeHidden();
    await press(page, "Left pane");
    await expect(left(page)).toBeVisible();
    await follow(left(page), "Pages");
    await expect(heading(page, "Pages")).toBeVisible();
    await expect(left(page)).toBeHidden();
  });
});

describe("a window that becomes wider or narrower", () => {
  const [narrow, wide] = [507, 834].map((width) => ({ width, height: 834 })) as [ViewportSize, ViewportSize];
  const openNarrow = async (path: string) => {
    const page = await open(path, mika, { viewport: narrow });
    await expect(page.locator("main")).toHaveJSProperty("inert", true);
    // Without a screen WebKit draws only when it is asked to, and knows a new size only then.
    await page.evaluate(() =>
      requestAnimationFrame(function draw() {
        requestAnimationFrame(draw);
      }),
    );
    return page;
  };

  it("can be used as a whole then, and no pane comes up as a sheet", async () => {
    await project("Levee", "LEV");
    const page = await openNarrow("/p/Levee?open=LEV-2");
    await page.setViewportSize(wide);
    await expect(page.locator("main")).toHaveJSProperty("inert", false);
    await follow(beside(page, "LEV-2"), "Close");
    await press(page, "Left pane");
    await expect(left(page)).toBeVisible();
    await page.setViewportSize(narrow);
    await expect(left(page)).toBeHidden();
    await expect(page.locator("main")).toHaveJSProperty("inert", false);
  });

  it("has no sheet of projects any more, which the next press would close", async () => {
    await project("Causeway", "CAU");
    const page = await openNarrow("/p/Causeway#projects");
    await page.setViewportSize(wide);
    await press(page, "Left pane");
    await expect(left(page)).toBeVisible();
  });
});
