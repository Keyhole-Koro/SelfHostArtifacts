/** Changing the files of a page in HTML in the browser: the code, the page beside it as it becomes, and two people at a time. */
import { afterEach, beforeAll, describe, it, mock } from "@rolltop/testing";
import type { FrameLocator, Page } from "playwright";
import { answered, DESK, expect, hold, inside, kept, mayLog, open, PHONE, TABLET } from "./browser.ts";
import { problems } from "./checks.ts";
import { strip } from "./page.ts";
import { said } from "./project.ts";
import { type Person, person, published, stored } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa", "root");
});

afterEach(() => mock.timers.reset());

const DRAWING = "<svg xmlns='http://www.w3.org/2000/svg' width='30' height='20' />";
const LONG = Array.from({ length: 80 }, (_, i) => `<p>Wave ${i + 1}</p>`).join("\n");

/** Where one writes. Before the script has come, there is only a field. */
const code = (page: Page, file = "index.html") =>
  page.locator(".source").getByRole("textbox", { name: `Text of ${file}`, exact: true });
const tools = (page: Page) => page.getByRole("toolbar", { name: "Tools" });
const tool = (page: Page, name: string) => tools(page).getByRole("button", { name, exact: true });
/** The page as it becomes. While it is drawn anew, there are two. */
const preview = (page: Page): FrameLocator =>
  inside(page, "The page as it becomes").frameLocator("iframe:not([inert])");
const save = (page: Page) => page.getByRole("button", { name: "Save" }).click();

/** Opens the editor, and waits until one can write there. */
async function edit(address: string, who = mika, screen: object = DESK, file = "index.html"): Promise<Page> {
  const query = file === "index.html" ? "" : `?file=${encodeURIComponent(file)}`;
  const page = await open(`${address}/edit${query}`, who, screen);
  await expect(code(page, file)).toBeVisible();
  return page;
}
/** Goes to another file by the card of the first tool. */
async function goTo(page: Page, file: string): Promise<void> {
  await tools(page).locator("summary").click();
  await tools(page).locator(`[data-file="${file}"]`).click();
  await expect(code(page, file)).toBeVisible();
}
/** Puts `text` in the place of all that the file has that is open. */
async function rewrite(page: Page, text: string, file?: string): Promise<void> {
  await code(page, file).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

describe("changing the files of a page in HTML", () => {
  it("shows the page beside them as it becomes, and leads back to it, without a page load", async () => {
    const files = { "boat.svg": DRAWING, "boat.css": "h1 { color: red }" };
    const boat = await published("Boat", "<!doctype html>\n<h1>Boat</h1>\n", { files });
    const page = await open(boat, mika);
    await page.evaluate(() => document.body.append("the same document"));
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(code(page)).toBeFocused();
    const drawing = "<img src=boat.svg alt=Drawing>";
    await rewrite(page, `<!doctype html><link rel=stylesheet href=boat.css><h1>Ship</h1>${drawing}`);
    const heading = preview(page).getByRole("heading", { name: "Ship" });
    await expect(heading).toHaveCSS("color", "rgb(255, 0, 0)");
    await expect(preview(page).getByRole("img", { name: "Drawing" })).toHaveJSProperty("naturalWidth", 30);
    await goTo(page, "boat.css");
    await rewrite(page, "h1 { color: rgb(0, 0, 255) }", "boat.css");
    await expect(heading).toHaveCSS("color", "rgb(0, 0, 255)");
    await save(page);
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Boat").getByRole("heading", { name: "Ship" })).toHaveCSS("color", "rgb(0, 0, 255)");
    await expect(page.getByText("the same document")).toBeAttached();
  });

  it("shows the page of the file that is open, in a folder as well, with what its changed scripts do", async () => {
    const files = {
      "sea/tides.html": `<head><script defer src="./tide.js"></script></head><h1>Tides</h1><p></p>`,
      "sea/tide.js": `document.querySelector("p").textContent = "Low";`,
      "sea/boat.svg": DRAWING,
    };
    const page = await edit(await published("Sea", "<h1>Sea</h1>", { files }));
    await expect(preview(page).getByRole("heading", { name: "Sea" })).toBeVisible();
    await goTo(page, "sea/tides.html");
    await expect(preview(page).getByText("Low")).toBeVisible();
    await goTo(page, "sea/tide.js"); // It is no page of its own. The one before stays.
    await rewrite(
      page,
      `addEventListener("load", () => document.querySelector("p").innerHTML = "High</script>")`,
      "sea/tide.js",
    );
    await expect(preview(page).getByText("High")).toBeVisible();
    await goTo(page, "sea/tides.html");
    await rewrite(page, "<h1>Tide</h1><img src=boat.svg alt=Drawing>", "sea/tides.html");
    await expect(preview(page).getByRole("img", { name: "Drawing" })).toHaveJSProperty("naturalWidth", 30);
  });

  it("goes on after an hour, with the page's own files beside them", async () => {
    const boat = await published("Boat", "<h1>Boat</h1>", { files: { "boat.svg": DRAWING } });
    const page = await open("about:blank", mika);
    await page.clock.install(); // the page asks for more time every eight minutes
    await page.goto(`${boat}/edit`);
    await expect(preview(page).getByRole("heading", { name: "Boat" })).toBeVisible();
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 }); // for the site, which runs in this process
    const renewed = page.waitForResponse(/\/lease$/);
    await page.clock.fastForward("01:00:00");
    await renewed;
    await rewrite(page, "<h1>Boat</h1><img src=boat.svg alt=Drawing>");
    await page.clock.runFor(3000);
    await expect(preview(page).getByRole("img", { name: "Drawing" })).toHaveJSProperty("naturalWidth", 30);
  });

  it("keeps the place and the steps back of each file, and the address names the one that is open", async () => {
    const boat = await published("Boat", LONG, { files: { "boat.css": "p { color: red }" } });
    const page = await edit(boat);
    await code(page).click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.insertText("<p>The last</p>");
    await expect(code(page).getByText("The last")).toBeInViewport();
    await goTo(page, "boat.css");
    await expect(page).toHaveURL(`${boat}/edit?file=boat.css`);
    await expect(tool(page, "Undo")).toHaveAttribute("aria-disabled", "true");
    await goTo(page, "index.html");
    await expect(page).toHaveURL(`${boat}/edit`);
    await expect(code(page).getByText("The last")).toBeInViewport();
    await tool(page, "Undo").click();
    await expect(code(page).getByText("The last")).toBeHidden();
    await tool(page, "Redo").click();
    await expect(code(page).getByText("The last")).toBeVisible();
    await page.goto(`${boat}/edit?file=boat.css`);
    await expect(code(page, "boat.css")).toHaveText("p { color: red }");
  });

  it("finds words while one types them, and puts others in their place", async () => {
    const boat = await published("Boat", "<p>Ida</p>\n<p>The sail</p>\n<p>The sand</p>\n<p>The sail</p>\n");
    const page = await edit(boat);
    await page.keyboard.press("ControlOrMeta+f");
    const find = page.getByRole("search");
    await expect(find.getByRole("textbox", { name: "Find in this file" })).toBeFocused();
    await page.keyboard.type("sa", { delay: 40 });
    await expect(find.getByRole("status")).toHaveText("1/3");
    await page.keyboard.type("il", { delay: 40 });
    await expect(find.getByRole("textbox", { name: "Find in this file" })).toHaveValue("sail");
    await expect(find.getByRole("status")).toHaveText("1/2");
    await page.keyboard.press("Enter");
    await expect(find.getByRole("status")).toHaveText("2/2");
    await find.getByRole("textbox", { name: "Replace with" }).fill("mast");
    await page.keyboard.press("Enter");
    await expect(find.getByRole("status")).toHaveText("1/1");
    await expect(code(page)).toContainText("The sail</p><p>The sand</p><p>The mast");
    await find.getByRole("button", { name: "All" }).click();
    await expect(find.getByRole("status")).toHaveText("0/0");
    await find.getByRole("textbox", { name: "Find in this file" }).focus();
    await page.keyboard.press("Escape");
    await expect(find).toBeHidden();
    await expect(code(page)).toBeFocused();
    await save(page);
    await expect(page).toHaveURL(boat);
    expect(await stored(boat, "index.html")).toBe("<p>Ida</p>\n<p>The mast</p>\n<p>The sand</p>\n<p>The mast</p>\n");
  });

  it("can be done with the keys alone, and presses none of the screen's own", async () => {
    const boat = await published("Boat", "<h1>Boat</h1>", { project: "Harbor", files: { "boat.css": "" } });
    const page = await edit(boat);
    await expect(code(page)).toBeFocused();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" /c");
    await page.keyboard.press("Tab");
    await expect(code(page)).toHaveText("  <h1>Boat</h1> /c"); // The line is indented,
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab"); // and with this one leaves it.
    await expect(code(page)).not.toBeFocused();
    await code(page).focus();
    await page.keyboard.press("Alt+F10");
    await expect(tools(page).locator("summary")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(code(page, "boat.css")).toBeFocused();
    // Saving with the keys stays where one writes,
    await page.keyboard.press("ControlOrMeta+s");
    await expect(strip(page)).toHaveText(/^Saved at /);
    await expect(code(page, "boat.css")).toBeFocused();
    expect(await stored(boat, "index.html")).toBe("  <h1>Boat</h1> /c");
    // and the button leads back to the page.
    await page.getByRole("button", { name: "Save" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(boat);
  });

  it("goes on while a save is on its way, in every file, and saves the rest the next time", async () => {
    const boat = await published("Boat", "<h1>Boat</h1>\n<p>Hull</p>\n", { files: { "boat.css": "h1 {}\n" } });
    const page = await edit(boat);
    await code(page).getByText("<p>Hull</p>").click();
    await page.keyboard.press("End");
    await page.keyboard.type("<p>Mast</p>");
    const goOn = await hold(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    await page.keyboard.type("<p>Sail</p>");
    const landed = answered(page, /\/edit$/);
    goOn();
    await landed;
    await expect(strip(page)).toHaveText(/^Saved at /);
    await expect(code(page)).toBeFocused();
    expect(await stored(boat, "index.html")).toBe("<h1>Boat</h1>\n<p>Hull</p><p>Mast</p>\n");
    await expect(code(page)).toContainText("<p>Hull</p><p>Mast</p><p>Sail</p>");
    await expect.poll(() => kept(page)).toContain("<p>Sail</p>");
    // Nobody else has saved between, so a file that is changed only now is not put together with anything.
    await goTo(page, "boat.css");
    await rewrite(page, "h1 { color: navy }\n", "boat.css");
    const next = answered(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await next;
    await expect(strip(page)).toHaveText(/^Saved at \d\d?:\d\d\.$/);
    expect(await stored(boat, "boat.css")).toBe("h1 { color: navy }\n");
    expect(await stored(boat, "index.html")).toBe("<h1>Boat</h1>\n<p>Hull</p><p>Mast</p><p>Sail</p>\n");
    expect(await kept(page)).toBe("");
  });
});

describe("the page beside its files", () => {
  it("leads from its words to their place in the code, and does nothing else that one has not asked for", async () => {
    mayLog(/Blocked autofocusing/); // which is right
    const words = `<h1 id="top">Boat</h1>\n${LONG}\n<p id="made"></p>\n<a href="/">Home</a> <a href="#top">Up</a>\n<button onclick="made.textContent = 2 ** 20">Count</button>\n<input autofocus aria-label="Name">\n<script>document.querySelector("input").focus()</script>`;
    const boat = await published("Boat", words);
    const page = await edit(boat);
    await expect(strip(page)).toHaveText("Press words in the page to come to their place in the code.");
    await preview(page).getByText("Wave 60", { exact: true }).click();
    await expect(code(page).getByText("<p>Wave 60</p>")).toBeInViewport();
    await expect(code(page)).toBeFocused();
    await page.keyboard.insertText("Calm");
    await expect(preview(page).getByText("Calm")).toBeInViewport(); // It is drawn anew where one was in it.
    await expect(code(page)).toBeFocused();
    await expect(strip(page)).toBeEmpty();

    await preview(page).getByRole("button", { name: "Count" }).click();
    await preview(page).getByText("1048576").click();
    await expect(said(page).filter({ hasText: "These words do not stand in the file as they are." })).toBeVisible();
    await preview(page).getByRole("link", { name: "Home" }).click();
    await expect(code(page).getByText("Home")).toBeInViewport();
    await preview(page).getByRole("link", { name: "Up" }).click();
    await expect(preview(page).getByRole("heading", { name: "Boat" })).toBeInViewport();
    await expect(page).toHaveURL(`${boat}/edit`);
  });

  it("closes the menu of the files when it is pressed, on its words or beside them", async () => {
    const boat = await published("Boat", `<h1>Boat</h1>\n<p>It has a red sail.</p>\n<div style="height:300px"></div>`, {
      files: { "tide.html": "<p>High at noon.</p>" },
    });
    const page = await edit(boat);
    const menu = tools(page).locator("details").first();
    await expect(preview(page).getByRole("heading", { name: "Boat" })).toBeVisible();
    for (const press of [
      () => preview(page).getByText("It has a red sail.").click(),
      () =>
        preview(page)
          .locator("div")
          .click({ position: { x: 40, y: 200 } }),
    ]) {
      await tools(page).locator("summary").click();
      await expect(menu).toHaveAttribute("open", "");
      await press();
      await expect(menu).not.toHaveAttribute("open");
    }
  });

  it("cannot say by itself that somebody has pressed something in it", async () => {
    const pressed = `{ type: "artifact:pressed", words: "Boat", at: 0, before: 0 }`;
    const words = `<h1>Boat</h1>\n<p>Tide</p>\n<ul></ul>\n<script>setInterval(() => {
  for (const window of [parent, top]) window.postMessage(${pressed}, "*");
  document.querySelector("ul").textContent += ".";
}, 20)</script>`;
    const page = await edit(await published("Boat", words));
    // Whatever a test asks a frame for counts there as a press. So this one waits outside of it.
    await expect.poll(() => page.frames().length).toBe(3);
    await page.frames().at(-1)!.waitForLoadState();
    await code(page).getByText("<p>Tide</p>").click();
    await page.keyboard.press("End");
    await page.keyboard.type("Low", { delay: 100 });
    await expect(code(page)).toContainText("<h1>Boat</h1><p>Tide</p>Low<ul>");
    await preview(page).getByRole("heading", { name: "Boat" }).click();
    await expect(code(page)).toBeFocused();
    await page.keyboard.insertText("Ship");
    await expect(code(page)).toContainText("<h1>Ship</h1><p>Tide</p>Low<ul>");
  });

  it("stands beside the code, alone or not at all, as one likes it", async () => {
    const boat = await published("Boat", "<h1>Boat</h1>", { files: { "boat.css": "" } });
    const page = await edit(boat);
    const page_ = preview(page).getByRole("heading", { name: "Boat" });
    await expect(page_).toBeVisible();
    await tool(page, "Code").click();
    await expect(page_).toBeHidden();
    await page.reload();
    await expect(code(page)).toBeVisible();
    await expect(tool(page, "Code")).toHaveAttribute("aria-pressed", "true");
    await tool(page, "Page").click();
    await expect(page_).toBeVisible();
    await expect(code(page)).toBeHidden();
    // Its words are a way to the code, and so is a file that has nothing to look at.
    await page_.click();
    await expect(code(page)).toBeVisible();
    await tool(page, "Page").click();
    await goTo(page, "boat.css");
    await expect(tool(page, "Both")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("what somebody has changed in the files and not saved", () => {
  it("is there again after a reload, in each of them, until it is saved", async () => {
    const files = { "boat.css": "h1 { color: red }" };
    const boat = await published("Boat", "<link rel=stylesheet href=boat.css><h1>Boat</h1>", { files });
    const page = await edit(boat);
    await rewrite(page, "<link rel=stylesheet href=boat.css><h1>Ship</h1>");
    await goTo(page, "boat.css");
    await rewrite(page, "h1 { color: blue }", "boat.css");
    await expect.poll(() => kept(page)).toContain("color: blue");
    await page.reload();
    await expect(strip(page)).toContainText(/^Your changes from \d+:\d\d, not saved yet\./);
    await expect(code(page, "boat.css")).toHaveText("h1 { color: blue }");
    await expect(preview(page).getByRole("heading", { name: "Ship" })).toHaveCSS("color", "rgb(0, 0, 255)");

    // It is said on the page as well, and leads to the file that one saw last.
    await page.goto(boat);
    const goOn = page.getByRole("link", { name: "Go on writing" });
    await goOn.click();
    await expect(code(page, "boat.css")).toHaveText("h1 { color: blue }");
    await strip(page).getByRole("button", { name: "Drop it" }).click();
    await expect(code(page, "boat.css")).toHaveText("h1 { color: red }");
    await page.waitForTimeout(600); // "Undo" has come where they pressed: they read it before they press there again
    await strip(page).getByRole("button", { name: "Undo" }).click();
    await expect(code(page, "boat.css")).toHaveText("h1 { color: blue }");
    await save(page);
    await expect(inside(page, "Boat").getByRole("heading", { name: "Ship" })).toHaveCSS("color", "rgb(0, 0, 255)");
    expect(await kept(page)).not.toContain("color: blue");
  });

  it("is what was written after the press, for whoever has gone elsewhere while a save was on its way", async () => {
    const charts = await published("Charts", "The depths.\n", { project: "Harbor" });
    const boat = await published("Boat", "<h1>Boat</h1>\n<p>Hull</p>\n", { project: "Harbor" });
    const page = await edit(boat);
    await code(page).getByText("<p>Hull</p>").click();
    await page.keyboard.press("End");
    await page.keyboard.type("<p>Mast</p>");
    const goOn = await hold(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    await page.keyboard.type("<p>Sail</p>");
    await page.getByRole("link", { name: "Charts" }).first().click();
    await expect(page).toHaveURL(charts);
    await expect(said(page)).toHaveText("Saving “Boat”…");
    goOn();
    await expect(said(page)).toContainText("What you wrote in “Boat” is kept on this device.");
    expect(await stored(boat, "index.html")).toBe("<h1>Boat</h1>\n<p>Hull</p><p>Mast</p>\n");
    // It goes on from what is saved now, so nothing says that there is a newer version.
    await said(page).getByRole("button", { name: "Go on writing" }).click();
    await expect(code(page)).toContainText("<p>Hull</p><p>Mast</p><p>Sail</p>");
    await expect(strip(page)).toContainText(/^Your changes from \d+:\d\d, not saved yet\./);
    const told = page.waitForResponse((one) => one.url().endsWith("/presence") && one.request().method() === "POST");
    await page.reload();
    await (await told).finished();
    await expect(code(page)).toBeVisible();
    await expect(strip(page)).toHaveText(/^Your changes from \d+:\d\d, not saved yet\.\s*Drop it$/);
    await save(page);
    await expect(said(page)).toHaveText("Saved");
    expect(await stored(boat, "index.html")).toBe("<h1>Boat</h1>\n<p>Hull</p><p>Mast</p><p>Sail</p>\n");
  });

  it("stays where it is when another file cannot be opened", async () => {
    mayLog(/ERR_FAILED|Failed to load|access control checks/);
    const boat = await published("Boat", "<h1>Boat</h1>", { files: { "tide.txt": "High" } });
    const page = await edit(boat);
    await rewrite(page, "<h1>Ship</h1>");
    await page.route(/\/files\?/, (route) => route.abort());
    await tools(page).locator("summary").click();
    await tools(page).locator('[data-file="tide.txt"]').click();
    await expect(strip(page)).toContainText("tide.txt could not be opened.");
    await expect(code(page)).toHaveText("<h1>Ship</h1>");
    await page.unroute(/\/files\?/);
    await strip(page).getByRole("button", { name: "Try again" }).click();
    await expect(code(page, "tide.txt")).toHaveText("High");
    await expect(strip(page)).not.toContainText("could not be opened");
  });

  it("can be saved without a script as well, one file at a time", async () => {
    const boat = await published("Boat", "<h1>Boat</h1>", { files: { "boat.css": "h1 { color: red }" } });
    const page = await open(`${boat}/edit`, mika, { ...DESK, javaScriptEnabled: false });
    await tools(page).locator("summary").click();
    await tools(page).getByRole("link", { name: "boat.css" }).click();
    const field = page.getByRole("textbox", { name: "Text of boat.css" });
    await expect(field).toHaveValue("h1 { color: red }");
    await field.fill("h1 { color: blue }");
    await save(page);
    await expect(page).toHaveURL(new RegExp(`${boat}\\?did=`));
    expect([await stored(boat, "boat.css"), await stored(boat, "index.html")]).toEqual([
      "h1 { color: blue }",
      "<h1>Boat</h1>",
    ]);
  });
});

describe("changing the files together with others", () => {
  it("shows both sides where two have changed the same, and goes on with what one chooses", async () => {
    mayLog(/409/);
    const files = { "boat.css": "h1 {\n  color: red;\n}\n" };
    const boat = await published("Boat", "<h1>Boat</h1>\n<p>Red</p>\n", { files });
    const [hers, his] = [await edit(boat), await edit(boat, noa)];
    const paint = async (page: Page, words: string, colour: string) => {
      await rewrite(page, `<h1>Boat</h1>\n<p>${words}</p>\n`);
      await goTo(page, "boat.css");
      await rewrite(page, `h1 {\n  color: ${colour};\n}\n`, "boat.css");
      await save(page);
    };
    await paint(hers, "Blue", "blue");
    await expect(hers).toHaveURL(boat);
    await paint(his, "Green", "green");
    const sides = his.locator(".sides");
    await expect(sides.getByText("Mika changed the same 2 places in version 2. Choose what stays.")).toBeVisible();
    await expect(sides.getByRole("heading")).toHaveText(["index.html", "boat.css"]);
    await sides.getByRole("button", { name: "Mika" }).first().click();
    await sides.getByRole("button", { name: "Yours" }).last().click();
    await sides.getByRole("button", { name: "Go on with this" }).click();
    await expect(code(his, "boat.css")).toHaveText("h1 {  color: green;}");
    await expect(strip(his)).toHaveText("Look at it once more, and save.");
    await expect(preview(his).getByText("Blue")).toBeVisible();
    await save(his);
    await expect(his).toHaveURL(boat);
    expect(await stored(boat, "index.html")).toBe("<h1>Boat</h1>\n<p>Blue</p>\n");
    expect(await stored(boat, "boat.css")).toBe("h1 {\n  color: green;\n}\n");
  });

  it("shows the sides of the files as they stand, with what was written after the press", async () => {
    mayLog(/409/);
    const boat = await published("Boat", "<h1>Boat</h1>\n<p>Red</p>\n");
    const page = await edit(boat);
    await published("Boat", "<h1>Boat</h1>\n<p>Blue</p>\n", { over: boat, base_version: 1 });
    await code(page).getByText("<p>Red</p>").click();
    await page.keyboard.press("End");
    await page.keyboard.type("<p>Mast</p>");
    const goOn = await hold(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    await page.keyboard.type("<p>Sail</p>");
    goOn();
    const sides = page.locator(".sides");
    await expect(sides.getByText("<p>Red</p><p>Mast</p><p>Sail</p>")).toBeVisible();
    await sides.getByRole("button", { name: "Yours" }).click();
    await sides.getByRole("button", { name: "Go on with this" }).click();
    await expect(code(page)).toContainText("<p>Red</p><p>Mast</p><p>Sail</p>");
    await save(page);
    await expect(page).toHaveURL(boat);
    expect(await stored(boat, "index.html")).toBe("<h1>Boat</h1>\n<p>Red</p><p>Mast</p><p>Sail</p>\n");
  });

  it("puts each file together from the version that its text is from, so that no other change is lost", async () => {
    mayLog(/409/);
    const html = (words: string) => `<h1>${words}</h1>`;
    const css = (colour: string) => `h1 { color: ${colour} }`;
    const boat = await published("Boat", html("Boat"), { files: { "boat.css": css("red") } });
    const page = await edit(boat);
    await rewrite(page, html("My boat"));
    await published("Boat", html("Their boat"), { over: boat, base_version: 1, files: { "boat.css": css("green") } });
    await save(page);
    const sides = page.locator(".sides");
    await expect(sides.getByText("Their boat")).toBeVisible();
    await sides.getByRole("button", { name: "Go on with this" }).click();
    await rewrite(page, html("Our boat"));
    // Only now she changes the other file, whose text is still that of the version that she has opened.
    await goTo(page, "boat.css");
    await rewrite(page, css("blue"), "boat.css");
    await goTo(page, "index.html");
    await save(page);
    await expect(sides.getByRole("heading")).toHaveText(["boat.css"]);
    await expect(sides.getByText(css("green"))).toBeVisible();
    expect(await stored(boat, "boat.css")).toBe(css("green"));
    await sides.getByRole("button", { name: "Go on with this" }).click();
    await rewrite(page, css("teal"), "boat.css");
    await save(page);
    await expect(page).toHaveURL(boat);
    expect(await stored(boat, "boat.css")).toBe(css("teal"));
    expect(await stored(boat, "index.html")).toBe(html("Our boat"));
  });
});

describe("a save of the files that is tried again", () => {
  it("names for each file the version that its text is from by then, so that no other change is lost", async () => {
    mayLog(/409/);
    const css = (colour: string, margin: string) =>
      `h1 { color: ${colour} }\n\nbody {}\n\nhr {}\n\np { margin: ${margin} }\n`;
    const boat = await published("Boat", "<h1>Boat</h1>\n", { files: { "boat.css": css("red", "0") } });
    const page = await edit(boat);
    const theirs = { over: boat, base_version: 1, files: { "boat.css": css("green", "0") } };
    await published("Boat", "<h1>Boat</h1>\n", theirs);
    // Her first save is put together with theirs: index.html goes back to version 3 now, boat.css still to the first.
    await rewrite(page, "<h1>My boat</h1>\n");
    const landed = answered(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await landed;
    await expect(strip(page)).toHaveText(/^Saved at .*, together with what others have changed\.$/);
    // The next one is overtaken by another save in the same instant, and she writes in the other file meanwhile.
    await code(page).click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("<p>Mast</p>");
    let overtake = () => {};
    let isFirst = true;
    await page.route(/\/edit$/, async (route) => {
      if (route.request().method() !== "POST" || !isFirst) return route.continue();
      isFirst = false;
      await new Promise<void>((done) => (overtake = done));
      const body = JSON.stringify({ error: "Somebody else saved in the same moment.", current_version: 3 });
      await route.fulfill({ status: 409, contentType: "application/json", body });
    });
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    await goTo(page, "boat.css");
    await rewrite(page, css("red", "1em"), "boat.css");
    const again = answered(page, /\/edit$/, 2);
    overtake();
    await again;
    await expect(strip(page)).toHaveText(/^Saved at /);
    expect(await stored(boat, "boat.css")).toBe(css("green", "1em"));
  });
});

describe("changing the files by finger", () => {
  for (const [size, screen] of Object.entries({ "a phone": PHONE, "a tablet": TABLET }))
    it(`works on ${size}, where every tool and card can be hit and read`, async () => {
      const head = '<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="boat.css">';
      const files = { "a/very/long/way/to/the/tides-of-the-year.json": "[]\n", "boat.css": "h1 { color: red }\n" };
      const boat = await published("Boat", `${head}<h1>Boat</h1>\n${LONG}`, { project: "Harbor", files });
      const page = await edit(boat, mika, screen);
      const fine = async () => expect(await problems(page, { byFinger: true })).toEqual([]);
      await expect(code(page)).not.toBeFocused(); // that would bring up the keyboard
      await fine();
      if (screen === PHONE) await tool(page, "Page").tap();
      await preview(page).getByText("Wave 5", { exact: true }).tap();
      await expect(code(page).getByText("<p>Wave 5</p>")).toBeInViewport();
      await expect(code(page)).not.toBeFocused();
      await fine();
      await tool(page, "Find").tap();
      await page.keyboard.type("wave 7");
      await expect(page.getByRole("search").getByRole("status")).toHaveText("1/11");
      await fine();
      await page.getByRole("search").getByRole("button", { name: "Close" }).tap();
      await tools(page).locator("summary").tap();
      await fine();
      await tools(page).getByText("tides-of-the-year.json").tap();
      await expect(code(page, "a/very/long/way/to/the/tides-of-the-year.json")).toBeVisible();
      await fine();
      await goTo(page, "boat.css");
      await code(page, "boat.css").tap();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.insertText("h1 { color: rgb(0, 0, 255) }\n");
      await save(page);
      await expect(inside(page, "Boat").getByRole("heading")).toHaveCSS("color", "rgb(0, 0, 255)");
    });
});
