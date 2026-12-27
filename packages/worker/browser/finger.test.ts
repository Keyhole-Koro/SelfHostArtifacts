/** What a finger meets on a phone and a tablet, on every kind of screen: where things are for it, and how large. */
import { beforeAll, describe, it } from "@rolltop/testing";
import { expect, open, PHONE } from "./browser.ts";
import { dock, left, project } from "./project.ts";
import { type Person, person } from "./seed.ts";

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
});
