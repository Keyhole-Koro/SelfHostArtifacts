/** The line at the lower edge of a phone: what it says can be read in whole lines, with its button and without. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { expect, open, PHONE } from "./browser.ts";
import { said } from "./project.ts";
import { issue, type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** Where the words of the line and its button are, and how many lines the words take. */
async function laidOut(page: Page) {
  const [line, words, button] = [said(page), said(page).locator("p"), said(page).getByRole("button")];
  await expect(button).toBeVisible();
  const [around, text, act] = [
    (await line.boundingBox())!,
    (await words.boundingBox())!,
    (await button.boundingBox())!,
  ];
  const lines = await words.evaluate(
    (it) => Math.round(it.clientHeight - 20) / Number.parseFloat(getComputedStyle(it).lineHeight),
  );
  return { around, text, act, lines: Math.round(lines) };
}

describe("the line at the lower edge of a phone", () => {
  for (const [language, locale, choice, answered] of [
    ["Japanese", "ja", "麻のロープを三十尋、予備をもう一巻き持っていく", "と答えました"],
    ["English", "en", "Hemp, thirty fathoms of it, and a spare coil", "is answered"],
  ] as const)
    it(`gives its words the whole width when they have no room beside the button, in ${language}`, async () => {
      const at = { project: `Rope ${locale}`, key: locale === "ja" ? "ROJ" : "ROE" };
      const key = await issue("Which rope?", { ...at, decision: "Hemp or steel?", choices: [choice, "Steel"] });
      const page = await open(`/issues/${key}`, mika, { ...PHONE, locale });
      await page.getByRole("button", { name: choice }).click();
      await expect(said(page)).toContainText(answered);
      const { around, text, act, lines } = await laidOut(page);
      expect(act.y, "the button stands under the words").toBeGreaterThanOrEqual(text.y + text.height - 1);
      expect(text.width, "the words have the width of the line").toBeGreaterThan(around.width - 30);
      expect(lines).toBeLessThanOrEqual(2);
      // The button ends where the words end, as far from the lower edge as from the right one.
      const [right, below] = [
        around.x + around.width - act.x - act.width,
        around.y + around.height - act.y - act.height,
      ];
      expect([Math.round(right), Math.round(below)]).toEqual([4, 4]);
    });

  it("keeps the button beside words that have room there", async () => {
    const key = await issue("Which rope?", {
      project: "Rope",
      key: "ROP",
      decision: "Hemp or steel?",
      choices: ["鋼"],
    });
    const page = await open(`/issues/${key}`, mika, { ...PHONE, locale: "ja" });
    await page.getByRole("button", { name: "鋼" }).click();
    await expect(said(page)).toContainText("と答えました");
    const { around, text, act, lines } = await laidOut(page);
    expect(lines).toBe(1);
    expect(Math.abs(act.y + act.height / 2 - (text.y + text.height / 2)), "at the same height").toBeLessThan(1);
    expect(Math.round(around.height)).toBe(48);
  });
});
