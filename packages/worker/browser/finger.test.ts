/** What a finger meets on a phone and a tablet, on every kind of screen: where things are for it, and how large. */
import { beforeAll, describe, it } from "@rolltop/testing";
import { expect, open, PHONE } from "./browser.ts";
import { dock, left, project } from "./project.ts";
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
