/** Going from one part of the site to another: all of it is one page, which the way back knows better than the network. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { DESK, expect, hold, open } from "./browser.ts";
import { centre, choose, follow, place, project, said, search } from "./project.ts";
import { issue, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const LOW = { ...DESK, viewport: { width: 1440, height: 500 } };
const rail = (page: Page) => page.locator(".rail");
const places = (page: Page) => page.getByRole("navigation", { name: "In this project" });
const card = (page: Page, name: string) =>
  centre(page)
    .getByRole("navigation", { name: "Projects" })
    .getByRole("link", { name: new RegExp(`^${name}`) });
/** How far the centre is scrolled. */
const spot = (page: Page) => centre(page).evaluate((main) => main.scrollTop);
/** Tells how many pages have loaded in a window from now on. */
function loadsOf(page: Page): () => number {
  let loads = 0;
  page.on("load", () => loads++);
  return () => loads;
}

describe("going around the site", () => {
  it("loads no page anew, and the way back leads to the same spots", async () => {
    await project("Harbor", "HAR");
    for (let k = 1; k <= 15; k++) await published(`Map ${k}`, "Here.", { project: "Harbor" });
    const page = await open("/", mika, LOW);
    const loads = loadsOf(page);
    await card(page, "Harbor").press("Enter");
    const spots = [await spot(page)];
    await expect(page).toHaveTitle(/^Harbor/);
    await follow(places(page), "Pages");
    await expect(page).toHaveTitle(/^Pages – Harbor/);
    await centre(page).getByRole("link", { name: "Map 3" }).last().scrollIntoViewIfNeeded();
    spots.push(await spot(page));
    expect(spots[1]).toBeGreaterThan(100);
    for (const name of ["Settings", "Notifications", "Search"]) {
      await follow(rail(page), name);
      await expect(page).toHaveTitle(new RegExp(name));
      expect(await spot(page), "what is gone to begins at its top").toBe(0);
    }
    await search(page).pressSequentially("Map 1");
    await expect(centre(page).getByRole("link", { name: "Map 15" })).toBeVisible();

    for (const title of [/^Search/, /^Notifications/, /Settings/, /^Pages – Harbor/]) {
      await page.goBack();
      await expect(page).toHaveTitle(title);
    }
    expect(await spot(page)).toBe(spots[1]);
    await page.goBack();
    await page.goBack();
    await expect(card(page, "Harbor")).toBeFocused();
    expect(await spot(page)).toBe(spots[0]);
    expect(loads()).toBe(0);
  });

  it("shows the screen before at once, and then what is new in it", async () => {
    await project("Wharf", "WHA");
    const page = await open("/p/Wharf/issues", mika);
    await follow(rail(page), "Settings");
    await expect(page).toHaveTitle(/Settings/);
    await issue("Count the stars", { project: "Wharf", key: "WHA" });
    const goOn = await hold(page, /\/p\/Wharf\/issues/);
    await page.goBack();
    await expect(centre(page).getByRole("link", { name: "Paint the pier" })).toBeVisible();
    await expect(page).toHaveTitle(/^Issues – Wharf/);
    goOn();
    await expect(centre(page).getByRole("link", { name: "Count the stars" })).toBeVisible();
  });

  it("does not wait any more, on the way back, for an answer that comes after one has left", async () => {
    await project("Cove", "COV");
    const page = await open("/p/Cove", mika);
    const onItsWay = page.locator("form[aria-busy=true]");
    const goOn = await hold(page, /\/comments$/);
    await choose(centre(page), "Steel");
    await expect(onItsWay).not.toHaveCount(0);
    await follow(rail(page), "Settings");
    await expect(page).toHaveTitle(/Settings/);
    await page.goBack();
    await expect(centre(page).getByText("Hemp or steel?")).toBeVisible();
    await expect(onItsWay).toHaveCount(0);
    goOn();
    await expect(centre(page).getByText("Hemp or steel?")).toHaveCount(0);
  });

  it("brings the scripts along that a screen needs", async () => {
    await project("Reef", "REE");
    const page = await open("/", mika);
    const loads = loadsOf(page);
    await follow(rail(page), "Reef");
    await follow(places(page), "Issues");
    await expect(page.locator("script[src*=board]")).toHaveCount(0);
    await follow(centre(page), "Board");
    const column = (name: string) => centre(page).getByRole("region", { name, exact: true });
    await expect(page.locator("script[src*=board]")).toHaveCount(1);
    await page.waitForLoadState("networkidle");
    const [from, to] = [
      await place(centre(page).getByRole("link", { name: "Paint the pier" })),
      await place(column("Done")),
    ];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await expect(said(page)).toContainText("REE-2 is now in “Done”");
    expect(loads()).toBe(0);
  });

  it("leads to a part of a screen, and marks it", async () => {
    await published("Map of the islet", "East is right.", { project: "Islet" });
    const page = await open("/p/Islet/issues", mika, { ...DESK, viewport: { width: 1440, height: 300 } });
    const loads = loadsOf(page);
    await follow(centre(page), "Begin with issues");
    const issues = page.locator("#issues");
    await expect(issues).toBeInViewport();
    await expect(page.locator(":target")).toHaveId("issues");
    expect(await spot(page)).toBeGreaterThan(50);
    expect(loads()).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/p\/Islet\/issues$/);
    await expect(centre(page).getByRole("link", { name: "Begin with issues" })).toBeVisible();
  });
});

describe("the focus of whoever goes to another part of the site", () => {
  it("is in the centre, which says what it is, or in the field that asks for it", async () => {
    const page = await open("/", mika);
    const go = (name: string) => rail(page).getByRole("link", { name }).press("Enter");
    await go("Settings");
    await expect(page.getByRole("main", { name: "Settings" })).toBeFocused();
    await go("Search");
    await expect(search(page)).toBeFocused();
    await go("Notifications");
    await expect(page.getByRole("main", { name: "Notifications" })).toBeFocused();
  });

  it("is given to that field once, and stays with whoever has gone on from there", async () => {
    const page = await open("/", mika);
    const settings = rail(page).getByRole("link", { name: "Settings" });
    // Like somebody who is quicker than the browser, which draws the screen only after this.
    await settings.evaluate((link) => document.addEventListener("turned", () => link.focus()));
    await rail(page).getByRole("link", { name: "Search" }).press("Enter");
    await expect(search(page)).toBeVisible();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect(settings).toBeFocused();
  });
});
