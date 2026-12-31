/** Writing in a page in the browser: its text as the page shows it, the tools above it, pictures, and what is not saved yet. */
import { afterEach, beforeAll, describe, it, mock } from "@codesk/testing";
import type { Locator, Page } from "playwright";
import { comeBack, DESK, expect, hold, inside, kept, mayLog, open, PHONE, TABLET } from "./browser.ts";
import { problems } from "./checks.ts";
import { strip, textOf } from "./page.ts";
import { said } from "./project.ts";
import { elsewhere, type Person, person, published, stored } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa", "root");
});

afterEach(() => mock.timers.reset());

const BOAT = "The boat is red.\n";

/** Where one writes, and the field that has the same as Markdown. */
const field = (page: Page) => page.getByRole("textbox", { name: "Text of the page, in Markdown" });
const title = (page: Page) => page.getByRole("textbox", { name: "Title" });
const tools = (page: Page) => page.getByRole("toolbar", { name: "Tools" });
const tool = (page: Page, name: string) => tools(page).getByLabel(name, { exact: true });
/** Turns the text into its Markdown, and back. */
const toggle = (page: Page) => tools(page).getByRole("button", { name: "Markdown", exact: true });
/** The first tool, which says what one is in. */
const kind = (page: Page) => tools(page).locator("summary").first();
const inCard = (page: Page, name: string) => tools(page).getByRole("button", { name, exact: true });
const save = (page: Page) => page.getByRole("button", { name: "Save" }).click();

/** Opens the editor, and waits until one can write there. */
async function edit(address: string, who = mika, screen: object = DESK): Promise<Page> {
  const page = await open(`${address}/edit`, who, screen);
  await expect(textOf(page)).toBeVisible();
  return page;
}

/** Puts the caret behind the words with which a line ends. */
async function goBehind(page: Page, words: string): Promise<void> {
  await textOf(page).getByText(words).first().click();
  await page.keyboard.press("End");
}
async function writeBehind(page: Page, words: string, more: string): Promise<void> {
  await goBehind(page, words);
  await page.keyboard.type(more);
}

/**
 * The way back shows the screen at once as it was, and a moment later as the site has it now. Resolves when that has
 * come, after `back` has led there.
 */
async function backAndDrawnAnew(page: Page): Promise<void> {
  await page.evaluate(() => {
    const isDrawn = new Promise<void>((done) =>
      document.addEventListener("turned", (event) => (event as CustomEvent).detail === "refresh" && done()),
    );
    Object.assign(window, { isDrawn });
  });
  await page.goBack();
  await page.evaluate(() => (window as unknown as { isDrawn: Promise<void> }).isDrawn);
}

describe("writing in a page", () => {
  it("changes its title and its text, without a page load", async () => {
    const boat = await published("Boat", BOAT);
    const page = await open(boat, mika);
    await page.evaluate(() => document.body.append("the same document"));
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(textOf(page)).toBeFocused();
    await title(page).fill("Our boat");
    await page.keyboard.press("Enter"); // leads to the text
    await expect(textOf(page)).toBeFocused();
    await writeBehind(page, "The boat is red.", " It floats.");
    await save(page);
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Our boat").getByText("The boat is red. It floats.")).toBeVisible();
    await expect(page.getByRole("banner").getByText("Our boat")).toBeVisible();
    await expect(page.getByText("the same document")).toBeAttached();
    expect(await stored(boat)).toBe("The boat is red. It floats.\n");
  });

  it("leaves everything as it was that nobody touched, whatever it looks like", async () => {
    const words =
      "- Red\n- Blue\n\n<!-- paint -->\n* * *\nSee [the shop][s] &amp; more\n\n[s]: https://example.com/shop";
    const boat = await published("Boat", words);
    const page = await edit(boat);
    await title(page).fill("Our boat");
    await save(page);
    await expect(inside(page, "Our boat").getByText("Blue")).toBeVisible();
    expect(await stored(boat)).toBe(words);
    await page.getByRole("link", { name: "Edit" }).click();
    await writeBehind(page, "Blue", " and white");
    // Saving with the keys stays in the text, and the button leads back to the page.
    await page.keyboard.press("ControlOrMeta+s");
    await expect(strip(page)).toHaveText(/^Saved at /);
    expect(await stored(boat)).toBe(words.replace("Blue", "Blue and white"));
    await save(page);
    await expect(inside(page, "Our boat").getByText("Blue and white")).toBeVisible();
    expect(await stored(boat)).toBe(words.replace("Blue", "Blue and white"));
  });

  it("makes of the signs of Markdown what they mean, while one types them", async () => {
    const page = await edit(await published("Plan", "# Plan\n"));
    // Below the title of a new page there is a line to begin in.
    await page.keyboard.type("## Food");
    await page.keyboard.press("Enter");
    for (const line of ["- [ ] bread", "salt", ""]) {
      await page.keyboard.type(line);
      await page.keyboard.press("Enter");
    }
    await page.keyboard.type("Sail **early** and `quietly`.");
    await expect(textOf(page).getByRole("heading", { name: "Food" })).toBeVisible();
    await expect(textOf(page).getByRole("checkbox")).toHaveCount(2);
    await textOf(page).getByRole("checkbox", { name: "bread" }).click();
    await expect(textOf(page).locator("strong")).toHaveText("early");
    await save(page);
    const shown = inside(page, "Plan");
    await expect(shown.getByRole("checkbox", { name: "bread" })).toBeChecked();
    await expect(shown.getByRole("checkbox", { name: "salt" })).not.toBeChecked();
    expect(await stored(new URL(page.url()).pathname)).toBe(
      "# Plan\n\n## Food\n\n- [x] bread\n- [ ] salt\n\nSail **early** and `quietly`.\n",
    );
  });

  it("goes on at the same place in Markdown, and back", async () => {
    const boat = await published(
      "Boat",
      `# Boat\n\n${"More of it.\n\n".repeat(60)}The **sail** is white.\n\nThe end.\n`,
    );
    const page = await edit(boat);
    await goBehind(page, "The sail");
    await toggle(page).click();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(" The mast too.");
    await expect(field(page)).toBeInViewport();
    await expect(field(page)).toHaveValue(/The \*\*sail\*\* is white\. The mast too\.\n\nThe end\.\n$/);
    await toggle(page).click();
    await page.keyboard.type(" And the flag.");
    await expect(textOf(page).getByText("The sail is white. The mast too. And the flag.")).toBeInViewport();
    await save(page);
    await expect(page).toHaveURL(boat);
    expect(await stored(boat)).toContain("The **sail** is white. The mast too. And the flag.\n\nThe end.\n");
  });

  it("keeps a title that somebody else has given to the page meanwhile", async () => {
    const boat = await published("Boat", BOAT);
    const page = await edit(boat);
    await published("Our boat", BOAT, { over: boat, base_version: 1 });
    await writeBehind(page, "The boat is red.", " It floats.");
    await save(page);
    await expect(inside(page, "Our boat").getByText("The boat is red. It floats.")).toBeVisible();
  });

  it("presses none of the screen's own keys, and has its own", async () => {
    const boat = await published("Boat", BOAT, { project: "Harbor" });
    const page = await edit(boat);
    await writeBehind(page, "The boat is red.", " /c");
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("ControlOrMeta+b");
    await expect(textOf(page).locator("strong")).toHaveText("The boat is red. /c");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(textOf(page).locator("strong")).toBeHidden();
    await expect(page).toHaveURL(`${boat}/edit`);
  });
});

describe("the tools above a text", () => {
  it("say what one is in, and make something else of it", async () => {
    const page = await edit(await published("Boat", BOAT));
    await textOf(page).getByText("The boat").dblclick(); // which selects a word
    await expect(tool(page, "Bold")).toHaveAttribute("aria-pressed", "false");
    await tool(page, "Bold").click();
    await expect(tool(page, "Bold")).toHaveAttribute("aria-pressed", "true");
    await expect(textOf(page).locator("strong")).toHaveCount(1);
    await expect(textOf(page)).toBeFocused();
    await expect(kind(page)).toHaveText("Text");
    await kind(page).click();
    await inCard(page, "Heading 2").click();
    await expect(kind(page)).toHaveText("Heading 2");
    await expect(textOf(page).getByRole("heading", { level: 2 })).toHaveText("The boat is red.");
    await tool(page, "Undo").click();
    await tool(page, "Undo").click();
    await expect(tool(page, "Undo")).toHaveAttribute("aria-disabled", "true");
    await expect(textOf(page).locator("strong")).toHaveCount(0);
    await tool(page, "Redo").click();
    await expect(textOf(page).locator("strong")).toHaveCount(1);
  });

  it("can be used with the keys alone", async () => {
    const page = await edit(await published("Boat", BOAT));
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Alt+F10");
    await expect(kind(page)).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(tool(page, "Bold")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(textOf(page).locator("strong")).toHaveText("The boat is red.");
    await expect(textOf(page)).toBeFocused();
    await page.keyboard.press("Alt+F10");
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await expect(inCard(page, "Text")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(textOf(page).getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+k");
    const link = page.getByRole("combobox", { name: "Name of a page, or an address" });
    await expect(link).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(link).toBeHidden();
    await expect(textOf(page)).toBeFocused();
  });

  it("put in a link to a page or to an address, and take it away", async () => {
    const more = { project: "Harbor" };
    const garden = await published("Garden", "Beans.\n", more);
    const map = await published("Map", "Look here: the ropes.\n", more);
    const page = await edit(map);
    await writeBehind(page, "Look here", " And ");
    await tool(page, "Link").click();
    // Whoever types fast has pressed Enter before the site has answered.
    await page.keyboard.type("gard");
    await page.keyboard.press("Enter");
    const link = textOf(page).getByRole("link", { name: "Garden" });
    await expect(link).toHaveAttribute("href", garden);
    await expect(textOf(page)).toBeFocused();
    await textOf(page)
      .getByText("ropes")
      .dblclick({ position: { x: 2, y: 8 } });
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("example.com/look");
    await page.keyboard.press("Enter");
    await expect(textOf(page).getByRole("link", { name: "Look" })).toHaveAttribute("href", "https://example.com/look");
    await textOf(page).getByRole("link", { name: "Look" }).click();
    await tool(page, "Link").click();
    await expect(tools(page).getByText("https://example.com/look")).toBeVisible();
    await expect(tools(page).getByRole("link", { name: "Open" })).toHaveAttribute("href", "https://example.com/look");
    await inCard(page, "No link any more").click();
    await expect(textOf(page).getByRole("link")).toHaveCount(1);
    await save(page);
    await expect(inside(page, "Map").getByRole("link", { name: "Garden" })).toHaveAttribute("href", garden);
    expect(await stored(map)).toBe(`Look here: the ropes. And [Garden](${garden})\n`);
  });

  it("open a link in a tab, while a press on it only leads into its words", async () => {
    const files = { "tide.txt": "High at noon." };
    const page = await edit(await published("Boat", "The [sail](#sail), the [tide](tide.txt).\n", { files }));
    await textOf(page).getByRole("link", { name: "tide" }).click();
    await expect(page).toHaveURL(/edit$/);
    const tab = page.context().waitForEvent("page");
    await textOf(page)
      .getByRole("link", { name: "tide" })
      .click({ modifiers: ["ControlOrMeta"] });
    await expect((await tab).getByText("High at noon.")).toBeVisible();
    await textOf(page).getByRole("link", { name: "sail" }).click();
    await tool(page, "Link").click();
    await expect(tools(page).getByRole("link", { name: "Open" })).toHaveAttribute("href", /^\/a\/\w+#sail$/);
  });

  it("put in a field to fill in, lists of pages and the text of another page", async () => {
    const more = { project: "Harbor" };
    await published("Weather", "Wind from the north.\n", { ...more, labels: ["sky"] });
    const page = await edit(await published("Captain", "Who sails:\n", more));
    const put = async (name: string) => {
      await tool(page, "Put in").click();
      await inCard(page, name).click();
    };
    await writeBehind(page, "Who sails:", " ");
    await put("Field to fill in");
    await textOf(page).locator("[data-field]").click();
    await tools(page).getByRole("textbox", { name: "Filled in" }).fill("Noa | Mika");
    await page.keyboard.press("Enter");
    await expect(textOf(page).locator("[data-field]")).toHaveText("Noa | Mika");
    await page.keyboard.press("ArrowRight");
    await put("Pages with a label…");
    await inCard(page, "sky").click();
    await expect(textOf(page).getByText("Pages with the label “sky”")).toBeVisible();
    await put("Text of another page…");
    await page.getByRole("combobox", { name: "Name of the page" }).fill("weath");
    await tools(page).getByRole("option", { name: "Weather" }).click();
    await expect(textOf(page).getByText("Text of “Weather”")).toBeVisible();
    await save(page);
    const shown = inside(page, "Captain");
    await expect(shown.getByRole("textbox")).toHaveValue("Noa | Mika");
    await expect(shown.getByRole("listitem").filter({ hasText: "Weather" })).toBeVisible();
    await expect(shown.getByText("Wind from the north.")).toBeVisible();
  });

  it("make a table, and add to it", async () => {
    const boat = await published("Boats", "Ours:\n");
    const page = await edit(boat);
    await goBehind(page, "Ours:");
    await tool(page, "Put in").click();
    await inCard(page, "Table").click();
    for (const cell of ["Boat", "Colour", "", "Ida", "red", "", "Tern", "blue", ""]) {
      await page.keyboard.type(cell);
      await page.keyboard.press("Tab");
    }
    await page.keyboard.type("Gull"); // in a row that came with the last key
    await expect(textOf(page).getByRole("row")).toHaveCount(4);
    await expect(kind(page)).toHaveText("Table");
    await textOf(page).getByRole("columnheader").last().click();
    await kind(page).click();
    await inCard(page, "Delete column").click();
    await page.keyboard.press("Escape"); // It stays open for more of that.
    await textOf(page).getByText("blue").click();
    await kind(page).click();
    await inCard(page, "To the right").click();
    await page.keyboard.press("Escape");
    await save(page);
    await expect(inside(page, "Boats").getByRole("cell", { name: "blue" })).toHaveCSS("text-align", "right");
    expect(await stored(boat)).toBe(
      "Ours:\n\n| Boat | Colour |\n| --- | ---: |\n| Ida | red |\n| Tern | blue |\n| Gull |  |\n",
    );
  });
});

/** A picture as a file, in the page. */
const asFile = (page: Page, name: string) =>
  page.evaluateHandle(async (called) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 30, height: 20 });
    canvas.getContext("2d")!.fillRect(0, 0, 9, 9);
    const blob = await new Promise<Blob>((done) => canvas.toBlob((one) => done(one!)));
    const data = new DataTransfer();
    data.items.add(new File([blob], called, { type: "image/png" }));
    return data;
  }, name);
const paste = async (page: Page, where: Locator, name: string) => {
  const data = await asFile(page, name);
  await where.evaluate(
    (element, clipboardData) =>
      element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true })),
    data,
  );
};
const isShown = (picture: Locator) => expect(picture).toHaveJSProperty("naturalWidth", 30);

describe("pictures in a text", () => {
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20" />`;

  it("that stand beside it are shown, and keep their paths", async () => {
    const words = "The boat is red. ![Drawing](boat.svg) ![Sea](https://example.com/sea.png)\n";
    const files = { "docs/boat.md": words, "docs/boat.svg": drawing };
    const boat = await published("Boat", "", { entry: "docs/boat.md", files });
    const page = await edit(boat);
    await isShown(textOf(page).getByRole("img", { name: "Drawing" }));
    await expect(textOf(page).getByText("This picture is not shown here")).toBeVisible(); // it is on another site
    await textOf(page)
      .getByText("The boat is red.")
      .click({ position: { x: 1, y: 12 } });
    await page.keyboard.type("Look: ");
    await save(page);
    await expect(page).toHaveURL(boat);
    expect(await stored(boat, "docs/boat.md")).toBe(`Look: ${words}`);
  });

  it("are still found after an hour", async () => {
    const boat = await published("Boat", "![Drawing](boat.svg)\n", {
      files: { "boat.svg": drawing, "tide.svg": drawing },
    });
    const page = await edit(boat);
    await isShown(textOf(page).getByRole("img", { name: "Drawing" }));
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 }); // for the site, which runs in this process
    mayLog(/Failed to load resource/);
    await toggle(page).click();
    await field(page).fill("![Drawing](boat.svg)\n\n![Tide](tide.svg)\n");
    await toggle(page).click();
    await isShown(textOf(page).getByRole("img", { name: "Tide" }));
  });

  it("are pasted, dropped and picked, and come to the site with the text", async () => {
    const boat = await published("Boat", BOAT);
    const page = await edit(boat);
    await goBehind(page, "The boat is red.");
    await paste(page, textOf(page), "The sail.png");
    await isShown(textOf(page).getByRole("img", { name: "The sail" }));
    const dataTransfer = await asFile(page, "mast.png");
    const { x, y } = (await textOf(page).getByText("The boat is red.").boundingBox())!;
    await textOf(page).dispatchEvent("drop", { dataTransfer, clientX: x + 2, clientY: y + 5 });
    await isShown(textOf(page).getByRole("img", { name: "mast" }));
    const chooser = page.waitForEvent("filechooser");
    await tool(page, "Put in").click();
    await inCard(page, "Picture").click();
    await (await chooser).setFiles({ name: "flag.png", mimeType: "image/png", buffer: PIXEL });
    await expect(textOf(page).getByRole("img", { name: "flag" })).toHaveJSProperty("naturalWidth", 1);
    // What it shows is said to whoever does not see it.
    await textOf(page).getByRole("img", { name: "flag" }).click();
    await kind(page).click();
    await tools(page)
      .getByRole("textbox", { name: /^What it shows/ })
      .fill("A red flag");
    await page.keyboard.press("Enter");
    await save(page);
    await expect(page).toHaveURL(boat);
    const shown = inside(page, "Boat");
    for (const name of ["The sail", "mast"]) await isShown(shown.getByRole("img", { name }));
    await expect(shown.getByRole("img", { name: "A red flag" })).toHaveJSProperty("naturalWidth", 1);
    expect(await stored(boat)).toMatch(/!\[The sail\]\(pictures\/the-sail-[\da-f]{6}\.png\)/);
  });

  it("that are none are refused in words", async () => {
    const page = await edit(await published("Boat", BOAT));
    await page.locator('.tools input[type="file"]').setInputFiles({
      name: "boat.tiff",
      mimeType: "image/tiff",
      buffer: Buffer.from("no picture"),
    });
    await expect(said(page).filter({ hasText: "“boat.tiff” is no picture that can be shown here" })).toBeVisible();
    await expect(textOf(page)).toHaveText("The boat is red.");
  });
});

/** A picture of one point. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** How many pictures of drafts the browser keeps. */
const keptPictures = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((done) => {
        const asked = indexedDB.open("write", 1);
        asked.onsuccess = () => {
          const count = asked.result.transaction("pictures").objectStore("pictures").count();
          count.onsuccess = () => done(count.result);
        };
      }),
  );

describe("what somebody has written and not saved", () => {
  /** Waits until the browser has kept it. */
  const isKept = (page: Page, words: string) => expect.poll(() => kept(page)).toContain(words);

  it("is there again after a reload, with its pictures, until it is saved", async () => {
    const boat = await published("Boat", BOAT);
    const page = await edit(boat);
    await title(page).fill("Our boat");
    await writeBehind(page, "The boat is red.", " It floats. ");
    await paste(page, textOf(page), "sail.png");
    await isShown(textOf(page).getByRole("img", { name: "sail" }));
    await isKept(page, "pictures/sail-");
    await expect.poll(() => keptPictures(page)).toBe(1);
    await page.reload();
    await expect(strip(page)).toContainText(/^Your changes from \d+:\d\d, not saved yet\./);
    await expect(title(page)).toHaveValue("Our boat");
    await expect(textOf(page)).toContainText("The boat is red. It floats.");
    await isShown(textOf(page).getByRole("img", { name: "sail" }));
    await save(page);
    await isShown(inside(page, "Our boat").getByRole("img", { name: "sail" }));
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(textOf(page)).toContainText("The boat is red. It floats.");
    await expect(strip(page)).toBeEmpty();
    await expect.poll(() => keptPictures(page)).toBe(0);
  });

  it("stays when one goes somewhere else, which is said, and one can go on", async () => {
    const boat = await published("Boat", BOAT);
    const page = await open(boat, mika);
    await page.getByRole("link", { name: "Edit" }).click();
    await writeBehind(page, "The boat is red.", " It floats.");
    await page.goBack();
    await expect(said(page).getByText("What you wrote in “Boat” is kept on this device.")).toBeVisible();
    await expect(inside(page, "Boat").getByText("The boat is red.", { exact: true })).toBeVisible();
    const goOn = page.getByRole("banner").getByRole("link", { name: "Go on writing" });
    await expect(goOn).toBeVisible();
    await page.reload();
    await goOn.click();
    await expect(textOf(page)).toHaveText("The boat is red. It floats.");
    // It is dropped, taken back, and dropped once more.
    const drop = strip(page).getByRole("button", { name: "Drop it" });
    await drop.click();
    await expect(textOf(page)).toHaveText("The boat is red.");
    await page.waitForTimeout(600); // "Undo" has come where they pressed: they read it before they press there again
    await strip(page).getByRole("button", { name: "Undo" }).click();
    await expect(textOf(page)).toHaveText("The boat is red. It floats.");
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(said(page).getByText("Dropped")).toBeVisible();
    await expect(page.getByRole("banner").getByRole("link", { name: "Edit" })).toBeVisible();
    await said(page).getByRole("button", { name: "Undo" }).click();
    await expect(textOf(page)).toHaveText("The boat is red. It floats.");
  });

  it("is dropped by a double click as by one: the second press does not take it back", async () => {
    const boat = await published("Boat", BOAT);
    const page = await edit(boat);
    await writeBehind(page, "The boat is red.", " It floats.");
    await isKept(page, "It floats.");
    await page.reload();
    await expect(textOf(page)).toHaveText("The boat is red. It floats.");
    const drop = strip(page).getByRole("button", { name: "Drop it" });
    const undo = strip(page).getByRole("button", { name: "Undo" });
    // "Undo" comes where "Drop it" was.
    const spot = (await drop.boundingBox())!;
    const at = { x: spot.x + 12, y: spot.y + spot.height / 2 };
    await page.mouse.click(at.x, at.y, { clickCount: 2, delay: 30 });
    await expect(undo).toBeVisible();
    const there = (await undo.boundingBox())!;
    expect(at.x, "the second press was on it").toBeGreaterThan(there.x);
    expect(at.x).toBeLessThan(there.x + there.width);
    await expect(textOf(page)).toHaveText("The boat is red.");
    // Whoever has read it presses it.
    await page.waitForTimeout(600);
    await page.mouse.click(at.x, at.y);
    await expect(textOf(page)).toHaveText("The boat is red. It floats.");
  });

  it("is given up without a trace", async () => {
    const boat = await published("Boat", BOAT);
    const page = await edit(boat);
    await writeBehind(page, "The boat is red.", " It sinks.");
    await isKept(page, "It sinks.");
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(inside(page, "Boat").getByText("The boat is red.", { exact: true })).toBeVisible();
    expect(await kept(page)).not.toContain("It sinks.");
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(textOf(page)).toHaveText("The boat is red.");
  });

  it("is none where nobody has written anything, whatever the text ends with", async () => {
    const boat = await published("Boat", "The boat is red."); // without a line break at its end
    const page = await open(boat, mika);
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(textOf(page)).toBeVisible();
    await page.goBack();
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await expect(said(page)).toBeHidden();
    await expect(page.getByRole("banner").getByRole("link", { name: "Edit" })).toBeVisible();
  });

  it("is saved for whoever has gone elsewhere while the save was on its way, which is said there", async () => {
    const charts = await published("Charts", "The depths.\n", { project: "Harbor" });
    const boat = await published("Boat", BOAT, { project: "Harbor" });
    const page = await open(boat, mika);
    await page.getByRole("link", { name: "Edit" }).click();
    await writeBehind(page, "The boat is red.", " It floats.");
    await isKept(page, "It floats.");
    const goOn = await hold(page, /\/edit$/);
    await save(page);
    await expect(page.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    await page.getByRole("link", { name: "Charts" }).first().click();
    await expect(page).toHaveURL(charts);
    // It is on its way, and that is what is said: there is nothing to go on with.
    await expect(said(page)).toHaveText("Saving “Boat”…");
    goOn();
    await expect(said(page)).toHaveText("“Boat” is saved.");
    expect(await stored(boat)).toBe("The boat is red. It floats.\n");
    expect(await kept(page)).not.toContain("It floats.");
    await page.goto(boat);
    await expect(inside(page, "Boat").getByText("The boat is red. It floats.")).toBeVisible();
    await expect(page.getByRole("banner").getByRole("link", { name: "Edit" })).toBeVisible();
    await page.getByRole("banner").getByRole("link", { name: "Edit" }).click();
    await expect(textOf(page)).toHaveText("The boat is red. It floats.");
    await expect(strip(page)).toBeEmpty();
  });

  it("is shown by the page to whoever has gone back to it while the save was on its way", async () => {
    const boat = await published("Boat", BOAT);
    const page = await open(boat, mika);
    await page.getByRole("link", { name: "Edit" }).click();
    await writeBehind(page, "The boat is red.", " It floats.");
    const goOn = await hold(page, /\/edit$/);
    await save(page);
    await expect(page.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    await page.goBack();
    await expect(inside(page, "Boat").getByText("The boat is red.", { exact: true })).toBeVisible();
    goOn();
    await expect(inside(page, "Boat").getByText("The boat is red. It floats.")).toBeVisible();
    await expect(said(page)).toHaveText("Saved");
    await expect(page).toHaveURL(boat);
    await expect(page.getByRole("banner").getByRole("link", { name: "Edit" })).toBeVisible();
    await expect(strip(page)).toBeEmpty();
    expect(await kept(page)).not.toContain("It floats.");
  });

  it("is still said to whoever has gone back, when the screen there is drawn anew a moment later", async () => {
    const boat = await published("Boat", BOAT);
    const page = await open(boat, mika);
    await page.getByRole("link", { name: "Edit" }).click();
    await writeBehind(page, "The boat is red.", " It floats.");
    await isKept(page, "It floats.");
    await backAndDrawnAnew(page);
    await expect(said(page)).toContainText("What you wrote in “Boat” is kept on this device.");
    // The line goes on from there, and so does a save that was on its way.
    await said(page).getByRole("button", { name: "Go on writing" }).click();
    await expect(textOf(page)).toHaveText("The boat is red. It floats.");
    const goOn = await hold(page, /\/edit$/);
    await save(page);
    await expect(page.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    await backAndDrawnAnew(page);
    await expect(said(page)).toHaveText("Saving “Boat”…");
    goOn();
    await expect(said(page)).toHaveText("Saved");
  });

  it("is said on the screen that comes, when the save comes home while that screen is on its way", async () => {
    const tides = await published("Tides", "High at noon.\n", { project: "Harbor" });
    const charts = await published("Charts", "The depths.\n", { project: "Harbor" });
    const boat = await published("Boat", BOAT, { project: "Harbor" });
    const page = await edit(boat);
    await writeBehind(page, "The boat is red.", " It floats.");
    const saves = await hold(page, /\/edit$/);
    await save(page);
    await expect(page.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    await page.getByRole("link", { name: "Charts" }).first().click();
    await expect(page).toHaveURL(charts);
    await expect(said(page)).toHaveText("Saving “Boat”…");
    const comes = await hold(page, new RegExp(`${tides}$`));
    await page.getByRole("link", { name: "Tides" }).first().click();
    saves();
    await expect(said(page)).toHaveText("“Boat” is saved.");
    await expect(page).toHaveURL(charts);
    comes();
    await expect(page).toHaveURL(tides);
    await expect(inside(page, "Tides").getByText("High at noon.")).toBeVisible();
    await expect(said(page)).toHaveText("“Boat” is saved.");
  });

  it("stays, and one can go on, when the save of whoever has gone elsewhere does not arrive", async () => {
    mayLog(/Failed to load resource|access control checks|network connection/i);
    const charts = await published("Charts", "The depths.\n", { project: "Harbor" });
    const boat = await published("Boat", BOAT, { project: "Harbor" });
    const page = await edit(boat);
    await writeBehind(page, "The boat is red.", " It floats.");
    let fail = () => {};
    await page.route(/\/edit$/, (route) => new Promise<void>((done) => (fail = done)).then(() => route.abort()));
    await save(page);
    await expect(page.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    await page.getByRole("link", { name: "Charts" }).first().click();
    await expect(page).toHaveURL(charts);
    await expect(said(page)).toHaveText("Saving “Boat”…");
    fail();
    await expect(said(page)).toContainText("“Boat” could not be saved. What you wrote is kept on this device.");
    await page.unroute(/\/edit$/);
    await said(page).getByRole("button", { name: "Go on writing" }).click();
    await expect(textOf(page)).toHaveText("The boat is red. It floats.");
    await expect(strip(page)).toContainText(/^Your changes from \d+:\d\d, not saved yet\./);
    expect(await stored(boat)).toBe(BOAT);
  });

  it("is nothing to go on with once the site has it, though the window was loaded anew before it could say so", async () => {
    mayLog(/Failed to load resource|access control checks|network connection|cancelled/i);
    const boat = await published("Boat", BOAT);
    const page = await edit(boat);
    await writeBehind(page, "The boat is red.", " It floats.");
    await isKept(page, "It floats.");
    // The site saves it, and its answer never arrives.
    const isSaved = new Promise<void>((done) =>
      page.route(/\/edit$/, (route) =>
        route.request().method() === "POST" ? route.fetch().then(() => done()) : route.continue(),
      ),
    );
    await save(page);
    await isSaved;
    await page.goto(`${boat}/edit`);
    await expect(textOf(page)).toHaveText("The boat is red. It floats.");
    await expect.poll(() => kept(page)).not.toContain("It floats.");
    await expect(strip(page)).toBeEmpty();
  });

  it("is saved later when the site cannot be reached, or when one is signed out", async () => {
    mayLog(/ERR_INTERNET_DISCONNECTED|Failed to load|access control checks|network connection|offline/i);
    const boat = await published("Boat", BOAT);
    const page = await edit(boat);
    await writeBehind(page, "The boat is red.", " It floats.");
    await page.context().setOffline(true);
    await save(page);
    await expect(strip(page)).toContainText("Not saved: the site could not be reached.");
    await expect(textOf(page)).toHaveText("The boat is red. It floats.");
    await page.context().setOffline(false);
    const cookies = await page.context().cookies();
    await page.context().clearCookies();
    await strip(page).getByRole("button", { name: "Try again" }).click();
    await expect(strip(page)).toContainText("Not saved: you are signed out.");
    await expect(strip(page).getByRole("button", { name: "Sign in" })).toBeVisible();
    await page.context().addCookies(cookies); // she has signed in, in another tab
    await save(page);
    await expect(inside(page, "Boat").getByText("The boat is red. It floats.")).toBeVisible();
  });
});

describe("a page that was just begun", () => {
  /** Begins it from the list of the project's pages, as far as its editor. */
  async function beginPage(called: string, withClock = false): Promise<Page> {
    await published("Guide", "Start here.\n", { project: "Harbor" });
    const page = await open(withClock ? "about:blank" : "/new?project=Harbor", mika);
    if (withClock) {
      await page.clock.install();
      await page.goto("/new?project=Harbor");
    }
    await page.getByLabel("Title").fill(called);
    await page.keyboard.press("Enter");
    await expect(textOf(page)).toBeVisible();
    await expect(page).toHaveURL(/\/edit$/);
    return page;
  }
  const list = (page: Page) => page.getByRole("main").locator("[data-block=all]");

  it("is taken away again by Cancel, which is said, and can be undone", async () => {
    const page = await beginPage("Nothing in it");
    const goOn = await hold(page, /\/trash$/);
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page.getByRole("link", { name: "Cancel" })).toHaveAttribute("aria-busy", "true");
    goOn();
    await expect(page).toHaveURL(/\/p\/Harbor\/pages$/);
    await expect(said(page)).toContainText("“Nothing in it” was never saved: it is in the trash.");
    await expect(list(page)).toContainText("Guide");
    await expect(list(page)).not.toContainText("Nothing in it");
    await said(page).getByRole("button", { name: "Undo" }).click();
    await expect(textOf(page)).toHaveText("Nothing in it");
    // What was written in it and given up goes with it, and comes back with it.
    await page.keyboard.type("Bread.");
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(list(page)).not.toContainText("Nothing in it");
    await said(page).getByRole("button", { name: "Undo" }).click();
    await expect(textOf(page)).toHaveText("Nothing in itBread.");
    // It is known as begun after the screen was loaded anew, too.
    await page.reload();
    await expect(textOf(page)).toHaveText("Nothing in itBread.");
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(said(page)).toContainText("“Nothing in it” was never saved: it is in the trash.");
  });

  it("says that it is in the trash to whoever goes forward to it again after Cancel, and comes back from there", async () => {
    await published("Guide", "Start here.\n", { project: "Harbor" });
    const page = await open("/p/Harbor/pages", mika);
    await page.getByRole("main").getByRole("link", { name: "New page" }).click();
    await page.getByLabel("Title").fill("Given up");
    await page.keyboard.press("Enter");
    await expect(textOf(page)).toBeVisible();
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page).toHaveURL(/\/p\/Harbor\/pages$/);
    await expect(said(page)).toContainText("“Given up” was never saved: it is in the trash.");
    mayLog(/Failed to load resource/); // the address of a page in the trash is that of nothing (404)
    for (let step = 0; step < 3 && !/\/a\/\w+/.test(page.url()); step++) await page.goForward();
    const centre = page.getByRole("main");
    await expect(centre.getByRole("heading", { name: "“Given up” is in the trash" })).toBeVisible();
    await centre.getByRole("button", { name: "Bring it back" }).click();
    await expect(inside(page, "Given up").getByRole("heading", { name: "Given up" })).toBeVisible();
    await expect(page).toHaveURL(/\/a\/\w+$/);
  });

  it("stays for whoever goes elsewhere without a word in it, which is said with the way to take it away", async () => {
    const page = await beginPage("Later");
    await page.getByRole("link", { name: "Pages" }).first().click();
    await expect(page).toHaveURL(/\/p\/Harbor\/pages$/);
    await expect(said(page)).toContainText("“Later” stays as it was begun.");
    await expect(list(page)).toContainText("Later");
    await said(page).getByRole("button", { name: "Move it to the trash" }).click();
    await expect(said(page)).toContainText("“Later” was never saved: it is in the trash.");
    await expect(list(page)).not.toContainText("Later");
  });

  /** Time passes, for the site, which runs in this process, and for the window. */
  async function later(page: Page, ms = 2 * 3_600_000): Promise<void> {
    mock.timers.enable({ apis: ["Date"], now: Date.now() + ms });
    await page.clock.fastForward(ms);
  }

  it("is a page like any other for whoever comes back to it hours later in the same window: Cancel leaves it", async () => {
    const page = await beginPage("Specs", true);
    const specs = new URL(page.url()).pathname.replace(/\/edit$/, "");
    await page.getByRole("link", { name: "Pages" }).first().click();
    await expect(said(page)).toContainText("“Specs” stays as it was begun.");
    await later(page);
    await list(page).getByRole("link", { name: "Specs" }).click();
    await page.getByRole("banner").getByRole("link", { name: "Edit" }).click();
    await expect(textOf(page)).toBeVisible();
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page).toHaveURL(specs);
    await expect(inside(page, "Specs").getByRole("heading", { name: "Specs" })).toBeVisible();
    await expect(page.getByText("was never saved: it is in the trash")).toHaveCount(0);
    await page.getByRole("link", { name: "Pages" }).first().click();
    await expect(list(page)).toContainText("Specs");
  });

  it("is one for whoever comes back hours later to what they wrote in it, too: Cancel drops only that", async () => {
    const page = await beginPage("Specs", true);
    const specs = new URL(page.url()).pathname.replace(/\/edit$/, "");
    await page.keyboard.type("Bread.");
    await page.getByRole("link", { name: "Pages" }).first().click();
    await expect(said(page)).toContainText("What you wrote in “Specs” is kept on this device.");
    await later(page);
    mayLog(/access control checks/); // WebKit's, of a list that was just being asked for anew when its screen went away
    await page.goto(`${specs}/edit`);
    await expect(textOf(page)).toHaveText("SpecsBread.");
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page).toHaveURL(specs);
    await expect(said(page)).toContainText("Dropped");
    await expect(page.getByText("was never saved: it is in the trash")).toHaveCount(0);
    await page.getByRole("link", { name: "Pages" }).first().click();
    await expect(list(page)).toContainText("Specs");
  });

  it("is still known as begun when its editor is loaded anew, however long one has been in it", async () => {
    const page = await beginPage("Nets");
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 300_000 }); // the site does not say so any more
    // What the window knows of it is from the minutes before, too. (Its clock would jump once more when it loads.)
    await page.evaluate(() => {
      for (const [name, value] of Object.entries(sessionStorage))
        if (name.startsWith("begun:")) sessionStorage.setItem(name, JSON.stringify({ ...JSON.parse(value), until: 1 }));
    });
    await page.reload();
    await expect(textOf(page)).toBeVisible();
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(said(page)).toContainText("“Nets” was never saved: it is in the trash.");
  });

  it("is said to stay to whoever goes back from it, with the way to take it away, after the list is drawn anew", async () => {
    await published("Guide", "Start here.\n", { project: "Harbor" });
    const page = await open("/p/Harbor/pages", mika);
    await page.getByRole("main").getByRole("link", { name: "New page" }).click();
    await page.getByLabel("Title").fill("Sooner");
    await page.keyboard.press("Enter");
    await expect(textOf(page)).toBeVisible();
    await backAndDrawnAnew(page);
    await expect(page).toHaveURL(/\/p\/Harbor\/pages$/);
    await expect(said(page)).toContainText("“Sooner” stays as it was begun.");
    await expect(list(page)).toContainText("Sooner");
    await said(page).getByRole("button", { name: "Move it to the trash" }).click();
    await expect(said(page)).toContainText("“Sooner” was never saved: it is in the trash.");
    await expect(list(page)).not.toContainText("Sooner");
  });

  it("is a page like any other once it is saved", async () => {
    const page = await beginPage("Knots");
    await page.keyboard.type("The bowline.");
    await save(page);
    await expect(inside(page, "Knots").getByText("The bowline.")).toBeVisible();
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(textOf(page)).toBeVisible();
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(inside(page, "Knots").getByText("The bowline.")).toBeVisible();
    await expect(said(page)).toBeHidden();
  });
});

describe("writing together with others", () => {
  it("tells who else is there, and puts the changes of both together", async () => {
    const plan = await published("Plan", "Take bread.\n\nWatch the wind.\n\nSail on Monday.\n");
    const his = await open("about:blank", noa);
    await his.clock.install(); // the page asks for news every 20 seconds
    await his.goto(plan);
    const hers = await edit(plan);
    await comeBack(his);
    await expect(his.getByText("Mika editing")).toBeVisible();
    await his.getByRole("link", { name: "Edit" }).click();
    await expect(strip(his)).toHaveText("Mika is editing too");
    await writeBehind(hers, "Take bread.", " And salt.");
    await save(hers);
    await expect(inside(hers, "Plan").getByText("Take bread. And salt.")).toBeVisible();
    await his.clock.fastForward("01:00");
    await expect(strip(his)).toHaveText("Version 2 was saved meanwhile. Your changes are put into it when you save.");
    await writeBehind(his, "Sail on Monday.", " Early.");
    await his.clock.runFor(1000);
    await save(his);
    await expect(inside(his, "Plan").getByText("Take bread. And salt.")).toBeVisible();
    await expect(inside(his, "Plan").getByText("Sail on Monday. Early.")).toBeVisible();
    await expect(said(his)).toHaveText("Saved, together with what others have changed");
  });

  it("shows both sides where two have changed the same, and goes on with what one chooses", async () => {
    mayLog(/409/);
    const plan = await published("Plan", "Sail on Monday.\n\n- bread\n");
    const [hers, his] = [await edit(plan), await edit(plan, noa)];
    await writeBehind(hers, "Sail on Monday.", " At noon.");
    await writeBehind(hers, "bread", " and salt");
    await save(hers);
    await expect(hers).toHaveURL(plan);
    await writeBehind(his, "Sail on Monday.", " At night.");
    await writeBehind(his, "bread", " and fish");
    await save(his);
    const sides = his.locator(".sides");
    await expect(sides.getByText("Mika changed the same 2 places in version 2. Choose what stays.")).toBeVisible();
    await expect(sides.getByText("Sail on Monday. At noon.")).toBeVisible();
    await expect(sides.getByText("Sail on Monday. At night.")).toBeVisible();
    await sides.getByRole("button", { name: "Mika" }).first().click();
    await sides.getByRole("button", { name: "Go on with this" }).click();
    await expect(textOf(his)).toHaveText("Sail on Monday. At noon.bread and fishbread and salt");
    await expect(strip(his)).toHaveText("Look at it once more, and save.");
    await his.keyboard.press("ControlOrMeta+z"); // one can go back to what one had
    await expect(textOf(his)).toHaveText("Sail on Monday. At night.bread and fish");
    await his.keyboard.press("ControlOrMeta+Shift+z");
    await save(his);
    await expect(inside(his, "Plan").getByText("Sail on Monday. At noon.")).toBeVisible();
    expect(await stored(plan)).toBe("Sail on Monday. At noon.\n\n- bread and fish\n- bread and salt\n");
  });
});

describe("the same person in two tabs, or on two devices,", () => {
  it("is told of their own save as soon as they look at the other one again, and is not set against their own name", async () => {
    mayLog(/409/);
    const plan = await published("Plan", "Sail on Monday.\n");
    const [here, there] = [await edit(plan), await edit(plan, await elsewhere(mika))];
    await writeBehind(there, "Sail on Monday.", " At noon.");
    await save(there);
    await expect(there).toHaveURL(plan);
    await comeBack(here);
    // At once, and not with the next time that the editor asks by itself.
    const newer = "Version 2 was saved meanwhile. Your changes are put into it when you save.";
    await expect(strip(here)).toHaveText(newer, { timeout: 3000 });
    await writeBehind(here, "Sail on Monday.", " At night.");
    await save(here);
    const sides = here.locator(".sides");
    await expect(sides.locator("p").first()).toHaveText(
      "You changed the same place in version 2, in another tab or on another device. Choose what stays.",
    );
    await expect(sides.getByRole("button")).toHaveText(["This tab", "Version 2", "Both", "Go on with this"]);
    await expect(sides.locator(".side small")).toHaveText(["This tab", "Version 2"]);
    await expect(sides).not.toContainText("Mika");
    await sides.getByRole("button", { name: "This tab" }).click();
    await sides.getByRole("button", { name: "Go on with this" }).click();
    await expect(textOf(here)).toHaveText("Sail on Monday. At night.");
  });
});

describe("what is written after the press, when others have changed the same", () => {
  /** She saves with the keys on a slow line, and writes on. Somebody else has changed the same line meanwhile. */
  async function writeOn(markdown: boolean): Promise<{ page: Page; plan: string }> {
    mayLog(/409/);
    const plan = await published("Plan", "Sail on Monday.\n\n- bread\n");
    const page = await edit(plan);
    await published("Plan", "Sail on Monday. At noon.\n\n- bread\n", { over: plan, base_version: 1 });
    if (markdown) {
      await toggle(page).click();
      await field(page).evaluate((one: HTMLTextAreaElement) => one.setSelectionRange(15, 15));
      await page.keyboard.type(" At night.");
    } else await writeBehind(page, "Sail on Monday.", " At night.");
    const goOn = await hold(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    await page.keyboard.type(" By the moon.");
    goOn();
    return { page, plan };
  }

  for (const [where, markdown] of [
    ["the text", false],
    ["its Markdown", true],
  ] as const)
    it(`is in the sides to choose from, and in what one goes on with, in ${where}`, async () => {
      const { page, plan } = await writeOn(markdown);
      const sides = page.locator(".sides");
      await expect(sides.getByText("Sail on Monday. At night. By the moon.")).toBeVisible();
      await expect(sides.getByText("Sail on Monday. At noon.")).toBeVisible();
      await sides.getByRole("button", { name: "Yours" }).click();
      await sides.getByRole("button", { name: "Go on with this" }).click();
      if (markdown) await expect(field(page)).toHaveValue("Sail on Monday. At night. By the moon.\n\n- bread\n");
      else await expect(textOf(page)).toHaveText("Sail on Monday. At night. By the moon.bread");
      await expect.poll(() => kept(page)).toContain("By the moon.");
      await save(page);
      await expect(page).toHaveURL(plan);
      expect(await stored(plan)).toBe("Sail on Monday. At night. By the moon.\n\n- bread\n");
    });
});

describe("writing by finger", () => {
  for (const [size, screen] of Object.entries({ "a phone": PHONE, "a tablet": TABLET }))
    it(`works on ${size}, where every tool and card can be hit and read`, async () => {
      const words = "# Boat\n\nThe boat is red. {{field}}\n\n- [ ] sail\n\n| Boat | Colour |\n|--|--|\n| Ida | red |\n";
      const page = await edit(await published("Boat", words, { project: "Harbor" }), mika, screen);
      const fine = async () => expect(await problems(page, { byFinger: true })).toEqual([]);
      await expect(textOf(page)).not.toBeFocused(); // that would bring up the keyboard
      await fine();
      await textOf(page).getByText("Ida").tap();
      await kind(page).tap();
      await expect(inCard(page, "Row below")).toBeVisible();
      await fine();
      await kind(page).tap();
      await tool(page, "Put in").scrollIntoViewIfNeeded();
      await tool(page, "Put in").tap();
      await fine();
      await inCard(page, "Text of another page…").tap();
      await expect(page.getByRole("combobox", { name: "Name of the page" })).toBeFocused();
      await fine();
      await page.keyboard.press("Escape");
      await tool(page, "Link").tap();
      await page.keyboard.type("no such page");
      await expect(tools(page).getByText("No page has this name")).toBeVisible();
      await fine();
      await page.keyboard.press("Escape");
      await textOf(page).getByRole("checkbox").tap();
      await expect(textOf(page).getByRole("checkbox")).toBeChecked();
      await textOf(page).locator("[data-field]").tap();
      await page.keyboard.type("Ida");
      await page.keyboard.press("Enter");
      await toggle(page).tap();
      await expect(field(page)).toHaveValue(/red\. \{\{field: Ida\}\}\n\n- \[x\] sail/);
      await fine();
      await save(page);
      await expect(inside(page, "Boat").getByRole("textbox")).toHaveValue("Ida");
    });
});
