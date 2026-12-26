/** The keys in the text of a page while one writes: where they lead, what they leave alone, and where the caret is. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { DESK, expect, open } from "./browser.ts";
import { strip, textOf } from "./page.ts";
import { type Person, person, published } from "./seed.ts";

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
