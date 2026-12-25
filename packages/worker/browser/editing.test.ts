/** Editing a page in the browser: Markdown as it looks, HTML as its source, and two people at the same time. */
import { afterEach, beforeAll, describe, it, mock } from "@artifact/testing";
import type { Page } from "playwright";
import { comeBack, expect, inside, mayLog, open } from "./browser.ts";
import { openBeside } from "./page.ts";
import { type Person, person, published, stored } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa", "root");
});

afterEach(() => mock.timers.reset());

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

  it("puts in a link to another page, a field to fill in, and a list of pages", async () => {
    const more = { project: "Harbor" };
    const garden = await published("Garden", "Beans.", more);
    const page = await open(`${await published("Map", "Look here:", more)}/edit`, mika);
    await writeAfter(page, "Look here:", " ");
    await page.getByRole("combobox", { name: "Insert a link to a page" }).selectOption("Garden");
    await expect(line(page, "Garden")).toBeVisible();
    const insert = page.getByRole("combobox", { name: /^Insert a fill-in field/ });
    await insert.selectOption("Fill-in field");
    await insert.selectOption("Recently changed pages");
    await save(page);
    const text = inside(page, "Map");
    await expect(text.getByRole("link", { name: "Garden" }).first()).toHaveAttribute("href", garden);
    await expect(text.getByRole("textbox")).toBeVisible();
    await expect(text.getByRole("listitem").filter({ hasText: "Garden" })).toBeVisible();
  });

  it("saves nothing when the text could not be loaded, and says so", async () => {
    mayLog(/Failed to load resource/);
    const boat = await published("Boat", "The boat is red.");
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.route(/index\.md/, (route) => route.fulfill({ status: 410, body: "This link has expired" }));
    await page.goto(`${boat}/edit`);
    await expect(line(page, "This page could not be loaded.")).toBeVisible();
    await save(page);
    await page.clock.runFor(6000);
    await expect(page.getByText("The editor did not answer.")).toBeVisible();
    expect(await stored(boat)).toBe("The boat is red.");
  });

  it("leaves a text as it came when nobody changed it, though the editor writes Markdown its own way", async () => {
    const words = "- Red\n- Blue\n";
    const boat = await published("Boat", words);
    const page = await open(`${boat}/edit`, mika);
    await expect(line(page, "Blue")).toBeVisible();
    await page.getByRole("textbox", { name: "Title" }).fill("Our boat");
    await save(page);
    await expect(page).toHaveURL(boat);
    expect(await stored(boat)).toBe(words);
    await page.goto(`${boat}/edit`);
    await writeAfter(page, "Blue", " and white");
    await save(page);
    await expect(page).toHaveURL(boat);
    expect(await stored(boat)).toBe("* Red\n* Blue and white\n"); // the editor takes the last line break away
  });

  it("keeps a title that somebody else has given to the page meanwhile", async () => {
    const boat = await published("Boat", "The boat is red.");
    const page = await open(`${boat}/edit`, mika);
    await expect(line(page, "The boat is red.")).toBeVisible();
    await published("Our boat", "The boat is red.", { over: boat, base_version: 1 });
    await writeAfter(page, "The boat is red.", " It floats.");
    await save(page);
    await expect(inside(page, "Our boat").getByText("The boat is red. It floats.")).toBeVisible();
  });

  it("opens a link of its preview in a tab, and none for a link to a section of the text", async () => {
    const words = "The [sail](#sail), and a [shop](https://example.com/shop).\n\n## Sail\n\nWhite.";
    const page = await open(`${await published("Boat", words)}/edit`, mika);
    await page.context().route("https://example.com/shop", (route) => route.fulfill({ body: "Ropes" }));
    const editor = inside(page, "Editor");
    await editor.getByText("Markdown", { exact: true }).click();
    const steps = await page.evaluate(() => history.length);
    await editor.getByRole("link", { name: "sail" }).filter({ visible: true }).click();
    const tab = page.context().waitForEvent("page");
    await editor.getByRole("link", { name: "shop" }).filter({ visible: true }).click();
    await expect(await tab).toHaveURL("https://example.com/shop"); // which is the first one that has opened
    expect(await page.evaluate(() => history.length)).toBe(steps);
    await expect(editor.getByRole("heading", { name: "Sail" }).filter({ visible: true })).toBeVisible();
  });

  it("shows the pictures beside the text, and leaves their paths as they are", async () => {
    const words = "The boat is red. ![Drawing](boat.svg) [Tide](../tide.txt)\n";
    const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20" />`;
    const files = { "docs/boat.md": words, "docs/boat.svg": drawing, "tide.txt": "High at noon." };
    const boat = await published("Boat", "", { entry: "docs/boat.md", files });
    const page = await open(`${boat}/edit`, mika);
    const picture = inside(page, "Editor").getByRole("img", { name: "Drawing" }).filter({ visible: true });
    await expect(picture).toHaveJSProperty("naturalWidth", 30);
    await inside(page, "Editor").getByText("Markdown", { exact: true }).click();
    await expect(picture).toHaveJSProperty("naturalWidth", 30);
    const tab = page.context().waitForEvent("page");
    await inside(page, "Editor").getByRole("link", { name: "Tide" }).filter({ visible: true }).click();
    await expect((await tab).getByText("High at noon.")).toBeVisible();
    await inside(page, "Editor").getByText("WYSIWYG", { exact: true }).click();
    await line(page, "The boat is red.").click();
    await page.keyboard.press("Home");
    await page.keyboard.type("Look: ");
    await save(page);
    await expect(page).toHaveURL(boat);
    expect(await stored(boat, "docs/boat.md")).toBe(`Look: ${words}`);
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
    const his = await open("about:blank", noa);
    await his.clock.install(); // the page asks for news every 20 seconds
    await his.goto(plan);
    const hers = await open(`${plan}/edit`, mika);
    await comeBack(his);
    await expect(his.getByText("Mika editing")).toBeVisible();
    await his.getByRole("link", { name: "Edit" }).click();
    await expect(his.getByText("Mika is editing too")).toBeVisible();
    await writeAfter(hers, "Take bread.", " And salt.");
    await save(hers);
    await expect(inside(hers, "Plan").getByText("Take bread. And salt.")).toBeVisible();
    await his.clock.fastForward("01:00");
    await expect(his.getByText(/^v2 was saved meanwhile/)).toBeVisible();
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
    const more = { project: "Harbor" };
    const garden = await published("Garden [new]", "Beans.", more);
    const boat = await published("Boat", "The boat is red.", more);
    const page = await open("/", mika);
    await page.route(/toast-ui/, (route) => route.abort());
    await page.goto(`${boat}/edit`);
    const text = inside(page, "Editor").getByRole("textbox");
    await text.fill("The boat is blue. ");
    await page.getByRole("combobox", { name: "Insert a link to a page" }).selectOption("Garden [new]");
    await expect(text).toHaveValue(/new/);
    await page.getByRole("combobox", { name: /^Insert a fill-in field/ }).selectOption("Fill-in field");
    await expect(text).toHaveValue(`The boat is blue. [Garden new](${garden}){{field}}`);
    await expect(text).toBeFocused();
    await save(page);
    await expect(inside(page, "Boat").getByRole("link", { name: "Garden new" })).toBeVisible();
    await expect(inside(page, "Boat").getByRole("textbox")).toBeVisible();
  });

  it("shows both changes in the plain text as well", async () => {
    mayLog(/Failed to load resource/);
    const plan = await published("Plan", "Sail on Monday.");
    const page = await open("/", mika);
    await page.route(/toast-ui/, (route) => route.abort());
    await page.goto(`${plan}/edit`);
    const text = inside(page, "Editor").getByRole("textbox");
    await expect(text).toHaveValue("Sail on Monday.");
    await published("Plan", "Sail on Tuesday.", { over: plan, base_version: 1 });
    await text.fill("Sail on Friday.");
    await save(page);
    await expect(text).toHaveValue(/<<<<<<<.*Sail on Friday\..*=======.*Sail on Tuesday\..*>>>>>>>/s);
  });
});

describe("editing a page written in HTML", () => {
  const preview = (page: Page) => inside(page, "Source").frameLocator('iframe[title="Preview"]');
  const showPreview = (page: Page) => page.getByRole("button", { name: "Preview" }).click();
  const chooseFile = (page: Page, file: string) =>
    page.getByRole("combobox", { name: "File to change" }).selectOption(file);

  /** Puts `text` in the place of all that the file has, whose text begins with `words`. */
  async function rewrite(page: Page, words: string, text: string): Promise<void> {
    await inside(page, "Source").getByText(words).first().click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(text);
  }

  it("changes its source, with a preview beside it", async () => {
    mayLog(/focus-without-user-activation/); // when the editor asks for the focus before the first click into it
    const files = {
      "boat.svg": "<svg xmlns='http://www.w3.org/2000/svg' width='30' height='20' />",
      "boat.css": "h1 { color: red }",
    };
    const boat = await published("Boat", "<!doctype html>\n<h1>Boat</h1>\n", { files });
    const page = await open(boat, mika);
    await (await openBeside(page, "Details")).getByRole("link", { name: "Edit the HTML" }).click();
    const drawing = "<img src=boat.svg alt=Drawing>";
    await rewrite(page, "Boat", `<!doctype html><link rel=stylesheet href=boat.css><h1>Ship</h1>${drawing}`);
    await showPreview(page);
    const heading = preview(page).getByRole("heading", { name: "Ship" });
    await expect(heading).toBeVisible();
    await expect(preview(page).getByRole("img", { name: "Drawing" })).toHaveJSProperty("naturalWidth", 30);
    await chooseFile(page, "boat.css");
    await rewrite(page, "red", "h1 { color: rgb(0, 0, 255) }");
    await expect(heading).toHaveCSS("color", "rgb(0, 0, 255)");
    await save(page);
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Boat").getByRole("heading", { name: "Ship" })).toHaveCSS("color", "rgb(0, 0, 255)");
  });

  it("previews the page that is being changed with what has been changed in its files, in a folder as well", async () => {
    mayLog(/focus-without-user-activation/);
    const files = {
      "sea/tides.html": `<head><script defer src="./tide.js"></script></head><h1>Tides</h1><p></p>`,
      "sea/tide.js": `document.querySelector("p").textContent = "Low";`,
      "sea/boat.svg": "<svg xmlns='http://www.w3.org/2000/svg' width='30' height='20' />",
    };
    const page = await open(`${await published("Sea", "<h1>Sea</h1>", { files })}/edit`, mika);
    await showPreview(page);
    await expect(preview(page).getByRole("heading", { name: "Sea" })).toBeVisible();
    await chooseFile(page, "sea/tides.html");
    await expect(preview(page).getByText("Low")).toBeVisible();
    await chooseFile(page, "sea/tide.js"); // no page of its own: the first page is shown again
    await expect(preview(page).getByRole("heading", { name: "Sea" })).toBeVisible();
    await rewrite(
      page,
      "Low",
      `addEventListener("load", () => document.querySelector("p").innerHTML = "High</script>")`,
    );
    await chooseFile(page, "sea/tides.html");
    await expect(preview(page).getByText("High")).toBeVisible();
    await rewrite(page, "Tides", "<h1>Tide</h1><img src=boat.svg alt=Drawing>");
    await expect(preview(page).getByRole("img", { name: "Drawing" })).toHaveJSProperty("naturalWidth", 30);
    await showPreview(page);
    await expect(preview(page).getByRole("img", { name: "Drawing" })).toBeHidden();
  });

  it("goes on after an hour, with the page's own files in the preview", async () => {
    mayLog(/focus-without-user-activation/);
    const files = { "boat.svg": "<svg xmlns='http://www.w3.org/2000/svg' width='30' height='20' />" };
    const boat = await published("Boat", "<h1>Boat</h1><img src=boat.svg alt=Drawing>", { files });
    const page = await open("about:blank", mika);
    await page.clock.install(); // the page asks for another address of its files every eight minutes
    await page.goto(`${boat}/edit`);
    await expect(inside(page, "Source").getByText("Drawing")).toBeVisible();
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 }); // for the site, which runs in this process
    const renewed = page.waitForResponse(/\/token\?/);
    await page.clock.fastForward("01:00:00");
    await renewed;
    await showPreview(page);
    await page.clock.fastForward("00:01");
    await expect(preview(page).getByRole("img", { name: "Drawing" })).toHaveJSProperty("naturalWidth", 30);
  });

  it("is possible as plain text when the editor does not load, and leaves alone a file that it could not read", async () => {
    mayLog(/Failed to load resource/);
    const files = { "boat.css": "h1 { color: red }", "tide.txt": "High" };
    const boat = await published("Boat", "<link rel=stylesheet href=boat.css><h1>Boat</h1>", { files });
    const page = await open("/", mika);
    await page.route(/codemirror/, (route) => route.abort());
    await page.route(/raw\/tide\.txt/, (route) => route.abort());
    await page.goto(`${boat}/edit`);
    const text = inside(page, "Source").getByRole("textbox");
    await expect(text).toHaveValue("<link rel=stylesheet href=boat.css><h1>Boat</h1>");
    await chooseFile(page, "tide.txt");
    await expect(inside(page, "Source").getByText("tide.txt could not be read; it stays as it is.")).toBeVisible();
    await expect(text).not.toBeEditable();
    await showPreview(page);
    await chooseFile(page, "boat.css");
    await expect(inside(page, "Source").getByText("could not be read")).toBeHidden();
    await text.fill("h1 { color: rgb(0, 0, 255) }");
    await expect(preview(page).getByRole("heading")).toHaveCSS("color", "rgb(0, 0, 255)");
    await save(page);
    await expect(page).toHaveURL(boat);
    expect(await stored(boat, "boat.css")).toBe("h1 { color: rgb(0, 0, 255) }");
    expect(await stored(boat, "tide.txt")).toBe("High");
    expect(await stored(boat, "index.html")).toBe("<link rel=stylesheet href=boat.css><h1>Boat</h1>");
  });

  it("shows both changes when two people changed the same place", async () => {
    mayLog(/409|focus-without-user-activation/);
    const boat = await published("Boat", "<h1>Boat</h1>\n<p>Red</p>\n");
    const [hers, his] = [await open(`${boat}/edit`, mika), await open(`${boat}/edit`, noa)];
    const paint = async (page: Page, colour: string) => {
      await inside(page, "Source").getByText("Red").dblclick(); // which selects the word
      await page.keyboard.type(colour);
      await save(page);
    };
    await paint(hers, "Blue");
    await expect(hers).toHaveURL(boat);
    await paint(his, "Green");
    await expect(his.getByText(/^1 part changed both by you and in v2 by Mika/)).toBeVisible();
    await expect(inside(his, "Source").getByText("Blue")).toBeVisible();
    await expect(inside(his, "Source").getByText("Green")).toBeVisible();
  });

  it("puts each file together from the version that its text is from, so that no other change is lost", async () => {
    mayLog(/409|focus-without-user-activation/);
    const html = (words: string) => `<h1>${words}</h1>`;
    const css = (colour: string) => `h1 { color: ${colour} }`;
    const boat = await published("Boat", html("Boat"), { files: { "boat.css": css("red") } });
    const page = await open(`${boat}/edit`, mika);
    await rewrite(page, "Boat", html("My boat"));
    await published("Boat", html("Their boat"), { over: boat, base_version: 1, files: { "boat.css": css("green") } });
    await save(page);
    await expect(page.getByText(/^1 part changed both by you and in v2/)).toBeVisible();
    await expect(inside(page, "Source").getByText("Their boat")).toBeVisible();
    await rewrite(page, "My boat", html("Our boat"));
    // Only now she changes the other file, whose text she still has as she has opened it.
    await chooseFile(page, "boat.css");
    await rewrite(page, "red", css("blue"));
    await chooseFile(page, "index.html");
    await save(page);
    await expect(inside(page, "Source").getByText("green")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "File to change" })).toHaveValue("boat.css");
    expect(await stored(boat, "boat.css")).toBe(css("green"));
    await rewrite(page, "blue", css("teal"));
    await save(page);
    await expect(page).toHaveURL(boat);
    expect(await stored(boat, "boat.css")).toBe(css("teal"));
    expect(await stored(boat, "index.html")).toBe(html("Our boat"));
  });
});
