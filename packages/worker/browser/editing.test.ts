/** Editing a page in the browser: Markdown as it looks, HTML as its source, and two people at the same time. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { expect, inside, mayLog, open } from "./browser.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa", "root");
});

/** A line in the editor. It has each line several times: as it looks and as Markdown, but shows only one of them. */
const line = (page: Page, words: string) => inside(page, "Editor").getByText(words).filter({ visible: true }).first();

/** Writes at the end of the line with these words. */
async function writeAfter(page: Page, words: string, more: string): Promise<void> {
  await line(page, words).click();
  await page.keyboard.press("End");
  await page.keyboard.type(more);
}
const save = (page: Page) => page.getByRole("button", { name: "Save" }).click();

describe("editing a page written in Markdown", () => {
  it("changes its title and its text", async () => {
    const boat = await published("Boat", "The boat is red.");
    const page = await open(boat, mika);
    await page.getByRole("link", { name: "Edit" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill("Our boat");
    await writeAfter(page, "The boat is red.", " It floats.");
    await save(page);
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Our boat").getByText("The boat is red. It floats.")).toBeVisible();
  });

  it("puts in a link to another page, and a field to fill in", async () => {
    const more = { project: "Harbor" };
    const garden = await published("Garden", "Beans.", more);
    const page = await open(`${await published("Map", "Look here:", more)}/edit`, mika);
    await writeAfter(page, "Look here:", " ");
    await page.getByRole("combobox", { name: "Insert a link to a page" }).selectOption("Garden");
    await expect(line(page, "Garden")).toBeVisible();
    await page.getByRole("combobox", { name: /^Insert a fill-in field/ }).selectOption("Fill-in field");
    await save(page);
    await expect(inside(page, "Map").getByRole("link", { name: "Garden" })).toHaveAttribute("href", garden);
    await expect(inside(page, "Map").getByRole("textbox")).toBeVisible();
  });

  it("is given up without a trace", async () => {
    const boat = await published("Boat", "The boat is red.");
    const page = await open(`${boat}/edit`, mika);
    await writeAfter(page, "The boat is red.", " It sinks.");
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Boat").getByText("The boat is red.", { exact: true })).toBeVisible();
  });

  it("tells who else is editing, and puts the changes of both together", async () => {
    const plan = await published("Plan", "Take bread.\n\nWatch the wind.\n\nSail on Monday.");
    const hers = await open(`${plan}/edit`, mika);
    const his = await open(`${plan}/edit`, noa);
    await expect(his.getByText("Mika is editing too")).toBeVisible();
    await writeAfter(hers, "Take bread.", " And salt.");
    await save(hers);
    await expect(inside(hers, "Plan").getByText("Take bread. And salt.")).toBeVisible();
    await writeAfter(his, "Sail on Monday.", " Early.");
    await save(his);
    await expect(inside(his, "Plan").getByText("Take bread. And salt.")).toBeVisible();
    await expect(inside(his, "Plan").getByText("Sail on Monday. Early.")).toBeVisible();
  });

  it("shows both changes when two people changed the same place", async () => {
    mayLog(/409/);
    const plan = await published("Plan", "Sail on Monday.");
    const [hers, his] = [await open(`${plan}/edit`, mika), await open(`${plan}/edit`, noa)];
    await writeAfter(hers, "Sail on Monday.", " At noon.");
    await save(hers);
    await expect(hers).toHaveURL(plan);
    await writeAfter(his, "Sail on Monday.", " At night.");
    await save(his);
    await expect(his.getByText(/^1 part changed both by you and in v2 by Mika/)).toBeVisible();
    await expect(line(his, "Sail on Monday. At noon.")).toBeVisible();
    await line(his, "Sail on Monday. At night.").click();
    await his.keyboard.press("ControlOrMeta+A");
    await his.keyboard.type("Sail on Monday. At noon and at night.");
    await save(his);
    await expect(inside(his, "Plan").getByText("Sail on Monday. At noon and at night.")).toBeVisible();
  });

  it("is possible as plain text when the editor does not load", async () => {
    mayLog(/Failed to load resource/);
    const page = await open("/", mika);
    await page.route(/toast-ui/, (route) => route.abort());
    await page.goto(`${await published("Boat", "The boat is red.")}/edit`);
    await inside(page, "Editor").getByRole("textbox").fill("The boat is blue.");
    await save(page);
    await expect(inside(page, "Boat").getByText("The boat is blue.")).toBeVisible();
  });
});

describe("editing a page written in HTML", () => {
  it("changes its source, with a preview beside it", async () => {
    mayLog(/focus-without-user-activation/); // when the editor asks for the focus before the first click into it
    const files = { "boat.svg": "<svg xmlns='http://www.w3.org/2000/svg' width='30' height='20' />" };
    const boat = await published("Boat", "<!doctype html>\n<h1>Boat</h1>\n", { files });
    const page = await open(boat, mika);
    await page.getByLabel("More", { exact: true }).click();
    await page.getByRole("link", { name: "Edit HTML" }).click();
    const source = inside(page, "Source");
    await source.getByText("Boat").click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("<!doctype html><h1>Ship</h1><img src=boat.svg alt=Drawing>");
    await page.getByRole("button", { name: "Preview" }).click();
    const preview = source.frameLocator('iframe[title="Preview"]');
    await expect(preview.getByRole("heading", { name: "Ship" })).toBeVisible();
    await expect(preview.getByRole("img", { name: "Drawing" })).toHaveJSProperty("naturalWidth", 30);
    await save(page);
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Boat").getByRole("heading", { name: "Ship" })).toBeVisible();
  });
});
