/** The issues of a project, as a list and as a board: finding them, moving them on, deciding what they ask. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Locator, Page } from "playwright";
import { comeBack, expect, hold, mayLog, open, TABLET } from "./browser.ts";
import { issue, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** The line or the card of an issue. Its state is behind a button that is named after the state. */
const line = (page: Page, title: string) => page.getByRole("listitem").filter({ hasText: title });
const state = (page: Page, title: string) => line(page, title).getByRole("button", { name: /Change$/ });
const search = (page: Page) => page.getByRole("searchbox", { name: "Search issues" });

describe("the list of issues", () => {
  it("begins with a project, and with a short key that it suggests", async () => {
    await published("Tides", "High at noon.", { project: "NightHarborTideTable" });
    const page = await open("/issues", mika);
    await expect(page.getByText("No issues yet")).toBeVisible();
    const project = page.getByRole("combobox", { name: "Project" });
    const key = page.getByRole("textbox", { name: "Key" });
    await project.fill("NightHarborTideTable"); // the site knows it, and has a key for it
    await expect(key).toHaveValue("NHTT");
    await project.fill("");
    await project.pressSequentially("Harbor");
    await expect(key).toHaveValue("HAR");
    await key.fill("SEA"); // what the person writes stays
    await project.fill("Harbors");
    await expect(key).toHaveValue("SEA");
    await project.fill("Harbor");
    await key.fill("HAR");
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
    await expect(search(page)).toHaveValue("whales");
    await page.getByRole("link", { name: "Clear" }).click();
    await expect(line(page, "Feed the seagulls")).toBeVisible();
  });

  it("shows what was asked for last, however late an answer comes", async () => {
    await issue("Draw the whales");
    await issue("Draw the seagulls");
    const page = await open("/issues", mika);
    const goOn = await hold(page, /q=seagulls/);
    await search(page).fill("seagulls");
    await search(page).press("Enter");
    await search(page).fill("whales");
    await search(page).press("Enter");
    await expect(line(page, "Draw the seagulls")).toHaveCount(0);
    const answer = page.waitForResponse(/q=seagulls/);
    goOn();
    await (await answer).finished();
    await page.evaluate(() => new Promise((done) => setTimeout(done)));
    await expect(line(page, "Draw the whales")).toBeVisible();
    await expect(page).toHaveURL(/q=whales$/);
    await search(page).fill("");
    await search(page).press("Enter");
    await expect(line(page, "Draw the seagulls")).toBeVisible();
    await expect(page).toHaveURL(/\/issues$/);
  });

  it("is not searched for half a word, while one is put together as in Japanese", async () => {
    await issue("鯨を数える");
    await issue("Count the anchors");
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto("/issues");
    /** What the keyboard's window puts into the field, which the browser tells with these events. */
    const compose = (text: string, done: boolean) =>
      search(page).evaluate(
        (field: HTMLInputElement, { text, done }) => {
          field.value = text;
          const event = done
            ? new CompositionEvent("compositionend", { bubbles: true })
            : new InputEvent("input", { bubbles: true, isComposing: true });
          field.dispatchEvent(event);
        },
        { text, done },
      );
    await compose("くj", false);
    await page.clock.runFor(1_000);
    await expect(page).toHaveURL(/\/issues$/);
    await compose("鯨", true);
    await expect(line(page, "Count the anchors")).toHaveCount(0);
    await expect(line(page, "鯨を数える")).toBeVisible();
  });

  it("says so when it cannot be searched, and lets a person who is signed out sign in", async () => {
    mayLog(/Failed to load resource/);
    const page = await open("/issues", mika);
    await page.context().setOffline(true);
    await search(page).fill("whales");
    await search(page).press("Enter");
    await expect(page.getByRole("status")).toHaveText("The site cannot be reached.");
    await page.context().setOffline(false);
    await page.context().clearCookies();
    await search(page).press("Enter");
    await expect(page).toHaveURL(`/auth/login?next=${encodeURIComponent("/issues?q=whales")}`);
  });

  it("keeps folded what the person has folded, but shows it when they look for a label", async () => {
    await issue("Repair the pump", { labels: ["engine"] });
    await issue("Sew a flag");
    await issue("Buy an island", { state: "backlog" });
    const page = await open("/issues", mika);
    await page.getByText(/^Todo \d/).click();
    await expect(line(page, "Repair the pump")).toBeHidden();
    await page.getByText(/^Backlog \d/).click(); // which is folded at first
    await expect(line(page, "Buy an island")).toBeVisible();
    await page.reload();
    await expect(line(page, "Buy an island")).toBeVisible();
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

  it("offers the states where there is room for them, one after the other and round again", async () => {
    await issue("Mend the net", { state: "backlog" });
    const page = await open("/issues?q=mend", mika, { viewport: { width: 1000, height: 635 } });
    const menu = page.getByRole("menu");
    const top = async (of: Locator) => (await of.boundingBox())!.y;
    await state(page, "Mend the net").click();
    expect(await top(menu)).toBeLessThan(await top(state(page, "Mend the net")));
    await expect(page.getByRole("menuitemradio", { name: "Backlog" })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("menuitemradio", { name: "Canceled" })).toBeFocused();
    await page.getByRole("heading", { name: "Harbor · Issues" }).click();
    await expect(menu).toHaveCount(0);
    await state(page, "Mend the sail").click();
    expect(await top(menu)).toBeGreaterThan(await top(state(page, "Mend the sail")));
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

describe("the list that nobody touches", () => {
  it("shows by itself what others change", async () => {
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto("/issues");
    await issue("Buy a mast");
    await page.clock.runFor(30_000);
    await expect(line(page, "Buy a mast")).toBeVisible();
    // After ten quiet minutes it is loaded all the same: "just now" would not be true any more.
    const loaded = page.waitForRequest((request) => request.url().endsWith("/issues"));
    await page.clock.fastForward(601_000);
    await loaded;
    // Back from another page, when the browser has kept this one as it was.
    await issue("Buy a compass");
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(line(page, "Buy a compass")).toBeVisible();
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

  it("shows where a card would go, and leaves it where it is beside the board and in its own column", async () => {
    await issue("Dry the nets");
    const page = await open("/issues?view=board", mika);
    const sent: string[] = [];
    page.on("request", (request) => request.method() === "POST" && sent.push(request.url()));
    const card = line(page, "Dry the nets");
    const done = page.locator("section").filter({ hasText: "Done" });
    /** The first movement on something only tells that the card has left what was there before. */
    const over = async (place: Locator) => {
      const { x, y, width, height } = (await place.boundingBox())!;
      for (const step of [0, 1]) await page.mouse.move(x + width / 2 + step, y + height / 2);
    };
    await card.hover();
    await page.mouse.down();
    await over(done);
    await expect(done).toHaveClass(/over/);
    await expect(card).toHaveClass(/lifted/);
    await over(page.getByRole("heading", { name: "Harbor · Issues" }));
    await expect(done).not.toHaveClass(/over/);
    await page.mouse.up();
    await expect(card).not.toHaveClass(/lifted/);
    await card.dragTo(page.getByRole("heading", { name: /^Todo/ }));
    await expect(state(page, "Dry the nets")).toHaveAccessibleName(/Todo/);
    expect(sent).toEqual([]);
  });

  it("moves an issue on with a finger, too", async () => {
    await issue("Lift the anchor");
    const page = await open("/issues?view=board", mika, TABLET);
    await state(page, "Lift the anchor").tap();
    await page.getByRole("menuitemradio", { name: "Done" }).tap();
    await expect(state(page, "Lift the anchor")).toHaveAccessibleName(/Done/);
  });
});

describe("the issues of several projects", () => {
  it("are written after their project is chosen", async () => {
    await issue("Paint the tower", { project: "Lighthouse", key: "LIG" });
    const page = await open("/issues/new", mika);
    await page.getByRole("combobox", { name: "Project" }).selectOption("Lighthouse");
    await page.getByRole("textbox", { name: "Title" }).fill("Clean the lamp");
    await page.getByRole("button", { name: "Create the issue" }).click();
    await expect(page.getByText(/^LIG-2/).first()).toBeVisible();
  });
});
