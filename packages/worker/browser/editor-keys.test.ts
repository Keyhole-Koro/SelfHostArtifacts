/** The keys in the text of a page while one writes: where they lead, what they leave alone, and where the caret is. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { DESK, expect, open } from "./browser.ts";
import { textOf } from "./page.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const tool = (page: Page, name: string) =>
  page.getByRole("toolbar", { name: "Tools" }).getByLabel(name, { exact: true });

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
});
