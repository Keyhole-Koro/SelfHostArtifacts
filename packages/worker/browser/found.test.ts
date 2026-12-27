/** What the search has found opens where the words are that were looked for. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { expect, inside, open } from "./browser.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
let tides: string;
beforeAll(async () => {
  mika = await person("Mika", "root");
  const lines = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, n) => `Paragraph ${from + n} of the tides at the pier.`).join("\n\n");
  tides = await published("Tides", `${lines(1, 60)}\n\nIn the evening the lantern is lit.\n\n${lines(60, 90)}`, {
    project: "Harbor",
    description: "An almanac",
  });
  const rows = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, n) => `<p>Row ${from + n} of the lights.</p>`).join("");
  const asked = '<p>Ask the <b>keep</b>er about the <a href="#l">lamp</a>.</p>';
  await published("Lights", `<h1>Lights</h1><p>The keeper is away.</p>${rows(1, 60)}${asked}${rows(60, 90)}`, {
    project: "Harbor",
  });
});

/** The words of a page that are shown as found, as one reads them. */
const shown = (page: Page, title: string): Promise<string> =>
  inside(page, title)
    .locator("body")
    .evaluate(() =>
      [...(CSS.highlights.get("artifact-found") ?? [])].map((range) => String(range).toLowerCase()).join(" "),
    );
const spot = (page: Page): Promise<number> =>
  page.evaluate(() => (history.state as { spot?: number } | null)?.spot ?? 0);

describe("a page that the search has found", () => {
  it("opens at the words that were looked for, and shows them once", async () => {
    const page = await open("/search?q=lantern", mika);
    await page.getByRole("link", { name: /Tides/ }).click();
    const words = inside(page, "Tides").getByText("the lantern is lit", { exact: false });
    await expect(words).toBeInViewport();
    await expect.poll(() => shown(page, "Tides")).toBe("lantern");
    // The address is that of the page alone: the words are shown to whoever comes from the search, and not again.
    await expect(page).toHaveURL(tides);
    await inside(page, "Tides").getByText("Paragraph 58").click();
    await expect.poll(() => shown(page, "Tides")).toBe("");
    await expect.poll(() => spot(page)).toBeGreaterThan(900);
    await page.reload();
    await expect(words).toBeInViewport();
    expect(await shown(page, "Tides")).toBe("");
  });

  it("opens where most of the words stand together, however they are written there", async () => {
    const page = await open("/search?q=lamp+KEEPER", mika);
    await page.getByRole("link", { name: /Lights/ }).click();
    await expect(inside(page, "Lights").getByText("Ask the")).toBeInViewport();
    await expect.poll(() => shown(page, "Lights")).toBe("keeper lamp");
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => shown(page, "Lights")).toBe("");
  });

  it("opens at its top where the words are in its name alone", async () => {
    const page = await open("/search?q=almanac", mika);
    await page.getByRole("link", { name: /Tides/ }).click();
    await expect(inside(page, "Tides").getByText("Paragraph 1 of")).toBeInViewport();
    await expect(page).toHaveURL(tides);
  });
});
