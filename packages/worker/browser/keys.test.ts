/** The keys are where the eyes are: for what has just opened. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { FrameLocator, Page } from "playwright";
import { signedJson } from "../test/support/helpers.ts";
import { expect, inside, open } from "./browser.ts";
import { openBeside } from "./page.ts";
import { centre, left, project } from "./project.ts";
import { agent, type Person, person, published } from "./seed.ts";

let mika: Person;
let boat: string;
let map: string;
const long = (words: string) => `${words}\n\n${"The tide comes in.\n\n".repeat(80)}`;
beforeAll(async () => {
  mika = await person("Mika", "root");
  await project("Harbor", "HAR");
  const more = { project: "Harbor" };
  await published("Tides", long("High water at noon."), more);
  boat = await published("Boat", long("The boat is red."), more);
  map = await published("Map", long(`A map with the [boat](${boat}) on it.`), more);
});

/** How far a page is scrolled in its frame. */
const scrolled = (text: FrameLocator) => text.locator("html").evaluate(() => scrollY);
const focused = (page: Page) => page.evaluate(() => document.activeElement?.nodeName);

describe("the page that was asked for", () => {
  it("takes the keys when it was chosen in the left list, with the pointer or with Enter", async () => {
    const page = await open(map, mika);
    await left(page).getByRole("link", { name: /^Boat/ }).first().click();
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await expect.poll(() => focused(page)).toBe("IFRAME");
    await page.keyboard.press("PageDown");
    await expect.poll(() => scrolled(inside(page, "Boat"))).toBeGreaterThan(0);
    // One step back from there is the list.
    await page.keyboard.press("Shift+Tab");
    await expect(left(page).locator("a:focus")).toHaveCount(1);

    await left(page)
      .getByRole("link", { name: /^Tides/ })
      .first()
      .focus();
    await page.keyboard.press("Enter");
    await expect(inside(page, "Tides").getByText("High water at noon.")).toBeVisible();
    await expect.poll(() => focused(page)).toBe("IFRAME");
    await page.keyboard.press("Space");
    await expect.poll(() => scrolled(inside(page, "Tides"))).toBeGreaterThan(0);
  });

  it("takes them when it was chosen on the front of its project", async () => {
    const page = await open("/p/Harbor/pages", mika);
    await centre(page)
      .getByRole("link", { name: /^Tides/ })
      .click();
    await expect(inside(page, "Tides").getByText("High water at noon.")).toBeVisible();
    await expect.poll(() => focused(page)).toBe("IFRAME");
    await page.keyboard.press("PageDown");
    await expect.poll(() => scrolled(inside(page, "Tides"))).toBeGreaterThan(0);
  });

  it("leaves them with whoever chooses among its versions", async () => {
    const id = boat.slice("/a/".length);
    await signedJson(await agent(), "PUT", `/api/v1/artifacts/${id}`, { content: long("The boat is blue.") });
    const page = await open(boat, mika);
    const versions = await openBeside(page, "Versions");
    const first = versions.getByRole("link", { name: /^Version 1\b/ });
    await first.focus();
    await page.keyboard.press("Enter");
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await expect.poll(() => focused(page)).toBe("A");
  });
});
