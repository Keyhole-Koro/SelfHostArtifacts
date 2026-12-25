/** Changing the source of a page written in HTML in the browser, with a preview, and two people at the same time. */
import { afterEach, beforeAll, describe, it, mock } from "@artifact/testing";
import type { Page } from "playwright";
import { expect, inside, mayLog, open } from "./browser.ts";
import { openBeside } from "./page.ts";
import { type Person, person, published, stored } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa", "root");
});

afterEach(() => mock.timers.reset());

const save = (page: Page) => page.getByRole("button", { name: "Save" }).click();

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
