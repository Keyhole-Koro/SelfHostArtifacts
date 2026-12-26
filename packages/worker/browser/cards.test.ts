/** What is said about a passage of a page: a marker at the passage, and a card that opens there. */
import { beforeAll, describe, it } from "@okiba/testing";
import type { FrameLocator, Locator, Page } from "playwright";
import { browserPost, signedJson } from "../test/support/helpers.ts";
import { DESK, expect, inside, open, PHONE, TABLET } from "./browser.ts";
import { beside } from "./page.ts";
import { press, pull, said } from "./project.ts";
import { agent, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** The card at a passage, and the one in which somebody begins a thread. */
const card = (page: Page) => page.getByRole("dialog", { name: "Comments on these words" });
const newCard = (page: Page) => page.getByRole("dialog", { name: "New comment" });
/** The marked words of a page. */
const marks = (text: FrameLocator) => text.locator("mark.artifact-comment");
/** What stands behind the last letter of a passage: nothing, or how many comments there are. */
const marker = (mark: Locator) => mark.evaluate((one) => getComputedStyle(one, "::after").content);

/** An agent says something about a page, or about a passage of it. Returns the id of the comment. */
async function say(address: string, body: string, more: { quote?: string; reply_to?: string } = {}): Promise<string> {
  const api = `/api/v1/artifacts/${address.slice("/a/".length)}/comments`;
  const { id } = (await (await signedJson(await agent(), "POST", api, { body, ...more })).json()) as { id: string };
  return id;
}

/** Where something is in the window. */
const boxOf = async (one: Locator) => (await one.boundingBox())!;
/** The card stands under the passage, its left edge at that of the passage's line. */
async function isUnder(page: Page, one: Locator, passage: Locator): Promise<void> {
  await expect(async () => {
    const [box, words] = [await boxOf(one), await boxOf(passage)];
    expect(Math.abs(box.y - (words.y + words.height + 8))).toBeLessThan(2);
    expect(Math.abs(box.x - words.x)).toBeLessThan(2);
  }).toPass({ timeout: 15_000 });
  await expect(page).toHaveURL(/thread=/);
}

const long = (words: string, before = 3, after = 60) =>
  `${"Gulls fly.\n\n".repeat(before)}${words}\n\n${"The tide comes in.\n\n".repeat(after)}`;

describe("a marked passage", () => {
  it("opens its thread in a card under it, which follows it when the page scrolls", async () => {
    const boat = await published("Boat", long("The boat is red."));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    const mark = marks(inside(page, "Boat"));
    await expect(mark).toHaveText("red");
    await mark.click();
    await expect(card(page)).toContainText("Which red?");
    await expect(card(page)).toContainText("1 comment");
    await expect(mark).toHaveClass(/\bon\b/);
    await isUnder(page, card(page), mark);
    await expect(beside(page)).toBeHidden();

    await inside(page, "Boat")
      .locator("body")
      .evaluate(() => scrollBy(0, 60));
    await isUnder(page, card(page), mark);
    // It goes out of the page with its passage, and is there again when that is.
    await inside(page, "Boat")
      .locator("body")
      .evaluate(() => scrollBy(0, 2000));
    await expect(card(page)).not.toBeInViewport();
    await inside(page, "Boat")
      .locator("body")
      .evaluate(() => scrollTo(0, 0));
    await isUnder(page, card(page), mark);
  });

  it("has its card above it where there is no room under it, and inside the page at its right edge", async () => {
    const words = `${"x ".repeat(200)}the end of a long line`;
    const boat = await published("Boat", `${"Gulls fly.\n\n".repeat(40)}${words}\n\nThe last line.`);
    await say(boat, "Which end?", { quote: "long line" });
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    await text.locator("body").evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await marks(text).click();
    await expect(card(page)).toContainText("Which end?");
    await expect(async () => {
      const [box, words, area] = [
        await boxOf(card(page)),
        await boxOf(marks(text)),
        await boxOf(page.locator(".desk")),
      ];
      expect(Math.abs(box.y + box.height - (words.y - 8))).toBeLessThan(2);
      expect(box.x + box.width).toBeLessThanOrEqual(area.x + area.width - 12 + 1);
      expect(box.x).toBeGreaterThanOrEqual(area.x + 12 - 1);
    }).toPass({ timeout: 15_000 });
  });

  it("is found across bold words, a link and the end of a line, and is one text again when its thread is settled", async () => {
    const source = "The **boat** is [very red](https://example.com/red)\nand floats.\n\n- one\n- two";
    const boat = await published("Boat", source);
    await say(boat, "All of it?", { quote: "boat is very red and floats" });
    await say(boat, "Both?", { quote: "one two" });
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    await expect(marks(text)).toHaveText(["boat", " is ", "very red", "\nand floats", "one", "two"]);
    expect(await text.locator("li mark").count()).toBe(2);
    // Nothing of the marker is in the text that one selects and copies.
    const copied = await text.locator("body").evaluate((body) => {
      getSelection()?.selectAllChildren(body);
      const all = String(getSelection());
      getSelection()?.removeAllRanges();
      return all;
    });
    expect(copied).toContain("boat is very red");
    expect(copied).not.toMatch(/\d|\u2060/);
    const nodes = () =>
      text
        .locator("p")
        .first()
        .evaluate((p) => p.childNodes.length);
    // The marker stands behind the last word of a passage, and nowhere else.
    expect(await Promise.all([2, 3, 4, 5].map((piece) => marker(marks(text).nth(piece))))).toEqual([
      "none",
      expect.not.stringMatching("none"),
      "none",
      expect.not.stringMatching("none"),
    ]);

    await marks(text).nth(1).click();
    await expect(card(page)).toContainText("All of it?");
    for (const piece of [0, 1, 2, 3]) await expect(marks(text).nth(piece)).toHaveClass(/\bon\b/);
    await expect(marks(text).nth(4)).not.toHaveClass(/\bon\b/);
    await press(card(page), "Settle");
    await expect(said(page)).toContainText("Settled");
    await expect(card(page)).toBeHidden();
    await expect(page).not.toHaveURL(/thread=/);
    await expect(marks(text)).toHaveText(["one", "two"]);
    // "The ", <strong>, " is ", <a>, "\nand floats."
    expect(await nodes()).toBe(5);
  });

  it("is shared by two threads on the same words, which are in one card", async () => {
    const boat = await published("Boat", "The boat is red. The buoy is red, too.");
    const first = await say(boat, "Which red?", { quote: "red" });
    await say(boat, "Like the buoy.", { reply_to: first });
    await say(boat, "Why red?", { quote: "red" });
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    await expect(marks(text)).toHaveCount(1);
    await expect(marks(text)).toHaveAttribute("data-says", "3");
    await expect(marks(text)).toHaveAccessibleName("red (3 comments)");
    await marks(text).click();
    await expect(card(page).getByRole("article")).toHaveCount(3);
    await expect(card(page)).toContainText("3 comments");
    await expect(card(page)).toContainText("Why red?");
    // One of them is settled: the other one stays in the card.
    await card(page).getByRole("button", { name: "Settle" }).first().click();
    await expect(card(page)).toContainText("1 comment");
    await expect(card(page)).toContainText("Why red?");
    await expect(marks(text)).toHaveAttribute("data-says", "");
  });

  it("is reached and pressed with the keyboard, and Escape gives the keys back to it", async () => {
    const boat = await published("Boat", "The boat is red.");
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    const mark = marks(inside(page, "Boat"));
    await expect(mark).toHaveRole("button");
    await mark.focus();
    await page.keyboard.press("Enter");
    await expect(card(page)).toBeFocused();
    await expect(card(page)).toContainText("Which red?");
    await page.keyboard.press("Escape");
    await expect(card(page)).toBeHidden();
    await expect(mark).toBeFocused();
    await expect(page).not.toHaveURL(/thread=/);

    // Escape closes it from inside the page as well, and so does a press on other words there.
    await page.keyboard.press("Space");
    await expect(card(page)).toContainText("Which red?");
    await mark.focus();
    await page.keyboard.press("Escape");
    await expect(card(page)).toBeHidden();
    await mark.click();
    await expect(card(page)).toBeVisible();
    await inside(page, "Boat")
      .getByText("The boat is")
      .click({ position: { x: 5, y: 5 } });
    await expect(card(page)).toBeHidden();
  });

  it("has a card in which one answers at once, and what is begun there is beside the page too", async () => {
    const boat = await published("Boat", "The boat is red.");
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    const mark = marks(inside(page, "Boat"));
    await mark.click();
    const field = card(page).getByRole("textbox", { name: /^Reply to/ });
    await field.fill("Like the");
    // The comments beside the page have the same thread, and the card stays where it is.
    await page.getByRole("link", { name: "Comments 1" }).click();
    await expect(beside(page).getByRole("textbox", { name: /^Reply to/ })).toHaveValue("Like the");
    await isUnder(page, card(page), mark);

    await field.pressSequentially(" buoy.");
    await press(card(page), "Send");
    await expect(card(page).getByRole("article")).toHaveCount(2);
    await expect(card(page)).toContainText("Like the buoy.");
    await expect(field).toHaveValue("");
    await expect(beside(page).getByRole("article").first()).toContainText("Like the buoy.");
    await expect(mark).toHaveAttribute("data-says", "2");
    // A reload leads to the same card, and so does the time of a comment beside the page.
    await page.reload();
    await expect(card(page)).toContainText("Like the buoy.");
    await isUnder(page, card(page), marks(inside(page, "Boat")));
    await card(page).getByRole("link", { name: "Close" }).last().click();
    await expect(card(page)).toBeHidden();
    await beside(page).getByRole("article").first().locator("time").first().click();
    await expect(card(page)).toContainText("Like the buoy.");
  });

  it("has the menus of its comments above the card, inside the page, and not cut where the thread ends", async () => {
    const boat = await published("Boat", "The boat is red.");
    await say(boat, "Which red?", { quote: "red" });
    for (const screen of [DESK, PHONE]) {
      const page = await open(boat, mika, screen);
      await marks(inside(page, "Boat")).click();
      await card(page).locator(".menu > summary").click();
      const menu = card(page).locator(".menu > .pop");
      await menu.locator(".sure > summary").click();
      const remove = menu.getByRole("button", { name: "Delete" });
      await expect(async () => {
        const [button, area] = [await boxOf(remove), await boxOf(page.locator(".desk"))];
        expect(button.y + button.height).toBeLessThanOrEqual(area.y + area.height - 12);
        expect(button.x + button.width).toBeLessThanOrEqual(area.x + area.width - 12);
        expect(button.y).toBeGreaterThanOrEqual(area.y);
      }).toPass({ timeout: 15_000 });
      await remove.click();
      await expect(said(page)).toContainText("Deleted");
      await expect(card(page)).toBeHidden();
      await expect(marks(inside(page, "Boat"))).toHaveCount(0);
      await page.context().close();
      await say(boat, "Which red?", { quote: "red" });
    }
  });

  it("has a card without fields for whoever only looks", async () => {
    const boat = await published("Boat", "The boat is red.");
    const id = await say(boat, "Which red?", { quote: "red" });
    const looking = await person("Lou");
    const { env } = await import("../test/support/runtime.ts");
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
    const page = await open(`${boat}?thread=${id}`, looking);
    await expect(card(page)).toContainText("Which red?");
    await expect(card(page)).toContainText("This browser only looks");
    await expect(card(page).getByRole("textbox")).toHaveCount(0);
    await expect(card(page).getByRole("button")).toHaveCount(0);
  });

  it("replaces the address on a desk, so that the way back leads to where one came from", async () => {
    const boat = await published("Boat", "The boat is red. The buoy is green.");
    await say(boat, "Which red?", { quote: "red" });
    await say(boat, "Which green?", { quote: "green" });
    const page = await open("/pages", mika);
    await page.getByRole("link", { name: "Boat" }).first().click();
    const text = inside(page, "Boat");
    await marks(text).first().click();
    await expect(card(page)).toContainText("Which red?");
    await marks(text).last().click();
    await expect(card(page)).toContainText("Which green?");
    await expect(card(page)).not.toContainText("Which red?");
    await isUnder(page, card(page), marks(text).last());
    await page.goBack();
    await expect(page).toHaveURL(/\/pages$/);
  });
});

describe("a thread that the address names", () => {
  it("is in its card at the passage, also in an older version of the page", async () => {
    const boat = await published("Boat", long("The boat is red.", 40));
    await published("Boat", long("The boat is red, they say.", 40), { over: boat });
    const id = await say(boat, "Which red?", { quote: "boat is red" });
    for (const address of [`${boat}?thread=${id}`, `${boat}/v/1?thread=${id}`, `${boat}?comments=1&thread=${id}`]) {
      const page = await open(address, mika);
      await expect(card(page)).toContainText("Which red?");
      await expect(marks(inside(page, "Boat"))).toBeInViewport();
      await isUnder(page, card(page), marks(inside(page, "Boat")));
      await page.context().close();
    }
  });

  it("is beside the page when it is about all of it, settled, or about words that are gone", async () => {
    const boat = await published("Boat", "The boat is red.");
    const whole = await say(boat, "A fine page.");
    const gone = await say(boat, "Which blue?", { quote: "blue" });
    const settled = await say(boat, "Which red?", { quote: "red" });
    await browserPost(`${boat}/comments/${settled}/resolve`, mika.cookie, { csrf: mika.csrf });
    for (const id of [whole, gone, settled]) {
      const page = await open(`${boat}?thread=${id}`, mika);
      await expect(beside(page).locator(`#c-${id}`)).toBeInViewport();
      await expect(page).toHaveURL(new RegExp(`\\?comments=1#c-${id}$`));
      await expect(card(page)).toBeHidden();
      await page.context().close();
    }
  });

  it("is where a notification and the list of what happened lead", async () => {
    const boat = await published("Boat", "The boat is red.");
    await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: boat.slice("/a/".length) });
    await say(boat, "Which red?", { quote: "red" });
    const page = await open("/notifications", mika);
    await page.locator("main .row.news").click();
    await expect(card(page)).toContainText("Which red?");
    await expect(page.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
    await page.goto("/activity");
    await page.locator("main .row").first().click();
    await expect(card(page)).toContainText("Which red?");
  });
});

describe("words that are selected in a page", () => {
  it("are commented on in a card at the selection, which becomes the card of the thread", async () => {
    const boat = await published("Boat", long("The **boat** is red.\n\nThe buoy is red."));
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    await text.getByText("The buoy is red.").click({ clickCount: 3 });
    const button = page.getByRole("button", { name: "Comment here" });
    await expect(async () => {
      // Above the first line of what is selected, as the browser has it: the letters, which are not as high as the line.
      const line = await text.locator("body").evaluate(() => {
        const [first] = getSelection()?.getRangeAt(0).getClientRects() ?? [];
        return { x: first?.x ?? 0, y: first?.y ?? 0 };
      });
      const [box, frame] = [await boxOf(button), await boxOf(page.locator('iframe[title="Boat"]'))];
      expect(Math.abs(box.y + box.height - (frame.y + line.y - 8))).toBeLessThan(2);
      expect(Math.abs(box.x - (frame.x + line.x))).toBeLessThan(2);
    }).toPass({ timeout: 15_000 });
    await button.click();
    const field = newCard(page).getByRole("textbox", { name: "Comment on these words" });
    await expect(field).toBeFocused();
    await expect(button).toBeHidden();
    // What is selected is marked as if it had a thread, where it is, and not where the same words are first.
    await expect(marks(text)).toHaveText("The buoy is red.");
    await isUnderDraft(page, marks(text));
    await page.keyboard.type("Is it?");
    await press(newCard(page), "Send");

    await expect(card(page)).toContainText("Is it?");
    await expect(page).toHaveURL(/thread=/);
    await expect(marks(text)).toHaveText("The buoy is red.");
    await isUnder(page, card(page), marks(text));
    await expect(newCard(page)).toBeHidden();
  });

  it("are not marked any more when the card is closed without a comment, and what was written is kept", async () => {
    const boat = await published("Boat", "The boat is red.");
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    await text.getByText("The boat is red.").click({ clickCount: 3 });
    await press(page, "Comment here");
    await newCard(page).getByRole("textbox").fill("Is it?");
    await page.keyboard.press("Escape");
    await expect(newCard(page)).toBeHidden();
    await expect(marks(text)).toHaveCount(0);
    await text.getByText("The boat is red.").click({ clickCount: 3 });
    await press(page, "Comment here");
    await expect(newCard(page).getByRole("textbox")).toHaveValue("Is it?");
  });
});

/** The card in which somebody begins a thread stands under what they have selected. */
async function isUnderDraft(page: Page, passage: Locator): Promise<void> {
  await expect(async () => {
    const [box, words] = [await boxOf(newCard(page)), await boxOf(passage)];
    expect(Math.abs(box.y - (words.y + words.height + 8))).toBeLessThan(2);
  }).toPass({ timeout: 15_000 });
}

describe("on a phone, the card", () => {
  it("is a sheet above the bar, with the passage in sight above it, and the way back closes it", async () => {
    const boat = await published("Boat", long("The boat is red.", 30, 2));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, PHONE);
    const mark = marks(inside(page, "Boat"));
    await mark.scrollIntoViewIfNeeded();
    await mark.tap();
    await expect(card(page)).toContainText("Which red?");
    await expect(async () => {
      const [sheet, words, bar] = [await boxOf(card(page)), await boxOf(mark), await boxOf(page.locator(".dock"))];
      expect(Math.abs(sheet.y + sheet.height - bar.y)).toBeLessThan(2);
      expect(sheet.x).toBe(0);
      expect(sheet.height).toBeLessThanOrEqual(844 * 0.6);
      expect(words.y + words.height).toBeLessThan(sheet.y);
      expect(words.y).toBeGreaterThan(56);
    }).toPass({ timeout: 15_000 });
    await page.goBack();
    await expect(card(page)).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${boat}$`));
  });

  it("is pulled down to close", async () => {
    const boat = await published("Boat", "The boat is red.");
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, PHONE);
    await marks(inside(page, "Boat")).tap();
    await expect(card(page)).toContainText("Which red?");
    await pull(card(page).getByRole("link", { name: "Close" }).first(), 0, 200);
    await expect(card(page)).toBeHidden();
    await expect(page).not.toHaveURL(/thread=/);
  });

  it("has the room of the bar while the keyboard is up, and its field stays above the keys", async () => {
    const boat = await published("Boat", long("The boat is red.", 3, 20));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, PHONE);
    await marks(inside(page, "Boat")).tap();
    const field = card(page).getByRole("textbox", { name: /^Reply to/ });
    await field.tap();
    // The browser shows less, and says so only to whoever asks.
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "height", { get: () => innerHeight - 336, configurable: true });
      visualViewport?.dispatchEvent(new Event("resize"));
    });
    await expect(page.locator(".dock")).toBeHidden();
    await expect(async () => {
      const [box, words] = [await boxOf(field), await boxOf(marks(inside(page, "Boat")))];
      expect(box.y + box.height).toBeLessThanOrEqual(844 - 336);
      expect(words.y + words.height).toBeLessThan((await boxOf(card(page))).y);
    }).toPass({ timeout: 15_000 });
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "height", { get: () => innerHeight, configurable: true });
      visualViewport?.dispatchEvent(new Event("resize"));
    });
    await expect(page.locator(".dock")).toBeVisible();
  });

  it("floats on a tablet", async () => {
    const boat = await published("Boat", "The boat is red.");
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, TABLET);
    await marks(inside(page, "Boat")).tap();
    await isUnder(page, card(page), marks(inside(page, "Boat")));
    expect((await boxOf(card(page))).width).toBe(360);
  });
});

describe("the script of a page", () => {
  it("opens no card for a thread that it was not told about, and puts nothing into one", async () => {
    const script = `<script>
      addEventListener("message", ({ data }) => {
        if (data.type === "artifact:highlight") window.told = data.quotes;
      });
      window.forge = (id) => {
        parent.postMessage({ type: "artifact:comment", id }, "*");
        parent.postMessage({ type: "artifact:place", id, x: 10, y: 10, width: 10, height: 10, top: 10 }, "*");
        parent.postMessage({ type: "artifact:place", id: "+", x: "1", y: {}, width: 1e999, height: -5, top: NaN }, "*");
      };
    </script>`;
    const boat = await published("Boat", `<!doctype html><title>Boat</title><p>The boat is red.</p>${script}`);
    const whole = await say(boat, "A fine page.");
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, DESK);
    const text = inside(page, "Boat");
    await expect(marks(text)).toHaveText("red");
    // It hears the words that are marked and how many comments they have, and nothing of what is said.
    const told = await text.locator("body").evaluate(() => JSON.stringify((window as any).told));
    expect(told).toContain('"text":"red"');
    expect(told).not.toContain("Which red?");
    for (const id of [whole, "0123456789abcdef", "+", ""]) {
      await text.locator("body").evaluate((_, id) => (window as any).forge(id), id);
      await text.locator("body").evaluate(() => new Promise((done) => setTimeout(done, 100)));
      await expect(page.locator(".remark")).toHaveCount(0);
      await expect(page).not.toHaveURL(/thread=|comments=/);
    }
  });
});
