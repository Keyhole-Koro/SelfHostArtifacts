/** The keys in the text of a page while one writes: where they lead, what they leave alone, and where the caret is. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { answered, BROWSER, DESK, expect, hold, inside, kept, mayLog, open } from "./browser.ts";
import { strip, textOf } from "./page.ts";
import { type Person, person, published, stored } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const tools = (page: Page) => page.getByRole("toolbar", { name: "Tools" });
const tool = (page: Page, name: string) => tools(page).getByLabel(name, { exact: true });

/** Opens the editor, and waits until one can write there. */
async function edit(address: string, who = mika, screen: object = DESK): Promise<Page> {
  const page = await open(`${address}/edit`, who, screen);
  await expect(textOf(page)).toBeVisible();
  return page;
}

/** Puts the caret behind the words with which a line ends. */
async function goBehind(page: Page, words: string): Promise<void> {
  await textOf(page).getByText(words, { exact: true }).first().click();
  await page.keyboard.press("End");
}

/** The blocks of the text, each with what it is. */
const blocks = (page: Page): Promise<string[]> =>
  textOf(page).evaluate((text) => [...text.children].map((one) => `${one.localName}:${one.textContent}`));

/** The rows of the first table, cell by cell. */
const rows = (page: Page): Promise<string[]> =>
  textOf(page)
    .locator("tr")
    .evaluateAll((all) => all.map((row) => [...row.children].map((cell) => cell.textContent).join(" | ")));

/**
 * Confirms a conversion with Enter, as Safari tells it: the composition is over first, and then comes the key, which
 * says by its number alone (229) what it was for. No test reaches the input method of a Mac, so the field is told the
 * same in the same order.
 */
const confirm = (field: Locator, words: string): Promise<void> =>
  field.evaluate((field: HTMLInputElement | HTMLTextAreaElement, words) => {
    const tell = (event: Event) => field.dispatchEvent(event);
    tell(new CompositionEvent("compositionstart", { bubbles: true }));
    field.setRangeText(words, field.selectionStart!, field.selectionEnd!, "end");
    tell(
      new InputEvent("input", { bubbles: true, isComposing: true, data: words, inputType: "insertCompositionText" }),
    );
    tell(new CompositionEvent("compositionend", { bubbles: true, data: words }));
    tell(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true }));
  }, words);

describe("the Enter that ends a conversion, as in Japanese", () => {
  it("only ends it, in the title and where one looks for a page to link to", async () => {
    const more = { project: "Harbor" };
    await published("庭の計画", "豆。\n", more);
    const page = await edit(await published("Boat", "The ropes are new.\n", more));
    const title = page.getByRole("textbox", { name: "Title" });
    await title.focus();
    await page.keyboard.press("End");
    await confirm(title, "の船");
    await expect(title).toBeFocused();
    await expect(title).toHaveValue("Boatの船");
    if (BROWSER === "chromium") {
      // Chromium has an input method for tests. There the key comes while the words are still composed.
      const method = await page.context().newCDPSession(page);
      await method.send("Input.imeSetComposition", { text: "にっし", selectionStart: 3, selectionEnd: 3 });
      const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 };
      await method.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
      await method.send("Input.insertText", { text: "日誌" });
      await expect(title).toBeFocused();
      await expect(title).toHaveValue("Boatの船日誌");
    }
    await page.keyboard.press("Enter"); // The next one is meant.
    await expect(textOf(page)).toBeFocused();

    await goBehind(page, "The ropes are new.");
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("ControlOrMeta+k");
    const link = page.getByRole("combobox", { name: "Name of a page, or an address" });
    await expect(tools(page).getByRole("option", { name: "庭の計画" })).toBeVisible();
    await confirm(link, "庭");
    await expect(link).toBeFocused();
    await expect(link).toHaveValue("庭");
    await expect(textOf(page).getByRole("link")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(textOf(page).getByRole("link", { name: "The ropes are new." })).toBeVisible();
  });

  it("only ends it where a comment offers names", async () => {
    await person("のあ");
    const page = await open(`${await published("Menu", "Soup.\n")}?comments=1`, mika);
    const field = page.getByRole("textbox", { name: "Comment on this page" });
    await field.pressSequentially("@");
    await expect(page.getByRole("option", { name: "のあ" })).toBeVisible();
    await confirm(field, "の");
    await expect(field).toHaveValue("@の");
    await expect(page.getByRole("option", { name: "のあ" })).toBeVisible();
    await field.press("Enter");
    await expect(field).toHaveValue("@のあ ");
  });
});

describe("the signs of Markdown as a Japanese keyboard writes them", () => {
  /**
   * Writes with the input method on: words are composed letter by letter and then confirmed, a space comes as it is.
   * Chromium has an input method for tests. WebKit is told what was confirmed. Nothing is made of a sign
   * while it may still become something else.
   */
  async function write(page: Page, words: string, how: "sign" | "words" | "space"): Promise<void> {
    if (BROWSER !== "chromium") return page.keyboard.insertText(words);
    const method = await page.context().newCDPSession(page);
    for (let i = 1; how !== "space" && i <= words.length; i++) {
      await method.send("Input.imeSetComposition", { text: words.slice(0, i), selectionStart: i, selectionEnd: i });
      if (how === "sign") expect(await blocks(page)).toEqual([`p:${words.slice(0, i)}`]);
    }
    await method.send("Input.insertText", { text: words });
    await method.detach();
  }
  /** What the text is made of: each block, with the number or the box that it begins with. */
  const made = (page: Page): Promise<string[]> =>
    textOf(page).evaluate((text) =>
      [...text.children].map((block) => {
        const box = block.querySelector<HTMLInputElement>("input[type=checkbox]");
        const sign = box ? (box.checked ? "[x] " : "[ ] ") : (block.getAttribute("start") ?? "");
        return `${block.localName}:${sign}${block.textContent}`;
      }),
    );

  it("begin what the narrow ones begin, once they are confirmed", async () => {
    const page = await edit(await published("Plan", "Start.\n"));
    const field = page.getByRole("textbox", { name: "Text of the page, in Markdown" });
    const cases = [
      ["＃", "　", "h1:あ", "# あ"],
      ["＃＃", " ", "h2:あ", "## あ"],
      ["＞", "　", "blockquote:あ", "> あ"],
      ["ー", "　", "ul:あ", "- あ"],
      ["－", " ", "ul:あ", "- あ"],
      ["＊", "　", "ul:あ", "- あ"],
      ["・", "", "ul:あ", "- あ"],
      ["１．", "　", "ol:あ", "1. あ"],
      ["２。", " ", "ol:2あ", "2. あ"],
      ["３）", "　", "ol:3あ", "3. あ"],
      ["［　］", "　", "ul:[ ] あ", "- [ ] あ"],
      ["「　」", " ", "ul:[ ] あ", "- [ ] あ"],
      ["［ｘ］", "　", "ul:[x] あ", "- [x] あ"],
    ] as const;
    for (const [sign, space, block, markdown] of cases) {
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.press("Backspace");
      await write(page, sign, "sign");
      if (space) await write(page, space, "space");
      await write(page, "あ", "words");
      expect(await made(page), `${sign} and ${space === " " ? "a space" : "a wide space"}`).toEqual([block]);
      await tools(page).getByRole("button", { name: "Markdown", exact: true }).click();
      await expect(field).toHaveValue(`${markdown}\n`);
      await tools(page).getByRole("button", { name: "Markdown", exact: true }).click();
    }
    // Backspace gives the sign back as it was written.
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await write(page, "ー", "sign");
    await write(page, "　", "space");
    await page.keyboard.press("Backspace");
    expect(await made(page)).toEqual(["p:ー　"]);
  });
});

describe("the card that finds a page to link to", () => {
  const link = (page: Page) => page.getByRole("combobox", { name: "Name of a page, or an address" });
  const offered = (page: Page) => tools(page).getByRole("option");
  /** Selects the words of a line, and opens the card for them. */
  async function linkFrom(page: Page, words: string): Promise<void> {
    await goBehind(page, words);
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(link(page)).toBeFocused();
  }

  it("links to nothing that nobody has chosen", async () => {
    const more = { project: "Harbor" };
    await published("Garden", "Beans.\n", more);
    const page = await edit(await published("Boat", "The ropes are new.\n", more));
    await linkFrom(page, "The ropes are new.");
    await expect(offered(page).first()).toHaveText("Garden");
    await expect(tools(page).getByRole("option", { selected: true })).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(link(page)).toBeFocused();
    await expect(textOf(page).getByRole("link")).toHaveCount(0);
    await page.keyboard.press("ArrowUp"); // the last of them
    await page.keyboard.press("ArrowDown");
    await expect(tools(page).getByRole("option", { selected: true })).toHaveText("Garden");
    await page.keyboard.press("Enter");
    await expect(textOf(page).getByRole("link", { name: "The ropes are new." })).toBeVisible();
    await expect(textOf(page)).toBeFocused();
  });

  it("says that it is looking while the site takes its time, and that the site cannot be reached", async () => {
    mayLog(/ERR_INTERNET_DISCONNECTED|Failed to load|access control checks|network connection|offline/i);
    const more = { project: "Harbor" };
    await published("Orchard", "Pears.\n", more);
    const page = await edit(await published("Boat", "The ropes are new.\n", more));
    const goOn = await hold(page, /\/links\?/);
    await linkFrom(page, "The ropes are new.");
    await expect(offered(page)).toHaveText(["Looking…"]);
    await page.keyboard.type("orch");
    await page.keyboard.press("Enter"); // before the site has answered
    await expect(offered(page)).toHaveText(["Looking…"]);
    await expect(textOf(page).getByRole("link")).toHaveCount(0);
    goOn();
    await expect(textOf(page).getByRole("link", { name: "The ropes are new." })).toHaveAttribute("href", /^\/a\//);

    await page.unroute(/\/links\?/);
    await page.keyboard.press("Home");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(offered(page).first()).toHaveText("Orchard");
    await page.context().setOffline(true);
    await page.keyboard.type("orch");
    await expect(offered(page).last()).toHaveText("The site cannot be reached. Check your connection.");
    await page.keyboard.press("Enter");
    await expect(link(page)).toBeFocused();
    await page.context().setOffline(false);
    await page.keyboard.type("a");
    await expect(offered(page)).toHaveText(["Orchard"]);
  });
});

describe("a button of the line under a text or a page", () => {
  it("gives the keys back to the text when it has dropped what was written, by a press or by a key", async () => {
    const boat = await published("Boat", "The boat is red.\n", { project: "Harbor" });
    const page = await edit(boat);
    await goBehind(page, "The boat is red.");
    await page.keyboard.type(" It floats.");
    await expect.poll(() => kept(page)).toContain("It floats.");
    await page.reload();
    await strip(page).getByRole("button", { name: "Drop it" }).click();
    await expect(strip(page)).toHaveText("DroppedUndo");
    await expect(textOf(page)).toBeFocused();
    await page.keyboard.type("/");
    await expect(page).toHaveURL(`${boat}/edit`);
    await strip(page).getByRole("button", { name: "Undo" }).focus();
    await page.keyboard.press("Enter");
    await expect(textOf(page)).toBeFocused();
    await expect(textOf(page)).toContainText("It floats.");
  });

  it("gives them back to the field that was being filled in when it has saved that", async () => {
    mayLog(/Failed to load resource|access control checks|ERR_FAILED/);
    const trip = await published("Trip", "| What | Who |\n|---|---|\n| Bread | {{field}} |\n");
    const page = await open(trip, mika);
    const bread = inside(page, "Trip").getByRole("textbox", { name: "Bread" });
    await page.route(/\/edit$/, (route) => route.abort());
    await bread.click();
    await page.keyboard.type("Mika");
    const again = page.getByRole("button", { name: "Try again" });
    await expect(again).toBeVisible();
    await page.unroute(/\/edit$/);
    await again.click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.keyboard.type(" and Rin");
    await expect(bread).toHaveValue("Mika and Rin");
    await expect(page).toHaveURL(trip);
  });
});

describe("the caret of somebody who writes on a tablet", () => {
  it("is in sight again when the tablet is turned", async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} about the tide and the harbour.`).join("\n\n");
    const upright = { viewport: { width: 834, height: 1194 }, hasTouch: true, isMobile: true };
    const page = await edit(await published("Boat", `# Boat\n\n${lines}\n`, { project: "Harbor" }), mika, upright);
    /** How far the caret is from the lower edge of what one sees. Less than nothing: below it. */
    const room = () => page.evaluate(() => innerHeight - getSelection()!.getRangeAt(0).getBoundingClientRect().bottom);
    await textOf(page).getByText("Line 22 about").tap();
    await page.keyboard.type("X");
    expect(await room()).toBeGreaterThan(0);
    expect(await room()).toBeLessThan(1194 - 834); // so it is below the edge once the window is lower
    await page.setViewportSize({ width: 1194, height: 834 });
    await expect.poll(room).toBeGreaterThan(0);
    await expect(textOf(page)).toBeFocused();
    await page.keyboard.type("Y");
    await expect(textOf(page).getByText("XY")).toBeInViewport();
    // In the field that has the text as Markdown, too.
    await tools(page).getByRole("button", { name: "Markdown", exact: true }).tap();
    const field = page.getByRole("textbox", { name: "Text of the page, in Markdown" });
    await expect(field).toBeFocused();
    /** How far down in what is seen of the field its caret is: between 0 and 1 while it is in sight. No line is broken. */
    const down = () =>
      field.evaluate((field: HTMLTextAreaElement) => {
        const { lineHeight, paddingTop } = getComputedStyle(field);
        const lines = field.value.slice(0, field.selectionStart).split("\n").length;
        const bottom = parseFloat(paddingTop) + lines * parseFloat(lineHeight);
        return (bottom - field.scrollTop) / field.clientHeight;
      });
    await page.setViewportSize({ width: 834, height: 1194 });
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    expect(await down()).toBeLessThan(1);
    await page.setViewportSize({ width: 1194, height: 600 });
    await expect.poll(down).toBeLessThan(1);
    await expect.poll(down).toBeGreaterThan(0);
  });
});

describe("saving with the keys", () => {
  const saves = (page: Page) => page.getByRole("button", { name: "Save" });
  /** Where the caret is, from the upper edge of the window. */
  const caretAt = (page: Page): Promise<number> =>
    page.evaluate(() => Math.round(getSelection()!.getRangeAt(0).getBoundingClientRect().top));

  /** Resolves when the site has answered, and the editor has done with that what it does. */
  async function saveWithKeys(page: Page): Promise<void> {
    const landed = answered(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await landed;
  }

  it("stays where one writes, with the caret where it was, and loses no key that is pressed meanwhile", async () => {
    const lines = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of the log.`).join("\n\n");
    const log = await published("Log", lines);
    const page = await edit(log);
    await goBehind(page, "Line 40 of the log.");
    await page.keyboard.type(" Calm sea.");
    const goOn = await hold(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    // The press is answered at once, long before the site is.
    await expect(saves(page)).toHaveAttribute("aria-busy", "true");
    await page.keyboard.type(" No wind.");
    await page.getByLabel("Title").press("End");
    await page.keyboard.type("book");
    await textOf(page).focus();
    await expect(strip(page)).toHaveText("Saving…");
    const at = await caretAt(page);
    goOn();
    await expect(strip(page)).toHaveText(/^Saved at \d\d?:\d\d\. What you wrote since is not saved yet\.$/);
    await expect(saves(page)).not.toHaveAttribute("aria-busy");
    await expect(page).toHaveURL(`${log}/edit`);
    await expect(textOf(page)).toBeFocused();
    expect(await caretAt(page)).toBe(at);
    // The site has what there was when the keys were pressed, and what came later waits here for the next time.
    expect(await stored(log)).toContain("Line 40 of the log. Calm sea.\n");
    await expect(textOf(page).getByText("Line 40 of the log. Calm sea. No wind.")).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue("Logbook");
    await expect.poll(() => kept(page)).toContain("Calm sea. No wind.");
    await page.keyboard.type(" Rain.");
    await saveWithKeys(page);
    expect(await stored(log)).toContain("Line 40 of the log. Calm sea. No wind. Rain.\n");
    expect(await kept(page)).toBe("");
    await expect(page).toHaveURL(`${log}/edit`);
    // Taking back goes on behind it, and the next save has what stands there then.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(textOf(page).getByText("Line 40 of the log. Calm sea. No wind.", { exact: true })).toBeVisible();
    await saveWithKeys(page);
    expect(await stored(log)).toContain("Line 40 of the log. Calm sea. No wind.\n");
    // With nothing new, nothing is sent, and that is said.
    await page.keyboard.press("ControlOrMeta+s");
    await expect(strip(page)).toHaveText("Nothing new to save.");
    // The button is for whoever is done: it saves and leads back to the page.
    await page.keyboard.type(" Fog.");
    await saves(page).click();
    await expect(page).toHaveURL(log);
    await expect(inside(page, "Logbook").getByText("Calm sea. No wind. Fog.")).toBeVisible();
  });

  it("does a press that comes while a save is on its way after it, and never says “Saved” of what is not", async () => {
    const boat = await published("Boat", "The boat is red.\n");
    const page = await edit(boat);
    await goBehind(page, "The boat is red.");
    // The reflex: the keys once more, after a few more words.
    await page.keyboard.type(" It floats.");
    let goOn = await hold(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(saves(page)).toHaveAttribute("aria-busy", "true");
    await page.keyboard.type(" It is fast.");
    await page.keyboard.press("ControlOrMeta+s");
    goOn();
    await expect.poll(() => stored(boat)).toBe("The boat is red. It floats. It is fast.\n");
    await expect(strip(page)).toHaveText(/^Saved at \d\d?:\d\d\.$/);
    await expect(saves(page)).not.toHaveAttribute("aria-busy");
    await expect(page).toHaveURL(`${boat}/edit`);
    await expect(textOf(page)).toBeFocused();
    expect(await kept(page)).toBe("");
    // Without a second press, what came after the first one waits, and the line says so.
    await page.keyboard.type(" Calm.");
    goOn = await hold(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(saves(page)).toHaveAttribute("aria-busy", "true");
    await page.keyboard.type(" Rain.");
    goOn();
    await expect(strip(page)).toHaveText(/^Saved at \d\d?:\d\d\. What you wrote since is not saved yet\.$/);
    expect(await stored(boat)).toBe("The boat is red. It floats. It is fast. Calm.\n");
    // The keys, and then the button of whoever is done: the rest is saved too, and it leads back to the page.
    await page.keyboard.type(" Fog.");
    goOn = await hold(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(saves(page)).toHaveAttribute("aria-busy", "true");
    await page.keyboard.type(" Wind.");
    await saves(page).click();
    goOn();
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Boat").getByText("Calm. Rain. Fog. Wind.")).toBeVisible();
    expect(await stored(boat)).toBe("The boat is red. It floats. It is fast. Calm. Rain. Fog. Wind.\n");
    expect(await kept(page)).not.toContain("Wind.");
  });

  it("leads back to the page when the button is pressed while a save with the keys is on its way", async () => {
    const boat = await published("Boat", "The boat is red.\n");
    const page = await edit(boat);
    await goBehind(page, "The boat is red.");
    await page.keyboard.type(" It floats.");
    const goOn = await hold(page, /\/edit$/);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(saves(page)).toHaveAttribute("aria-busy", "true");
    await saves(page).click();
    goOn();
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Boat").getByText("The boat is red. It floats.")).toBeVisible();
  });

  it("stays in the Markdown of a text as well, and says what the site says when it cannot save", async () => {
    mayLog(/Failed to load resource|503/);
    const boat = await published("Boat", "The boat is red.\n\nIt has a sail.\n");
    const page = await edit(boat);
    await tools(page).getByRole("button", { name: "Markdown", exact: true }).click();
    const field = page.getByLabel("Text of the page, in Markdown");
    await field.evaluate((one: HTMLTextAreaElement) => one.setSelectionRange(16, 16));
    await page.keyboard.type(" It floats.");
    await page.route(/\/edit$/, (route) => route.abort());
    await page.keyboard.press("ControlOrMeta+s");
    await expect(strip(page)).toContainText("Not saved: the site could not be reached.");
    await page.unroute(/\/edit$/);
    await strip(page).getByRole("button", { name: "Try again" }).click();
    await expect(strip(page)).toHaveText(/^Saved at /);
    await expect(page).toHaveURL(`${boat}/edit`);
    await expect(field).toBeFocused();
    expect(await field.evaluate((one: HTMLTextAreaElement) => one.selectionStart)).toBe(27);
    expect(await stored(boat)).toBe("The boat is red. It floats.\n\nIt has a sail.\n");
  });
});

describe("a page that begins from a template", () => {
  it("has the caret where its first words go, and a box to write behind where a task has no words yet", async () => {
    await published("Harbor guide", "# Harbor guide\n", { project: "Harbor" });
    const page = await open("/new?project=Harbor", mika);
    await page.getByLabel("Start from").selectOption({ label: "Meeting notes" });
    await page.getByLabel("Title").fill("Monday meeting");
    await page.getByLabel("Title").press("Enter");
    await expect(textOf(page)).toBeFocused();
    await page.keyboard.type(" Sam, Robin");
    await expect(textOf(page).getByText("Attendees: Sam, Robin")).toBeVisible();
    await expect(textOf(page).getByRole("heading", { level: 1 })).toHaveText("Monday meeting");
    await expect(textOf(page).locator("strong").nth(1)).toHaveText("Attendees:");
    const task = textOf(page).getByRole("checkbox");
    await expect(task).not.toBeChecked();
    await expect(textOf(page).getByRole("listitem").last()).toHaveText("");
    await textOf(page).getByRole("listitem").last().click();
    await page.keyboard.type("call the harbour master");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(
      inside(page, "Monday meeting").getByRole("checkbox", { name: "call the harbour master" }),
    ).toBeVisible();
    const text = await stored(new URL(page.url()).pathname);
    expect(text).toContain("**Attendees:** Sam, Robin\n");
    expect(text).toContain("## Agenda\n\n- \n\n## Notes");
    expect(text).toContain("- [ ] call the harbour master\n");
  });

  it("has the caret below its title where nothing waits for words", async () => {
    const page = await open("/new?project=Harbor", mika);
    await page.getByLabel("Start from").selectOption({ label: "Decision record" });
    await page.getByLabel("Title").fill("Which paint");
    await page.getByLabel("Title").press("Enter");
    await expect(textOf(page)).toBeFocused();
    await page.keyboard.type("!");
    await expect(textOf(page).getByRole("heading", { level: 1 })).toHaveText("Which paint");
    await expect(textOf(page).getByText("Status: Proposed!")).toBeVisible();
  });
});

describe("the keys of somebody who writes", () => {
  it("take nothing back when there is nothing to do again, in whatever case the letter comes", async () => {
    const page = await edit(await published("Plan", "Start.\n"));
    await goBehind(page, "Start.");
    await page.keyboard.type(" One.");
    // Playwright sends "z" with Shift held, as a keyboard does with Caps Lock on.
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(textOf(page)).toHaveText("Start. One.");
    await page.keyboard.press("ControlOrMeta+y");
    await expect(textOf(page)).toHaveText("Start. One.");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(textOf(page)).toHaveText("Start.");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(textOf(page)).toHaveText("Start. One.");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(textOf(page)).toHaveText("Start. One.");
    await expect(tool(page, "Redo")).toHaveAttribute("aria-disabled", "true");
  });

  it("stay in the text with Tab, which leads out of it only after Escape", async () => {
    const boat = await published("Plan", "Start.\n\n- [ ] bread\n- [ ] salt\n\n# Later\n", { project: "Harbor" });
    const page = await edit(boat);
    await goBehind(page, "Start.");
    await page.keyboard.press("Tab");
    await expect(textOf(page)).toBeFocused();
    await expect(strip(page)).toHaveText("Tab stays in the text. Escape, then Tab, leads out of it.");
    await page.keyboard.type(" so /c x ");
    await expect(textOf(page).getByText("Start. so /c x")).toBeVisible();
    await expect(strip(page)).toBeEmpty();
    await expect(page).toHaveURL(`${boat}/edit`);
    await expect(textOf(page).getByRole("checkbox", { name: "bread" })).not.toBeChecked();
    await goBehind(page, "Later");
    await page.keyboard.press("Shift+Tab");
    await expect(textOf(page)).toBeFocused();
    // The way out, forwards and backwards. No box of a task is on it: those are ticked with a press or Ctrl+Enter.
    await goBehind(page, "Start. so /c x");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    await expect(textOf(page)).not.toBeFocused();
    await expect(textOf(page).getByRole("checkbox", { name: "bread" })).not.toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(textOf(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Shift+Tab");
    await expect(tools(page).locator(":focus")).toBeVisible();
  });

  it("go up and down the rows of a table, and never between two cells", async () => {
    const table = "| Boat | Colour | Port |\n| --- | --- | --- |\n| Ida | red | north |\n| Tern | blue | south |\n";
    const page = await edit(await published("Boats", `Start.\n\n${table}\nEnd.\n`));
    /** The cell or the paragraph in which the caret is. */
    const at = () =>
      page.evaluate(() => {
        const { anchorNode } = getSelection()!;
        const element = anchorNode instanceof Element ? anchorNode : anchorNode?.parentElement;
        return element?.closest("td, th, p")?.textContent ?? element?.localName;
      });
    const press = async (key: string, to: string) => {
      await page.keyboard.press(key);
      expect(await at(), `after ${key}`).toBe(to);
    };
    await textOf(page).getByText("Ida", { exact: true }).click();
    await press("ArrowDown", "Tern");
    await press("ArrowDown", "End.");
    await press("ArrowUp", "Tern");
    await press("ArrowUp", "Ida");
    await press("ArrowUp", "Boat");
    await press("ArrowUp", "Start.");
    // Sideways, one press leads from the end of a cell into the next one, and back.
    await textOf(page).getByText("blue", { exact: true }).click();
    await page.keyboard.press("End");
    await press("ArrowRight", "south");
    await page.keyboard.type("far ");
    await press("ArrowLeft", "far south");
    await page.keyboard.press("Home");
    await press("ArrowLeft", "blue");
    await page.keyboard.type("r");
    expect(await rows(page)).toEqual(["Boat | Colour | Port", "Ida | red | north", "Tern | bluer | far south"]);
    expect(await blocks(page)).toHaveLength(3);
  });
});
