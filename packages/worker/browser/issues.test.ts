/** The issues of a project, as a list and as a board: finding them, moving them on, deciding what they ask. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { comeBack, expect, open, TABLET } from "./browser.ts";
import { issue, type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** The line or the card of an issue. Its state is behind a button that is named after the state. */
const line = (page: Page, title: string) => page.getByRole("listitem").filter({ hasText: title });
const state = (page: Page, title: string) => line(page, title).getByRole("button", { name: /Change$/ });

describe("the list of issues", () => {
  it("begins with a project, and with a short key that it suggests", async () => {
    const page = await open("/issues", mika);
    await expect(page.getByText("No issues yet")).toBeVisible();
    await page.getByRole("combobox", { name: "Project" }).pressSequentially("Harbor");
    await expect(page.getByRole("textbox", { name: "Key" })).toHaveValue("HAR");
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByRole("heading", { name: "Harbor · Issues" })).toBeVisible();
  });

  it("is narrowed while words are typed, which stay in the address", async () => {
    await issue("Count the whales");
    await issue("Feed the seagulls");
    const page = await open("/issues", mika);
    await page.keyboard.press("/");
    await page.keyboard.type("whales");
    await expect(line(page, "Feed the seagulls")).toHaveCount(0);
    await expect(line(page, "Count the whales")).toBeVisible();
    await expect(page).toHaveURL(/q=whales/);
    await page.reload();
    await expect(page.getByRole("searchbox", { name: "Search issues" })).toHaveValue("whales");
    await page.getByRole("link", { name: "Clear" }).click();
    await expect(line(page, "Feed the seagulls")).toBeVisible();
  });

  it("keeps folded what the person has folded, but shows it when they look for a label", async () => {
    await issue("Repair the pump", { labels: ["engine"] });
    await issue("Sew a flag");
    const page = await open("/issues", mika);
    await page.getByText(/^Todo \d/).click();
    await expect(line(page, "Repair the pump")).toBeHidden();
    await page.reload();
    await expect(line(page, "Repair the pump")).toBeHidden();
    await page.getByRole("combobox", { name: "Labels" }).selectOption("engine");
    await expect(line(page, "Repair the pump")).toBeVisible();
    await expect(line(page, "Sew a flag")).toHaveCount(0);
  });

  it("moves an issue on with its icon, by mouse and by keyboard", async () => {
    await issue("Mend the sail");
    const page = await open("/issues", mika);
    await state(page, "Mend the sail").click();
    await page.getByRole("menuitemradio", { name: "In Progress" }).click();
    await expect(state(page, "Mend the sail")).toHaveAccessibleName(/In Progress/);
    await state(page, "Mend the sail").click();
    await expect(page.getByRole("menu")).toBeVisible();
    await state(page, "Mend the sail").click();
    await expect(page.getByRole("menu")).toHaveCount(0);

    await state(page, "Mend the sail").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitemradio", { name: "In Progress" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(state(page, "Mend the sail")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(state(page, "Mend the sail")).toHaveAccessibleName(/In Review/);
  });

  it("asks the owner for decisions, and takes them", async () => {
    await issue("Sell the anchor", { decision: "Shall I ask around?" });
    const page = await open("/", mika);
    await page.getByRole("link", { name: "Issues, 1 need your decision" }).click();
    await page.getByRole("button", { name: "Nothing to decide" }).click();
    await expect(page.getByText("Shall I ask around?")).toHaveCount(0);

    await issue("Paint the boat", { decision: "Red or blue?", choices: ["Red", "Blue"] });
    await comeBack(page);
    await page.getByRole("radio", { name: "Blue" }).check();
    await page.getByRole("textbox", { name: "Your decision" }).fill("Like the sky.");
    await page.getByRole("button", { name: "Decide", exact: true }).click();
    await expect(page.getByText("Red or blue?")).toHaveCount(0);
    await line(page, "Paint the boat").getByRole("link", { name: "Paint the boat" }).click();
    await expect(page.getByRole("paragraph").filter({ hasText: "Like the sky." })).toBeVisible();
  });

  it("shows what an agent changed meanwhile, and leaves alone what the person is writing", async () => {
    await issue("Buy a rope", { decision: "How long?", choices: ["Short", "Long"] });
    const page = await open("/issues", mika);
    await page.getByRole("radio", { name: "Long" }).check();
    await page.getByRole("textbox", { name: "Your decision" }).fill("As long as the");
    await issue("Buy a lamp");
    await comeBack(page);
    await expect(line(page, "Buy a lamp")).toBeVisible();
    await expect(page.getByRole("radio", { name: "Long" })).toBeChecked();
    await expect(page.getByRole("textbox", { name: "Your decision" })).toHaveValue("As long as the");
  });
});

describe("the board of issues", () => {
  it("moves an issue on when its card is dragged", async () => {
    await issue("Clean the deck");
    const page = await open("/issues?view=board", mika);
    await line(page, "Clean the deck").dragTo(page.getByRole("heading", { name: /^In Progress/ }));
    await expect(state(page, "Clean the deck")).toHaveAccessibleName(/In Progress/);
    await page.reload();
    await expect(state(page, "Clean the deck")).toHaveAccessibleName(/In Progress/);
  });

  it("moves an issue on with a finger, too", async () => {
    await issue("Lift the anchor");
    const page = await open("/issues?view=board", mika, TABLET);
    await state(page, "Lift the anchor").tap();
    await page.getByRole("menuitemradio", { name: "Done" }).tap();
    await expect(state(page, "Lift the anchor")).toHaveAccessibleName(/Done/);
  });
});
