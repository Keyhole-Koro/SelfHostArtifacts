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

  it("narrows a list while the title is typed", async () => {
    const page = await open("/?project=Harbor", mika);
    const list = page.getByRole("main").getByRole("list").first();
    await page.getByRole("searchbox", { name: "Filter by title" }).fill("boa");
    await expect(list.getByRole("link", { name: "Boat" })).toBeVisible();
    await page.getByRole("searchbox", { name: "Filter by title" }).fill("whale");
    await expect(page.getByText("No page matches.")).toBeVisible();
    await expect(list.getByRole("link", { name: "Boat" })).toBeHidden();
    await page.getByRole("searchbox", { name: "Filter by title" }).fill("");
    await expect(list.getByRole("link", { name: "Harbor guide" })).toBeVisible();
  });

  it("shows the pages that have a label", async () => {
    const page = await open("/", mika);
    await page.getByRole("link", { name: "All pages" }).click();
    await page
      .getByRole("navigation", { name: "Labels" })
      .getByRole("link", { name: /^plants/ })
      .click();
    await expect(page.getByRole("heading", { name: "Pages labeled plants" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("list").getByRole("link", { name: "Garden" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Boat" })).toHaveCount(0);
  });

  it("finds the words of pages and issues, from any page and without a mouse", async () => {
    const page = await open("/activity", mika);
    await page.getByRole("searchbox", { name: "Search pages" }).focus();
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
    await expect(page.getByText("No page has every one of these words.")).toBeVisible();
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
    const page = await open("/?project=Harbor", mika);
    await page.getByText("+ New page").click();
    await page.getByRole("textbox", { name: "Title of the new page" }).fill("First meeting");
    await page.getByRole("combobox", { name: "Start from a template" }).selectOption("Meeting notes");
    await page.getByRole("button", { name: "Start writing" }).click();
    await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("First meeting");
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page.getByRole("navigation", { name: "Where this page is" })).toContainText("Harbor");
    await expect(inside(page, "First meeting").getByRole("heading").first()).toBeVisible();
  });
});
