/** The panes of a project: folded, as sheets on a phone, and in a window that changes its size. */

import type { FrontStep } from "@rolltop/shared";
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, ViewportSize } from "playwright";
import { BROWSER, DESK, expect, hold, holdAnswer, open, PHONE } from "./browser.ts";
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
import { issue, type Person, person, published } from "./seed.ts";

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

/** The same for what lies on the sheet of the centre. */
const lightnessOnSheet = (it: Locator): Promise<number> =>
  it.evaluate((element) => {
    const canvas = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D;
    for (const drawn of [document.body, element.closest("main")!, element]) {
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

describe("an issue beside a list on a tablet", { skip: BROWSER !== "chromium" }, () => {
  it("is no sheet: a finger that goes down on its head pulls nothing, and closes nothing", async () => {
    await project("Jetty", "JET");
    const page = await open("/p/Jetty/issues", mika, UPRIGHT);
    await centre(page).getByRole("link", { name: "Repair the crane" }).tap();
    const pane = beside(page, "JET-1");
    await expect(pane).toBeInViewport();
    const from = await place(pane.getByRole("heading", { name: "Repair the crane" }));
    const rest = (await pane.boundingBox())!.y;
    const hand = await finger(page);
    await hand.put(from);
    await hand.move(from, { x: from.x, y: from.y + 150 });
    expect((await pane.boundingBox())!.y).toBe(rest);
    await hand.lift();
    await page.waitForTimeout(400);
    await expect(pane).toBeInViewport();
    await expect(page).toHaveURL(/open=JET-1/);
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

  it("makes room to the side and moves nothing down, and the places stand in the header's line then", async () => {
    await project("Jetty", "JET");
    const tides = await published("Tides", "# Tides\n\nHigh water is at noon.", { project: "Jetty" });
    const top = async (what: Locator) => (await what.boundingBox())!.y;
    for (const width of [1440, 1000])
      for (const address of ["/p/Jetty", tides]) {
        const page = await open(address, mika, { viewport: { width, height: 800 } });
        const first = centre(page).locator("h1, h2, iframe").first();
        const [centreAt, firstAt] = [await top(centre(page)), await top(first)];
        await press(page, "Left pane");
        await expect(left(page)).toBeHidden();
        expect([await top(centre(page)), await top(first)], `${address} at ${width}`).toEqual([centreAt, firstAt]);
        // They are in the line with the name of the project, and lead on from there.
        const issues = places(page).getByRole("link", { name: /^Issues/ });
        const header = (await page.getByRole("banner").boundingBox())!;
        const tab = (await issues.boundingBox())!;
        expect(tab.y).toBeGreaterThanOrEqual(header.y);
        expect(tab.y + tab.height).toBeLessThanOrEqual(header.y + header.height);
        await press(page, "Left pane");
        await expect(left(page)).toBeVisible();
        expect([await top(centre(page)), await top(first)], `${address} at ${width}`).toEqual([centreAt, firstAt]);
        await page.close();
      }
  });

  it("moves nothing down in a narrower window either, where the places are a line of their own", async () => {
    await project("Mole", "MOL");
    const page = await open("/p/Mole", mika, { viewport: { width: 900, height: 800 } });
    const top = async (what: Locator) => (await what.boundingBox())!.y;
    const centreAt = await top(centre(page));
    const issues = places(page).getByRole("link", { name: /^Issues/ });
    const tabAt = await top(issues);
    await press(page, "Left pane");
    await expect(left(page)).toBeVisible();
    expect([await top(centre(page)), await top(issues)]).toEqual([centreAt, tabAt]);
    // The places stand once: in that line, and not in the pane as well.
    await expect(page.getByRole("link", { name: /^Issues/ })).toHaveCount(1);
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

describe("the page that is open, in the left pane", () => {
  it("is marked more than the row that the pointer is on, and that one too, by day and by night", async () => {
    await project("Shoal", "SHO");
    const tides = await published("Tides", "# Tides\n\nHigh water is at noon.", { project: "Shoal" });
    await published("Boat", "# Boat\n\nIt has a red sail.", { project: "Shoal" });
    const page = await open(tides, mika);
    const tree = left(page).getByRole("navigation", { name: "Pages" });
    const here = places(page).getByRole("link", { name: /^Pages/ });
    const [shown, pointed] = [tree.getByRole("link", { name: "Tides" }), tree.getByRole("link", { name: "Boat" })];
    await expect(shown).toHaveAttribute("aria-current", "true");
    await pointed.hover();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const [floor, place, open, under] = (await Promise.all(
        [page.locator("body"), here, shown, pointed].map(lightness),
      )) as [number, number, number, number];
      expect(Math.abs(under - floor), `${colorScheme}: one sees where the pointer is`).toBeGreaterThan(5);
      expect(Math.abs(open - floor) - Math.abs(under - floor), `${colorScheme}: the open page`).toBeGreaterThan(4);
      expect(Math.abs(place - open), `${colorScheme}: the place stands out from it`).toBeGreaterThan(12);
    }
    // And by its letters, for whoever does not tell two greys apart.
    await expect(shown.locator(".w")).toHaveCSS("font-weight", "600");
    await expect(pointed.locator(".w")).toHaveCSS("font-weight", "400");
  });
});

describe("a page with a panel beside it, where the panel takes the room of the left pane", () => {
  it("keeps the places of its project in sight, as a line above it, at every width", async () => {
    await project("Groyne", "GRO");
    const chart = await published("Chart", "North is up.", { project: "Groyne" });
    for (const [width, inThePane] of [
      [1050, false],
      [1100, false],
      [1200, false],
      [1279, false],
      [1280, true],
    ] as const) {
      const page = await open(`${chart}?comments=1`, mika, { viewport: { width, height: 800 } });
      await expect(page.getByRole("region", { name: "This page" })).toBeVisible();
      await expect(left(page), `at ${width}`).toBeVisible({ visible: inThePane });
      // A way to the other places of the project. In the line, the place where one is stands once: the way to the
      // page goes on from it.
      await expect(places(page).getByRole("link", { name: /^Issues/ }), `at ${width}`).toBeVisible();
      const here = page.getByRole("link", { name: /^Pages/ }).filter({ visible: true });
      await expect(here, `at ${width}`).toHaveCount(inThePane ? 2 : 1);
      await page.context().close();
    }
  });
});

describe("the button of the left pane, in a narrower window", () => {
  it("looks as the pane is before the script of the screen has come, closed and open", async () => {
    await project("Weir", "WEI");
    const page = await open("/settings", mika, UPRIGHT);
    const button = page.getByRole("button", { name: "Left pane" });
    const colour = () => button.evaluate((it) => getComputedStyle(it).color);
    for (const stays of [false, true]) {
      const goOn = await hold(page, /\/frame\.js/);
      void page.goto("/p/Weir");
      await expect(button).toBeVisible();
      await expect(left(page)).toBeVisible({ visible: stays });
      const before = await colour();
      goOn();
      await expect(button).toHaveAttribute("aria-expanded", String(stays));
      expect(before, stays ? "open" : "closed").toBe(await colour());
      await page.unrouteAll({ behavior: "wait" });
      if (!stays) await button.click();
      await expect(left(page)).toBeVisible();
    }
    // It is not the same colour both times: one sees which it is.
    await button.click();
    await expect(left(page)).toBeHidden();
    await expect(button).not.toHaveCSS(
      "color",
      await page.locator("body").evaluate((it) => getComputedStyle(it).color),
    );
  });
});

describe("the first page of the tree, under the places", () => {
  it("has a ground of its own, clear of the place above it, and a ring that shows as a whole", async () => {
    await project("Mole", "MOL");
    await published("Tides", "# Tides\n\nHigh water is at noon.", { project: "Mole" });
    const page = await open("/p/Mole/pages", mika);
    await follow(centre(page), "Tides");
    const tree = left(page).getByRole("navigation", { name: "Pages" });
    const first = tree.getByRole("link").first();
    const place = places(page).getByRole("link", { name: /^Pages/ });
    await first.hover();
    const [above, row] = [(await place.boundingBox())!, (await first.boundingBox())!];
    expect(row.y - (above.y + above.height), "between the place and the row").toBeGreaterThanOrEqual(2);
    await place.focus();
    await page.keyboard.press("Tab");
    await expect(first).toBeFocused();
    const ring = await first.evaluate((it) => {
      const { outlineOffset, outlineWidth } = getComputedStyle(it);
      return Number.parseFloat(outlineOffset) + Number.parseFloat(outlineWidth);
    });
    expect(row.y - ring, "the upper edge of the ring").toBeGreaterThanOrEqual(above.y + above.height);
  });
});

describe("the issue that is open beside a list", () => {
  it("is marked more than the row that the pointer is on, in a list and in a table, by day and by night", async () => {
    await project("Tarn", "TAR");
    const table: FrontStep = {
      put: { id: "all", show: "list", of: "issues", as: "table", fields: ["title", "state"] },
      in: "centre",
    };
    await change("Tarn", 0, [table], asked);
    for (const [address, role] of [
      ["/p/Tarn/issues?open=TAR-1", "link"],
      ["/p/Tarn?open=TAR-1", "row"],
    ] as const) {
      const page = await open(address, mika);
      await expect(beside(page, "TAR-1")).toBeVisible();
      const row = (title: string) => centre(page).getByRole(role, { name: title });
      const ground = (title: string) => (role === "row" ? row(title).getByRole("cell").first() : row(title));
      await row("Paint the pier").hover();
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        const [sheet, open, under] = (await Promise.all(
          [centre(page), ground("Repair the crane"), ground("Paint the pier")].map(lightnessOnSheet),
        )) as [number, number, number];
        const said = `${role}, ${colorScheme}`;
        expect(Math.abs(under - sheet), `${said}: one sees where the pointer is`).toBeGreaterThan(5);
        expect(Math.abs(open - sheet) - Math.abs(under - sheet), `${said}: the open issue`).toBeGreaterThan(5);
      }
    }
  });
});

describe("the places of a project, at the top of the left pane", () => {
  it("stay there while a long list goes by under them, and what is open comes to rest below them", async () => {
    await project("Reef", "REE");
    const charts: string[] = [];
    for (let k = 1; k <= 30; k++)
      charts.push(await published(`Chart ${k + 10}`, `# Chart ${k + 10}\n\nSheet ${k}.`, { project: "Reef" }));
    const page = await open(charts[0]!, mika);
    const issues = places(page).getByRole("link", { name: /^Issues/ });
    const tree = left(page).getByRole("navigation", { name: "Pages" });
    const edges = async (what: Locator) => {
      const { y, height } = (await what.boundingBox())!;
      return [y, y + height] as const;
    };
    // A page far down the list: chosen in it, and come to from elsewhere.
    const shown = tree.locator("[aria-current]");
    for (const arrive of [() => follow(left(page), /^Chart 40$/), () => page.goto(charts[27]!)]) {
      await arrive();
      await expect(shown).toBeInViewport({ ratio: 1 });
      await expect.poll(() => left(page).evaluate((pane) => pane.scrollTop)).toBeGreaterThan(200);
      await expect(issues).toBeInViewport({ ratio: 1 });
      expect((await edges(shown))[0]).toBeGreaterThanOrEqual((await edges(places(page)))[1]);
    }
    // With the keys one comes to a row that is under them, and sees it.
    const above = tree.getByRole("link").nth(3);
    await above.focus();
    expect((await edges(above))[0]).toBeGreaterThanOrEqual((await edges(places(page)))[1]);
    await issues.click();
    await expect(heading(page, "Issues")).toBeVisible();
  });
});

describe("the place where one already is, pressed again", () => {
  it("brings a list that one has read down back to its top, and asks for nothing", async () => {
    await project("Shoal", "SHO");
    for (let k = 1; k <= 30; k++) await issue(`Buoy ${k}`, { project: "Shoal", key: "SHO" });
    for (const [screen, bar] of [
      [PHONE, dock],
      [DESK, places],
    ] as const) {
      const page = await open("/p/Shoal/issues", mika, screen);
      const spot = () => centre(page).evaluate((list) => list.scrollTop);
      await centre(page).evaluate((list) => list.scrollTo(0, 900));
      expect(await spot()).toBeGreaterThan(500);
      const steps = await page.evaluate(() => history.length);
      const asked: string[] = [];
      page.on("request", (request) => asked.push(new URL(request.url()).pathname));
      await follow(bar(page), /^Issues/);
      await expect.poll(spot).toBe(0);
      expect(asked).not.toContain("/p/Shoal/issues");
      expect(await page.evaluate(() => history.length)).toBe(steps);
      // At its top it is the way to see the list anew, as it was.
      const again = page.waitForRequest(/\/p\/Shoal\/issues$/);
      await follow(bar(page), /^Issues/);
      await again;
      await expect(heading(page, "Issues")).toBeVisible();
      await page.close();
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
    // It stands beside the centre there, and covers nothing: a choice in it does not send it away.
    await follow(left(page), /^Map of the harbour/);
    await expect(page).toHaveTitle(/^Map of the harbour/);
    await expect(left(page)).toBeVisible();
  });
});

describe("the left pane in a window with room for it beside the centre, but not for three panes", () => {
  const narrower = { viewport: { width: 900, height: 800 } };

  it("stays as one has left it, in this browser: after a choice in it, on other screens and after a reload", async () => {
    await project("Roads", "ROA");
    await project("Inlet", "INL");
    const page = await open("/p/Roads", mika, narrower);
    const fold = page.getByRole("button", { name: "Left pane" });
    await expect(left(page)).toBeHidden();
    await fold.click();
    await expect(left(page)).toBeVisible();
    await follow(left(page), /^Map of the harbour/);
    await expect(page).toHaveTitle(/^Map of the harbour/);
    await expect(left(page)).toBeVisible();
    await expect(fold).toHaveAttribute("aria-expanded", "true");
    await page.reload();
    await expect(left(page)).toBeVisible();
    await follow(places(page), /^Issues/);
    await expect(heading(page, "Issues")).toBeVisible();
    await expect(left(page)).toBeVisible();
    // Only in that project,
    await follow(rail(page), "Inlet");
    await expect(page).toHaveURL(/\/p\/Inlet$/);
    await expect(left(page)).toBeHidden();
    await page.goBack();
    await expect(left(page)).toBeVisible();
    // and until one sends it away.
    await fold.click();
    await expect(left(page)).toBeHidden();
    await follow(places(page), /^Top/);
    await expect(heading(page, "Waiting for you")).toBeVisible();
    await expect(left(page)).toBeHidden();
    await page.reload();
    await expect(left(page)).toBeHidden();
    await expect(fold).toHaveAttribute("aria-expanded", "false");
  });

  it("gives its room to an issue that is opened beside the list, and has it back afterwards", async () => {
    await project("Narrows", "NAR");
    const page = await open("/p/Narrows/issues", mika, narrower);
    await press(page, "Left pane");
    await expect(left(page)).toBeVisible();
    await follow(centre(page), "Paint the pier");
    await expect(beside(page, "NAR-2")).toBeVisible();
    await expect(left(page)).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(beside(page, "NAR-2")).toHaveCount(0);
    await expect(left(page)).toBeVisible();
  });

  it("is another matter than folding it in a wide window", async () => {
    await project("Strait", "STT");
    const page = await open("/p/Strait", mika, narrower);
    await press(page, "Left pane");
    await expect(left(page)).toBeVisible();
    await page.setViewportSize(DESK.viewport);
    await expect(left(page)).toBeVisible();
    await press(page, "Left pane");
    await expect(left(page)).toBeHidden();
    await page.setViewportSize(narrower.viewport);
    await expect(left(page)).toBeVisible();
    await page.reload();
    await expect(left(page)).toBeVisible();
    await page.setViewportSize(DESK.viewport);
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
