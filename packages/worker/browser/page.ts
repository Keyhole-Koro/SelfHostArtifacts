/** What the tests of a page's screen have in common: what stands beside the page, and how one gets there. */
import type { Locator, Page } from "playwright";
import { expect } from "./browser.ts";

/** What is known of the page, what is said about it, and its versions. */
export const beside = (page: Page): Locator => page.getByRole("region", { name: "This page" });
/** The line below the page: what is being saved, and that there is a newer version. */
export const strip = (page: Page): Locator => page.locator(".strip");
/** The text of a page in Markdown while one writes in it. */
export const textOf = (page: Page): Locator => page.getByRole("textbox", { name: "Text of the page", exact: true });

/** Opens a part of it, from the header or the lower edge of a phone. */
export async function openBeside(page: Page, part: "Comments" | "Details" | "Versions"): Promise<Locator> {
  const all = beside(page);
  if (!(await all.isVisible())) await page.getByRole("link", { name: "This page" }).filter({ visible: true }).click();
  const tab = all.getByRole("navigation", { name: "This page" }).getByRole("link", { name: new RegExp(`^${part}`) });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-current", "true");
  return all;
}

/** Opens one of the lines in what is known of the page, such as "Public link". */
export async function openLine(page: Page, name: string): Promise<Locator> {
  const line = (await openBeside(page, "Details")).locator("details.opens").filter({ hasText: name });
  await line.locator("summary").first().click();
  return line;
}
