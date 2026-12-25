/** Finding pages: through their projects, by title, by label, and with the search. */
import { beforeAll, describe, it } from "@artifact/testing";
import { expect, inside, open, PHONE } from "./browser.ts";
import { issue, type Person, person, published } from "./seed.ts";

let mika: Person;
let guide: string;
let boat: string;
beforeAll(async () => {
  mika = await person("Mika", "root");
  guide = await published("Harbor guide", "Start here.", { project: "Harbor" });
  boat = await published("Boat", "It has a red sail.", { project: "Harbor", parent: guide.slice("/a/".length) });
  await published("Garden", "Beans and tomatoes.", { project: "Garden", labels: ["Plants"] });
  await issue("Mend the sail");
});

describe("finding a page", () => {
  it("goes through the projects, and back", async () => {
    const page = await open("/", mika);
    const cards = page.getByRole("main").getByRole("navigation", { name: "Projects" });
    await cards.getByRole("link", { name: /^Harbor/ }).click();
    await expect(page.getByRole("heading", { name: "Harbor", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Boat" }).first().click();
    await expect(inside(page, "Boat").getByText("It has a red sail.")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Harbor", exact: true })).toBeVisible();
    await page.goBack();
    await expect(cards).toBeVisible();
    await page.goForward();
    await page.goForward();
    await expect(page).toHaveURL(boat);
  });

  it("narrows the list of all pages to words of their titles", async () => {
    const page = await open("/pages", mika);
    const [field, rows] = [page.getByRole("searchbox", { name: "Find a page" }), page.locator("main .is-list .row .t")];
    await field.fill("boa");
    await field.press("Enter");
    await expect(rows).toHaveText([/^Boat/]);
    await field.fill("whale");
    await field.press("Enter");
    await expect(page.getByText("Nothing fits.")).toBeVisible();
    await page.getByRole("link", { name: "Show all" }).click();
    await expect(rows).toHaveCount(3);
    await expect(field).toHaveValue("");
  });

  it("shows the pages that have a label", async () => {
    const page = await open("/", mika);
    await page.getByRole("link", { name: "All pages" }).click();
    await page.locator("summary", { hasText: "Filter" }).click();
    await page
      .getByRole("region", { name: "Label" })
      .getByRole("link", { name: /^plants/ })
      .click();
    await expect(page.locator("main .is-list .row .t")).toHaveText([/^Garden/]);
    await page.getByRole("link", { name: "Show all again, not only plants" }).click();
    await expect(page.locator("main .is-list .row .t")).toHaveCount(3);
  });

  it("finds the words of pages and issues, from any page and without a mouse", async () => {
    const page = await open("/activity", mika);
    await page.getByRole("link", { name: "Search" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("main").getByRole("searchbox").focus();
    await page.keyboard.type("sail");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Search" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Mend the sail/ })).toBeVisible();
    // The browser gives the focus to the field, and may come to that only now.
    await expect(page.getByRole("main").getByRole("searchbox")).toBeFocused();
    await page.getByRole("link", { name: /Boat/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(boat);

    await page.goBack();
    await page.getByRole("main").getByRole("searchbox").fill("red whale");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Nothing has all of these words.")).toBeVisible();
  });

  it("goes from page to page by the list at the side, which stays as the person left it", async () => {
    const page = await open(guide, mika);
    const list = page.getByRole("navigation", { name: "Pages in this project" });
    await list.getByRole("link", { name: "Boat" }).click();
    await expect(page).toHaveURL(boat);
    await page.getByRole("button", { name: "Pages in this project" }).click();
    await expect(list).toBeHidden();
    await page.reload();
    await expect(inside(page, "Boat").getByText("red sail")).toBeVisible();
    await expect(list).toBeHidden();
  });

  it("has the list at the side of a phone, too, closed at first", async () => {
    const page = await open(guide, mika, PHONE);
    const list = page.getByRole("navigation", { name: "Pages in this project" });
    await expect(list).toBeHidden();
    await page.getByRole("button", { name: "Pages in this project" }).tap();
    await list.getByRole("link", { name: "Boat" }).tap();
    await expect(page).toHaveURL(boat);
  });
});

describe("a new page", () => {
  it("starts from a template, in the project where it was begun", async () => {
    const page = await open("/p/Harbor/pages", mika);
    await page.getByRole("link", { name: "New page" }).click();
    await expect(page.getByRole("textbox", { name: "Title" })).toBeFocused();
    await page.keyboard.type("First meeting");
    await page.getByRole("combobox", { name: "Start from" }).selectOption("Meeting notes");
    await page.getByRole("button", { name: "Start writing" }).click();
    await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("First meeting");
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page.getByRole("navigation", { name: "Where this page is" })).toContainText("Harbor");
    await expect(inside(page, "First meeting").getByRole("heading").first()).toBeVisible();
  });
});
