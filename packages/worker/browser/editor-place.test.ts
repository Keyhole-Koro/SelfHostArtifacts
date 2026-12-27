/** The place in a page and in its editor: each opens where one was on the other, for they show the same words. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { signedJson } from "../test/support/helpers.ts";
import { expect, inside, open, TABLET } from "./browser.ts";
import { textOf } from "./page.ts";
import { agent, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const LOG = Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of the log of the harbour.`).join("\n\n");
const WAVES = `<h1>Waves</h1>\n${Array.from({ length: 80 }, (_, i) => `<p>Wave ${i + 1} at the pier</p>`).join("\n")}\n`;

/** How far below the upper edge of the window something is. */
const topOf = async (words: Locator): Promise<number> => Math.round((await words.boundingBox())!.y);
/** Where the caret is: the words of the line that it is in. */
const caretIn = (page: Page): Promise<string | null | undefined> =>
  page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest("p, h1, li, .cm-line")?.textContent);
const code = (page: Page) => page.locator(".source").getByRole("textbox", { name: "Text of index.html", exact: true });

describe("the place in a page and in its editor", () => {
  it("is where one was reading when the editor opens, and where one was writing when the page comes back", async () => {
    const log = await published("Log", LOG);
    const page = await open(log, mika);
    const read = inside(page, "Log").getByText("Line 60 of the log of the harbour.", { exact: true });
    await read.scrollIntoViewIfNeeded();
    const seen = await topOf(inside(page, "Log").getByText("Line 55 of the log of the harbour.", { exact: true }));
    // Without a rest: the page has not said yet where it is.
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(textOf(page)).toBeFocused();
    const written = textOf(page).getByText("Line 60 of the log of the harbour.", { exact: true });
    await expect(written).toBeInViewport();
    // The same lines are in sight, and the caret is in the first of them.
    const first = await caretIn(page);
    await expect(textOf(page).getByText(first!, { exact: true })).toBeInViewport();
    expect(
      Math.abs((await topOf(textOf(page).getByText("Line 55 of the log of the harbour.", { exact: true }))) - seen),
    ).toBeLessThan(120);
    // Giving up leads back to the same place,
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page).toHaveURL(log);
    await expect(read).toBeInViewport();
    // and so does saving, to the line in which one wrote.
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(textOf(page)).toBeFocused();
    await textOf(page).getByText("Line 20 of the log of the harbour.", { exact: true }).scrollIntoViewIfNeeded();
    await textOf(page).getByText("Line 20 of the log of the harbour.", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Fog.");
    const at = await topOf(textOf(page).getByText("Line 20 of the log of the harbour. Fog.", { exact: true }));
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(log);
    const saved = inside(page, "Log").getByText("Line 20 of the log of the harbour. Fog.", { exact: true });
    await expect(saved).toBeInViewport();
    expect(Math.abs((await topOf(saved)) - at)).toBeLessThan(120);
  });

  it("is where one wrote last in what is not saved yet, for whoever goes on with it", async () => {
    const log = await published("Log", LOG);
    const page = await open(log, mika);
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(textOf(page)).toBeFocused();
    await textOf(page).getByText("Line 45 of the log of the harbour.", { exact: true }).scrollIntoViewIfNeeded();
    await textOf(page).getByText("Line 45 of the log of the harbour.", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Rain");
    await expect.poll(() => page.evaluate(() => Object.values(localStorage).join())).toContain("harbour. Rain");
    // Back shows the page where one wrote, though it has nothing of that yet,
    await page.goBack();
    await expect(page).toHaveURL(log);
    await expect(inside(page, "Log").getByText("Line 45 of the log of the harbour.", { exact: true })).toBeInViewport();
    // and whoever goes on writes behind the last letter.
    await page.getByRole("banner").getByRole("link", { name: "Go on writing" }).click();
    await expect(textOf(page)).toBeFocused();
    await expect(textOf(page).getByText("Line 45 of the log of the harbour. Rain", { exact: true })).toBeInViewport();
    await page.keyboard.type(" at noon.");
    await expect(
      textOf(page).getByText("Line 45 of the log of the harbour. Rain at noon.", { exact: true }),
    ).toBeVisible();
  });

  it("gives way to the place that an address asks for, when one comes to the page anew after writing", async () => {
    const log = await published("Log", `${LOG}\n\n## Costs\n\nThe lantern costs a crown.`, { project: "Harbor" });
    const id = log.slice("/a/".length);
    const api = `/api/v1/artifacts/${id}/comments`;
    const quote = "Line 70 of the log of the harbour.";
    const sent = await signedJson(await agent(), "POST", api, { body: "Which day?", quote });
    const { id: thread } = (await sent.json()) as { id: string };
    const page = await open(`${log}/edit`, mika);
    const text = inside(page, "Log");
    const wrote = text.getByText("Line 20 of the log of the harbour.", { exact: true });
    /** Writes in the page, and leaves by something that loads the window anew. */
    const writeAndLeave = async (address: string) => {
      await page.goto(`${log}/edit`);
      await expect(textOf(page)).toBeVisible();
      await textOf(page).getByText("Line 20 of the log of the harbour.", { exact: true }).click();
      await expect.poll(() => caretIn(page)).toBe("Line 20 of the log of the harbour.");
      await page.goto(address);
    };
    // A part of the page,
    await writeAndLeave(`${log}#costs`);
    await expect(text.getByRole("heading", { name: "Costs" })).toBeInViewport();
    await expect(wrote).not.toBeInViewport();
    // a passage that somebody said something about, as a notification leads to it,
    await writeAndLeave(`${log}?thread=${thread}`);
    await expect(text.getByText(quote, { exact: true })).toBeInViewport();
    await expect(wrote).not.toBeInViewport();
    // and the words that were looked for.
    await writeAndLeave("/search?q=crown");
    await page.getByRole("link", { name: /Log/ }).click();
    await expect(text.getByText("The lantern costs a crown.", { exact: false })).toBeInViewport();
    await expect(wrote).not.toBeInViewport();
    // Whoever comes to the page and asks for no place is where they wrote, as before.
    await writeAndLeave(log);
    await expect(wrote).toBeInViewport();
  });

  it("is kept in a page in HTML as well, between what it shows and its code", async () => {
    const waves = await published("Waves", WAVES);
    const page = await open(waves, mika);
    const read = inside(page, "Waves").getByText("Wave 60 at the pier", { exact: true });
    await read.scrollIntoViewIfNeeded();
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(code(page)).toBeFocused();
    await expect(code(page).getByText("<p>Wave 60 at the pier</p>")).toBeInViewport();
    expect(await caretIn(page)).toMatch(/^<p>Wave (4\d|5\d|60) at the pier<\/p>$/);
    await code(page).getByText("<p>Wave 30 at the pier</p>").scrollIntoViewIfNeeded();
    await code(page).getByText("<p>Wave 30 at the pier</p>").click();
    await page.keyboard.press("End");
    await page.keyboard.type("<p>Spray</p>");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(waves);
    await expect(inside(page, "Waves").getByText("Wave 30 at the pier", { exact: true })).toBeInViewport();
  });

  it("is kept on a tablet, where nothing takes the keys, and from the Markdown of a text", async () => {
    const log = await published("Log", LOG);
    const page = await open(log, mika, TABLET);
    const read = inside(page, "Log").getByText("Line 60 of the log of the harbour.", { exact: true });
    await read.scrollIntoViewIfNeeded();
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(textOf(page).getByText("Line 60 of the log of the harbour.", { exact: true })).toBeInViewport();
    await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Markdown", exact: true }).click();
    const field = page.getByLabel("Text of the page, in Markdown");
    await field.evaluate((one: HTMLTextAreaElement) => {
      const at = one.value.indexOf("Line 12 of the log of the harbour.") + 7;
      one.focus();
      one.setSelectionRange(at, at);
    });
    await page.keyboard.type(" (dawn)");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(log);
    const saved = inside(page, "Log").getByText("Line 12 (dawn) of the log of the harbour.", { exact: true });
    await expect(saved).toBeInViewport();
  });

  it("is the top of a page for whoever has not gone down in it", async () => {
    const log = await published("Log", LOG);
    const page = await open(log, mika);
    await expect(inside(page, "Log").getByText("Line 1 of the log of the harbour.", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(textOf(page)).toBeFocused();
    expect(await page.locator(".written").evaluate((box) => box.scrollTop)).toBe(0);
    expect(await caretIn(page)).toBe("Line 1 of the log of the harbour.");
  });
});
