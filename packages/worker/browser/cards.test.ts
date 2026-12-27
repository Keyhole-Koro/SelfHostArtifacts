/** What is said about a passage of a page: a marker at the passage, and a card that opens there. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { FrameLocator, Locator, Page } from "playwright";
import { browserGet, browserPost, signedJson } from "../test/support/helpers.ts";
import {
  BROWSER,
  comeBack,
  DESK,
  expect,
  hold,
  inside,
  mayLog,
  onPaper,
  open,
  PHONE,
  paper,
  TABLET,
} from "./browser.ts";
import { beside, openBeside, strip } from "./page.ts";
import { finger, press, pull, said } from "./project.ts";
import { agent, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** The card at a passage, and the one in which somebody begins a thread. */
const card = (page: Page) => page.getByRole("dialog", { name: "Comments on these words" });
const newCard = (page: Page) => page.getByRole("dialog", { name: "New comment" });
/** The marked words of a page. */
const marks = (text: FrameLocator | Locator) => text.locator("mark.artifact-comment");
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
async function isUnder(page: Page, one: Locator, passage: Locator, isNamed = true): Promise<void> {
  await expect(async () => {
    const [box, words] = [await boxOf(one), await boxOf(passage)];
    expect(Math.abs(box.y - (words.y + words.height + 8))).toBeLessThan(2);
    expect(Math.abs(box.x - words.x)).toBeLessThan(2);
  }).toPass({ timeout: 15_000 });
  if (isNamed) await expect(page).toHaveURL(/thread=/);
}

const long = (words: string, before = 3, after = 60) =>
  `${"Gulls fly.\n\n".repeat(before)}${words}\n\n${"The tide comes in.\n\n".repeat(after)}`;

describe("a marked passage", () => {
  it("opens its thread in a card under it, which follows it when the page scrolls", async () => {
    const boat = await published("Boat", long("The boat is red."));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    const mark = marks(inside(page, "Boat"));
    // The full stop behind the passage is in the mark, and the marker stands behind it.
    await expect(mark).toHaveText("red.");
    await mark.click();
    await expect(card(page)).toContainText("Which red?");
    await expect(card(page)).toContainText("1 comment");
    await expect(mark).toHaveClass(/\bon\b/);
    await isUnder(page, card(page), mark);
    await expect(beside(page)).toBeHidden();
    // Its words have the marker's ink, whatever the page's own is; the marker stands at the middle of the line.
    await expect(mark).toHaveCSS("color", "rgb(43, 34, 0)");
    const sign = await mark.evaluate((one) => {
      const { verticalAlign, boxShadow } = getComputedStyle(one, "::after");
      return { verticalAlign, edged: boxShadow !== "none" };
    });
    expect(sign).toEqual({ verticalAlign: "middle", edged: true });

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
    await expect(marks(text)).toHaveText(["boat", " is ", "very red", "\nand floats.", "one", "two"]);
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
    await expect(marks(text)).toHaveAccessibleName("red. (3 comments)");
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

  it("keeps the keys in its card when one of several threads there is settled with them", async () => {
    const boat = await published("Boat", "The boat is red.");
    for (const words of ["Which red?", "Why red?", "How red?"]) await say(boat, words, { quote: "red" });
    const page = await open(boat, mika);
    await marks(inside(page, "Boat")).click();
    const about = (words: string) => card(page).getByRole("article").filter({ hasText: words });
    await about("Which red?").getByRole("button", { name: "Settle" }).focus();
    await page.keyboard.press("Enter");
    await expect(card(page).getByRole("article")).toHaveCount(2);
    await expect(about("Why red?").getByRole("button", { name: "Settle" })).toBeFocused();
    // The one that is left alone has it at the top of the card.
    await page.keyboard.press("Enter");
    await expect(card(page).getByRole("article")).toHaveCount(1);
    await expect(card(page).getByRole("button", { name: "Settle" })).toBeFocused();
  });

  it("says that its thread was settled meanwhile, and shows what one has just answered in it among the comments", async () => {
    const boat = await published("Boat", "The boat is red.");
    const first = await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    await marks(inside(page, "Boat")).click();
    await card(page).getByRole("textbox").fill("Is it dry?");
    await signedJson(await agent(), "POST", `/api/v1/artifacts/${boat.slice("/a/".length)}/comments`, {
      body: "It is.",
      reply_to: first,
      resolve: true,
    });
    await card(page).getByRole("textbox").press("Control+Enter");
    // A thread that is settled has no card: it is read beside the page, with the others that are settled.
    await expect(card(page)).toBeHidden();
    await expect(beside(page).getByText("Is it dry?")).toBeInViewport();
    await expect(beside(page).getByText("It is.")).toBeVisible();
    await expect(said(page)).toContainText("This thread was settled meanwhile");
    // So it is for whoever only reads it there when it is settled.
    const other = await say(boat, "Why red?", { quote: "red" });
    await page.goto(`${boat}?thread=${other}`);
    await expect(card(page)).toContainText("Why red?");
    await signedJson(await agent(), "POST", `/api/v1/artifacts/${boat.slice("/a/".length)}/comments`, {
      body: "Because.",
      reply_to: other,
      resolve: true,
    });
    await comeBack(page);
    await expect(beside(page).getByText("Because.")).toBeInViewport();
    await expect(said(page)).toContainText("This thread was settled meanwhile");
    await expect(card(page)).toBeHidden();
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

describe("a notification of what was said about a passage", () => {
  for (const [name, screen] of [
    ["a desk", DESK],
    ["a tablet", TABLET],
    ["a phone", PHONE],
  ] as const)
    it(`leads to the passage, far down in its page, with the card at it: on ${name}`, async () => {
      const boat = await published(`Boat on ${name}`, long("The boat is red.", 80));
      await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: boat.slice("/a/".length) });
      await say(boat, "Which red?", { quote: "red" });
      const page = await open("/notifications", mika, screen);
      await page.locator("main .row.news", { hasText: `Boat on ${name}` }).click();
      await expect(card(page)).toContainText("Which red?");
      const mark = marks(inside(page, `Boat on ${name}`));
      await expect(mark).toBeInViewport({ ratio: 1 });
      await expect(mark).toHaveClass(/\bon\b/);
      if (screen !== PHONE) await isUnder(page, card(page), mark);
      // The words are not under the sheet that a phone has for the card.
      else expect((await boxOf(mark)).y + (await boxOf(mark)).height).toBeLessThanOrEqual((await boxOf(card(page))).y);
      // A reload leads there again, and the way back to the notifications.
      await page.reload();
      await expect(card(page)).toContainText("Which red?");
      await expect(mark).toBeInViewport({ ratio: 1 });
      await page.goBack();
      await expect(page).toHaveURL(/\/notifications$/);
    });
});

describe("a notification about an answer", () => {
  it("opens the card with that answer in sight, marked for a moment, also at the end of a long thread", async () => {
    const boat = await published("Boat", long("The boat is red."));
    await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: boat.slice("/a/".length) });
    const first = await say(boat, "Which red?", { quote: "red" });
    for (let n = 1; n <= 14; n++) await say(boat, `An answer, number ${n}.`, { reply_to: first });
    await say(boat, "The late answer.", { reply_to: first });
    for (const screen of [DESK, PHONE]) {
      const page = await open("/notifications", mika, screen);
      await page.locator("main .row", { hasText: "The late answer." }).click();
      const answer = card(page).getByRole("article").filter({ hasText: "The late answer." }).last();
      await expect(answer).toBeInViewport({ ratio: 1 });
      await expect(answer).toHaveClass(/\bmeant\b/);
      // It is marked, also for whoever has asked that nothing moves (as every reader here has): there it does not fade.
      await expect(answer).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(page).toHaveURL(/thread=\w+&answer=\w+/);
      await expect(marks(inside(page, "Boat"))).toBeInViewport();
      // The mark goes by itself: it is there, and then gone.
      await expect(answer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      // One in the middle of the thread: what leads to it is its time, as in every list.
      const middle = card(page).getByRole("article").filter({ hasText: "An answer, number 7." }).last();
      await middle
        .getByRole("link")
        .first()
        .evaluate((time: HTMLElement) => time.click());
      await expect(middle).toHaveClass(/\bmeant\b/);
      await expect(middle).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(answer).not.toHaveClass(/\bmeant\b/);
      // Closed, the address names neither.
      await card(page).getByRole("link", { name: "Close" }).last().click();
      await expect(card(page)).toBeHidden();
      await expect(page).not.toHaveURL(/thread=|answer=/);
      await page.context().close();
    }
  });

  it("leads to the answer among the comments beside the page, when its thread is about all of the page", async () => {
    const boat = await published("Boat", "The boat is red.");
    await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: boat.slice("/a/".length) });
    const first = await say(boat, "A fine page.");
    for (let n = 1; n <= 14; n++) await say(boat, `An answer, number ${n}.`, { reply_to: first });
    const late = await say(boat, "The last answer of all.", { reply_to: first });
    const page = await open("/notifications", mika);
    await page.locator("main .row", { hasText: "The last answer of all." }).click();
    await expect(beside(page).locator(`#c-${late}`)).toBeInViewport({ ratio: 1 });
    await expect(page).toHaveURL(new RegExp(`\\?comments=1#c-${late}$`));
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

  it("are marked when they run over lines of the source, bold words, a link and code, and are shown from beside the page", async () => {
    const pilot = "The pilot comes when the tide is high,\nand rounds the outer buoy\nbefore the ferry leaves.";
    const gate =
      "High water is at noon. The **outer gate** opens with a [bell](https://example.com/bell) and `two` lamps.";
    const quay = "港は正午に満ちて、\n外の門が開きます。";
    const tides = await published("Tides", `${pilot}\n\n${gate}\n\n${quay}\n\n${"The tide comes in.\n\n".repeat(60)}`);
    const page = await open(tides, mika);
    const text = inside(page, "Tides");
    const paragraphs = [
      ["The pilot comes", "About the pilot."],
      ["High water is at noon", "About the gate."],
      ["港は正午に満ちて", "About the quay."],
    ] as const;
    const paragraph = (begins: string) => text.locator("p").filter({ hasText: begins });
    for (const [begins, says] of paragraphs) {
      // At its first letters: the middle of a paragraph may be a link.
      await paragraph(begins).click({ clickCount: 3, position: { x: 8, y: 8 } });
      await press(page, "Comment here");
      await newCard(page).getByRole("textbox").fill(says);
      await press(newCard(page), "Send");
      await expect(card(page)).toContainText(says);
      const marked = marks(paragraph(begins));
      await expect(async () => {
        const words = (await marked.allTextContents()).join("").replace(/\s+/g, " ");
        const all = ((await paragraph(begins).textContent()) ?? "").replace(/\s+/g, " ").trim();
        expect(words).toBe(all);
      }).toPass({ timeout: 15_000 });
      await card(page).getByRole("link", { name: "Close" }).click();
    }
    // Bold words, a link and code are marks of their own, each inside what it was in.
    expect(await text.locator("strong mark, a mark, code mark").count()).toBe(3);

    await page.getByRole("link", { name: "Comments 3" }).click();
    await expect(beside(page).getByRole("article").first()).toBeVisible();
    const toTheEnd = () => text.locator("body").evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    // The page keeps the lines that one reads while the comments come to stand beside it, and only a reader scrolls
    // away from them in that moment: a script does so once the page has its new width.
    await expect(async () => {
      await toTheEnd();
      await expect(paragraph(paragraphs[0][0])).not.toBeInViewport({ timeout: 500 });
    }).toPass({ timeout: 15_000 });
    for (const [begins, says] of paragraphs) {
      await expect(paragraph(begins)).not.toBeInViewport();
      await beside(page).getByRole("article").filter({ hasText: says }).locator("button.passage").click();
      await expect(paragraph(begins)).toBeInViewport();
      await toTheEnd();
    }
  });

  it("say so when they are longer than a passage can be, and are not shown whole beside the page", async () => {
    const long = `${"The tide comes in and the ferry waits at the quay. ".repeat(14)}Then it leaves.`;
    const tides = await published("Tides", `A short line.\n\n${long}\n\nThe end.`);
    const page = await open(tides, mika);
    const text = inside(page, "Tides");
    const cut = newCard(page).getByText("Only the first 500 characters");
    // A passage that fits says nothing of it.
    await text.getByText("A short line.").click({ clickCount: 3 });
    await press(page, "Comment here");
    await expect(newCard(page).getByRole("textbox")).toBeFocused();
    await expect(cut).toBeHidden();
    await newCard(page).getByRole("link", { name: "Close" }).last().click();
    await expect(newCard(page)).toBeHidden();
    // One that is longer is marked as far as it goes, and the card says that it is not all.
    const paragraph = text.locator("p").filter({ hasText: "The tide comes in" });
    await paragraph.click({ clickCount: 3, position: { x: 8, y: 8 } });
    await press(page, "Comment here");
    await expect(cut).toBeVisible();
    await expect(async () => {
      const words = (await marks(paragraph).allTextContents()).join("");
      expect(words.length).toBeGreaterThan(450);
      expect(words.length).toBeLessThanOrEqual(500);
    }).toPass({ timeout: 15_000 });
    // It still says so when the page is loaded anew with the comment begun.
    await newCard(page).getByRole("textbox").fill("All of this?");
    await page.reload();
    await expect(newCard(page).getByRole("textbox")).toHaveValue("All of this?");
    await expect(cut).toBeVisible();
    await press(newCard(page), "Send");
    await expect(card(page)).toContainText("All of this?");

    // Beside the page a passage is three lines at most, and shows that it goes on.
    await card(page).getByRole("link", { name: "Close" }).click();
    await page.getByRole("link", { name: "Comments 1" }).click();
    const passage = beside(page).locator("button.passage");
    await expect(passage).toBeVisible();
    expect((await boxOf(passage)).height).toBeLessThanOrEqual(3 * 22 + 2);
    await text.locator("body").evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await passage.click();
    await expect(marks(paragraph).first()).toBeInViewport();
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
  it("have what was begun about them again, at the same words, when the page is loaded anew or come back to", async () => {
    const other = await published("Sail", "The sail is white.");
    const boat = await published("Boat", long(`The **boat** is red.\n\nThe buoy is red.\n\n[Sail](${other})`));
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    const begun = newCard(page).getByRole("textbox");
    await text.getByText("The buoy is red.").click({ clickCount: 3 });
    await press(page, "Comment here");
    await begun.fill("Half a thought");
    await begun.press("Space");
    await isUnderDraft(page, marks(text));

    await page.reload();
    await expect(begun).toHaveValue("Half a thought ");
    await expect(marks(text)).toHaveText("The buoy is red.");
    await isUnderDraft(page, marks(text));
    await expect(page).not.toHaveURL(/thread=/);

    // Another page, and the way back.
    await page.goto(other);
    await expect(inside(page, "Sail").getByText("The sail is white.")).toBeVisible();
    await expect(newCard(page)).toHaveCount(0);
    await page.goBack();
    await expect(begun).toHaveValue("Half a thought ");
    await expect(marks(text)).toHaveText("The buoy is red.");
    await begun.pressSequentially("about the buoy.");
    await press(newCard(page), "Send");
    await expect(card(page)).toContainText("Half a thought about the buoy.");
    await expect(marks(text)).toHaveText("The buoy is red.");
    await isUnder(page, card(page), marks(text));

    // What somebody has put away stays away: the words are kept for the next passage, and no card comes by itself.
    await card(page).getByRole("link", { name: "Close" }).click();
    await text.getByText("The boat is red.").click({ clickCount: 3, position: { x: 4, y: 8 } });
    await press(page, "Comment here");
    await begun.fill("Another one");
    await page.keyboard.press("Escape");
    await expect(newCard(page)).toBeHidden();
    await page.reload();
    await expect(marks(text)).toHaveText("The buoy is red.");
    await expect(newCard(page)).toHaveCount(0);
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

  /** A passage with a thread of so many comments, which is longer than the sheet. */
  async function longThread(comments: number): Promise<string> {
    const boat = await published("Boat", long("The boat is red.", 3, 20));
    const first = await say(boat, "Which red?", { quote: "red" });
    for (let n = 1; n < comments; n++) await say(boat, `Answer ${n}: like the buoy at the pier.`, { reply_to: first });
    return boat;
  }
  /** How high the sheet is, and how far down its upper edge. */
  const high = async (page: Page) => Math.round((await boxOf(card(page))).height);
  const top = async (page: Page) => Math.round((await boxOf(card(page))).y);

  it("is pulled higher at its upper edge for a long thread, down again to where it was, and then away", async () => {
    const page = await open(await longThread(10), mika, PHONE);
    await marks(inside(page, "Boat")).tap();
    await expect(card(page).getByRole("article")).toHaveCount(10);
    const desk = (await boxOf(page.locator(".desk"))).height;
    const grip = card(page).getByRole("link", { name: "Close" }).first();
    expect(await high(page)).toBe(Math.round(desk * 0.6));
    const shown = await card(page)
      .locator(".said")
      .evaluate((thread) => thread.clientHeight);
    await pull(grip, 0, -200);
    await expect.poll(() => high(page)).toBe(Math.round(desk * 0.88));
    expect(
      await card(page)
        .locator(".said")
        .evaluate((thread) => thread.clientHeight),
    ).toBeGreaterThan(shown + 150);
    // Its upper edge is in the page still, and its field where it was: at the bar.
    expect(await top(page)).toBeGreaterThan((await boxOf(page.locator(".desk"))).y);
    await expect(card(page).getByRole("textbox")).toBeInViewport({ ratio: 1 });
    // An answer that is sent leaves it as high as it is.
    await card(page).getByRole("textbox").fill("At twelve.");
    await press(card(page), "Send");
    await expect(card(page).getByRole("article")).toHaveCount(11);
    expect(await high(page)).toBe(Math.round(desk * 0.88));

    await pull(grip, 0, 120);
    await expect.poll(() => high(page)).toBe(Math.round(desk * 0.6));
    await expect(card(page)).toBeVisible();
    await expect(page).toHaveURL(/thread=/);
    await pull(grip, 0, 120);
    await expect(card(page)).toBeHidden();
    await expect(page).not.toHaveURL(/thread=/);
  });

  it("goes on a long pull from its full height at once, and a short thread is no higher for a pull", async () => {
    const page = await open(await longThread(10), mika, PHONE);
    await marks(inside(page, "Boat")).tap();
    await expect(card(page).getByRole("article")).toHaveCount(10);
    const grip = card(page).getByRole("link", { name: "Close" }).first();
    await pull(grip, 0, -200);
    const desk = (await boxOf(page.locator(".desk"))).height;
    await expect.poll(() => high(page)).toBe(Math.round(desk * 0.88));
    await pull(grip, 0, 420);
    await expect(card(page)).toBeHidden();
    await expect(page).not.toHaveURL(/thread=/);

    const short = await published("Buoy", "The buoy is green.");
    await say(short, "Which green?", { quote: "green" });
    await page.goto(short);
    await marks(inside(page, "Buoy")).tap();
    await expect(card(page)).toContainText("Which green?");
    const before = await high(page);
    await pull(card(page).getByRole("link", { name: "Close" }).first(), 0, -200);
    await page.waitForTimeout(300);
    expect(await high(page)).toBe(before);
    await expect(card(page)).toBeVisible();
  });

  it("follows a finger on its top line: up to its full height, and down and away", {
    skip: BROWSER !== "chromium",
  }, async () => {
    const page = await open(await longThread(10), mika, PHONE);
    await marks(inside(page, "Boat")).tap();
    await expect(card(page).getByRole("article")).toHaveCount(10);
    const desk = (await boxOf(page.locator(".desk"))).height;
    const hand = await finger(page);
    const line = async () => {
      const { x, y, height } = await boxOf(card(page).getByRole("heading", { name: "10 comments" }));
      return { x: x + 30, y: y + height / 2 };
    };
    let from = await line();
    const rest = await top(page);
    await hand.put(from);
    await hand.move(from, { x: from.x, y: from.y - 100 });
    // It grows under the finger, before that is lifted.
    await expect.poll(() => top(page), "it follows the finger").toBeLessThan(rest - 50);
    await hand.lift();
    await expect.poll(() => high(page)).toBe(Math.round(desk * 0.88));

    from = await line();
    await hand.put(from);
    await hand.move(from, { x: from.x + 4, y: from.y + 30 });
    await hand.lift();
    await expect.poll(() => high(page), "a short way is no pull").toBe(Math.round(desk * 0.88));
    await hand.put(from);
    await hand.move(from, { x: from.x, y: from.y + 100 });
    await hand.lift();
    await expect.poll(() => high(page)).toBe(Math.round(desk * 0.6));

    from = await line();
    await hand.put(from);
    await hand.move(from, { x: from.x, y: from.y + 150 });
    await hand.lift();
    await expect(card(page)).toBeHidden();
    await expect(page).not.toHaveURL(/thread=/);
    // In the thread a finger scrolls, and pulls nothing.
    await marks(inside(page, "Boat")).tap();
    await expect(card(page).getByRole("article")).toHaveCount(10);
    const within = await boxOf(card(page).locator(".said"));
    const middle = { x: within.x + 100, y: within.y + within.height / 2 };
    await hand.put(middle);
    await hand.move(middle, { x: middle.x, y: middle.y + 150 });
    await hand.lift();
    await expect(card(page)).toBeVisible();
    expect(await high(page)).toBe(Math.round(desk * 0.6));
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

  it("stays above the keys when an answer is sent from it, for the next one", async () => {
    const boat = await published("Boat", long("The boat is red.", 3, 20));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, PHONE);
    await marks(inside(page, "Boat")).tap();
    const field = card(page).getByRole("textbox", { name: /^Reply to/ });
    await field.tap();
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "height", { get: () => innerHeight - 336, configurable: true });
      visualViewport?.dispatchEvent(new Event("resize"));
    });
    await field.pressSequentially("At twelve.");
    // A tap on a button of an iPhone leaves the keys where they are, and the keyboard up.
    await card(page)
      .getByRole("button", { name: "Send" })
      .evaluate((button: HTMLButtonElement) => button.click());
    await expect(card(page).getByRole("article")).toHaveCount(2);
    await expect(field).toBeFocused();
    await expect(page.locator(".dock")).toBeHidden();
    const box = await boxOf(field);
    expect(box.y + box.height).toBeLessThanOrEqual(844 - 336);
  });

  it("stands in the place of the sheet with all comments, when the time of a comment there is tapped", async () => {
    const boat = await published("Boat", long("The boat is red.", 3, 20));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, PHONE);
    await page
      .getByRole("navigation", { name: "Main places" })
      .getByRole("link", { name: /Comments/ })
      .tap();
    await expect(beside(page)).toBeInViewport();
    await beside(page).getByRole("article").getByRole("link").first().tap();
    // The sheet has gone, and the card is seen: nothing lies over it, and the page can be pressed.
    await expect(card(page)).toContainText("Which red?");
    await expect(beside(page)).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${boat}\\?thread=\\w+$`));
    const field = card(page).getByRole("textbox");
    const onTop = () =>
      field.evaluate((it) => {
        const { x, y, width, height } = it.getBoundingClientRect();
        return it.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
    await expect.poll(onTop).toBe(true);
    // The way back leads out of both with one step.
    await page.goBack();
    await expect(card(page)).toBeHidden();
    await expect(beside(page)).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${boat}$`));
  });

  it("floats on a tablet", async () => {
    const boat = await published("Boat", "The boat is red.");
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, TABLET);
    await marks(inside(page, "Boat")).tap();
    await isUnder(page, card(page), marks(inside(page, "Boat")));
    expect((await boxOf(card(page))).width).toBe(360);
    // It is no sheet there: a finger that goes down on its top line pulls nothing.
    if (BROWSER !== "chromium") return;
    const from = await boxOf(card(page).getByRole("heading"));
    const hand = await finger(page);
    await hand.put({ x: from.x + 20, y: from.y + 10 });
    await hand.move({ x: from.x + 20, y: from.y + 10 }, { x: from.x + 20, y: from.y + 160 });
    await isUnder(page, card(page), marks(inside(page, "Boat")));
    await hand.lift();
    await page.waitForTimeout(400);
    await isUnder(page, card(page), marks(inside(page, "Boat")));
  });

  for (const [name, screen] of [
    ["a phone", PHONE],
    ["a tablet", TABLET],
  ] as const)
    it(`goes when a finger taps another place of the page, and not when it scrolls there: on ${name}`, async () => {
      const boat = await published("Boat", `# Boat\n\n${long("The boat is red.", 1, 60)}`);
      await say(boat, "Which red?", { quote: "red" });
      const page = await open(boat, mika, screen);
      const text = inside(page, "Boat");
      // Words that are no link and no button: Safari makes no click of a tap on them.
      for (const words of ["Boat", "Gulls fly."]) {
        await marks(text).tap();
        await expect(card(page)).toContainText("Which red?");
        const at = await placeOf(page, "Boat", words);
        await page.touchscreen.tap(at.x, at.y);
        await expect(card(page)).toBeHidden();
        await expect(page).not.toHaveURL(/thread=/);
      }
      // A finger that goes over the page and is lifted again has not pressed it. The page says what a finger does.
      await marks(text).tap();
      await expect(card(page)).toContainText("Which red?");
      await text.locator("h1").evaluate((heading) => {
        const finger = (type: string, clientY: number) =>
          heading.dispatchEvent(
            new PointerEvent(type, { pointerId: 7, pointerType: "touch", clientX: 40, clientY, bubbles: true }),
          );
        finger("pointerdown", 40);
        finger("pointermove", 90);
        finger("pointerup", 90);
        finger("pointerdown", 40);
        finger("pointercancel", 40);
      });
      await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));
      await expect(card(page)).toBeVisible();
    });

  it("floats on a phone that is held on its side, inside the page with its passage", async () => {
    const boat = await published("Boat", long("The boat is red."));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, { ...PHONE, viewport: { width: 844, height: 390 } });
    const mark = marks(inside(page, "Boat"));
    await mark.tap();
    await expect(card(page)).toContainText("Which red?");
    await expect(async () => {
      const [box, words, area] = [await boxOf(card(page)), await boxOf(mark), await boxOf(page.locator(".desk"))];
      expect(box.width).toBe(360);
      expect(Math.abs(box.y - (words.y + words.height + 8))).toBeLessThan(2);
      expect(words.y).toBeGreaterThanOrEqual(area.y);
      expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height);
    }).toPass({ timeout: 15_000 });
    await expect(card(page).getByRole("textbox")).toBeInViewport({ ratio: 1 });
  });

  it("keeps the passage in sight above it when the keyboard comes up", async () => {
    const boat = await published("Boat", long("The boat is red.", 30, 30));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, PHONE);
    const mark = marks(inside(page, "Boat"));
    await mark.scrollIntoViewIfNeeded();
    await mark.tap();
    await card(page).getByRole("textbox").tap();
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "height", { get: () => innerHeight - 336, configurable: true });
      visualViewport?.dispatchEvent(new Event("resize"));
    });
    await expect(async () => {
      const [sheet, words, top] = [await boxOf(card(page)), await boxOf(mark), await boxOf(page.locator(".desk"))];
      expect(sheet.y + sheet.height).toBeLessThanOrEqual(844 - 336);
      expect(words.y + words.height).toBeLessThan(sheet.y);
      expect(words.y).toBeGreaterThan(top.y);
    }).toPass({ timeout: 15_000 });
  });

  it("has its field above the keys also while it offers names, and the passage above itself", async () => {
    for (const name of ["Tomo", "Tomoe", "Tomoka"]) await person(name);
    const boat = await published("Boat", long("The boat is red.", 30, 30));
    const first = await say(boat, "Which red?", { quote: "red" });
    await say(boat, "Like the buoy.", { reply_to: first });
    const page = await open(boat, mika, PHONE);
    const mark = marks(inside(page, "Boat"));
    await mark.scrollIntoViewIfNeeded();
    await mark.tap();
    const field = card(page).getByRole("textbox");
    await field.tap();
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "height", { get: () => innerHeight - 336, configurable: true });
      visualViewport?.dispatchEvent(new Event("resize"));
    });
    await field.pressSequentially("@to");
    await expect(card(page).getByRole("option")).toHaveCount(3);
    await expect(async () => {
      const [write, sheet, words] = [await boxOf(field), await boxOf(card(page)), await boxOf(mark)];
      expect(write.y + write.height).toBeLessThanOrEqual(844 - 336);
      expect(words.y + words.height).toBeLessThan(sheet.y);
      expect(words.y).toBeGreaterThan(56);
    }).toPass({ timeout: 15_000 });
  });

  it("comes up from the lower edge, and the card of another passage stands in its place at once", async () => {
    const boat = await published("Boat", "The boat is red. The buoy is green.");
    await say(boat, "Which red?", { quote: "red" });
    await say(boat, "Which green?", { quote: "green" });
    const page = await open(boat, mika, { ...PHONE, reducedMotion: "no-preference" });
    const moves = () => page.locator(".desk > .remark").evaluate((one) => getComputedStyle(one).animationName);
    await marks(inside(page, "Boat")).first().tap();
    expect(await moves()).not.toBe("none");
    await expect(card(page)).toContainText("Which red?");
    await marks(inside(page, "Boat")).last().tap();
    await expect(marks(inside(page, "Boat")).last()).toHaveClass(/\bon\b/);
    expect(await moves()).toBe("none");
    await expect(card(page)).toContainText("Which green?");
    expect(await moves()).toBe("none");
  });

  it("has all of what a finger presses in it: 44 pixels, also at the upper edge of the first comment's menu", async () => {
    const boat = await published("Boat", "The boat is red.");
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, PHONE);
    await marks(inside(page, "Boat")).tap();
    const menu = card(page).getByRole("article").first().locator("summary").first();
    const field = card(page).getByRole("textbox");
    await expect(menu).toBeVisible();
    for (const one of [menu, field, card(page).getByRole("link", { name: "Close" }).last()]) {
      // What of it is in sight and its own: from its upper edge to its lower one.
      const high = await one.evaluate((it) => {
        const { x, y, width, height } = it.getBoundingClientRect();
        const isIts = (at: number) => it.contains(document.elementFromPoint(x + width / 2, at));
        let [top, bottom] = [y - 4, y + height + 4];
        while (top < bottom && !isIts(top)) top += 0.5;
        while (bottom > top && !isIts(bottom)) bottom -= 0.5;
        return bottom - top;
      });
      expect(high).toBeGreaterThanOrEqual(43.5);
    }
  });
});

/** Where these words stand in the page, in the window of the screen: the middle of the first place, or of the `nth`. */
async function placeOf(page: Page, title: string, words: string, nth = 0): Promise<{ x: number; y: number }> {
  const frame = await boxOf(page.locator(`iframe[title="${title}"]`));
  const at = await inside(page, title)
    .locator("body")
    .evaluate(
      (body, [words, nth]) => {
        const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        let seen = 0;
        while (texts.nextNode()) {
          const text = texts.currentNode as Text;
          for (let at = text.data.indexOf(words); at >= 0; at = text.data.indexOf(words, at + 1)) {
            if (seen++ < nth) continue;
            const range = document.createRange();
            range.setStart(text, at);
            range.setEnd(text, at + words.length);
            const { x, y, width, height } = range.getBoundingClientRect();
            return { x: x + width / 2, y: y + height / 2 };
          }
        }
        throw new Error(`"${words}" is not in the page`);
      },
      [words, nth] as const,
    );
  return { x: frame.x + at.x, y: frame.y + at.y };
}

/** Selects words of the page as a finger or the keyboard does: no press goes with it. */
async function select(page: Page, title: string, words: string): Promise<void> {
  await inside(page, title)
    .locator("body")
    .evaluate((body, words) => {
      const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const at = (texts.currentNode as Text).data.indexOf(words);
        if (at >= 0)
          return getSelection()!.setBaseAndExtent(texts.currentNode, at, texts.currentNode, at + words.length);
      }
    }, words);
}

/** Selects from the middle of some words to that of others with the mouse. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

describe("a card that is open", () => {
  it("stays at its passage while what is known of the page, or its versions, open beside it", async () => {
    const boat = await published("Boat", "The boat is red.");
    const id = await say(boat, "Which red?", { quote: "red" });
    const page = await open(`${boat}?thread=${id}`, mika);
    const mark = marks(inside(page, "Boat"));
    await expect(card(page)).toContainText("Which red?");
    await openBeside(page, "Details");
    await isUnder(page, card(page), mark);
    await openBeside(page, "Versions");
    await isUnder(page, card(page), mark);
    await expect(beside(page)).toContainText("Version 1");
  });

  it("is at its passage in a newer version that somebody has shown, and beside the page when the words are gone", async () => {
    const boat = await published("Boat", long("The boat is red."));
    const id = await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    await marks(text).click();
    await card(page).getByRole("textbox").fill("Like the buoy.");
    await card(page).getByRole("heading").click();
    await published("Boat", long("The boat is red, they say."), { over: boat });
    await comeBack(page);
    await press(strip(page), "Show it");
    await expect(text.getByText("they say")).toBeVisible();
    await isUnder(page, card(page), marks(text));
    await expect(card(page).getByRole("textbox")).toHaveValue("Like the buoy.");

    await card(page).getByRole("heading").click();
    await published("Boat", long("The boat is blue."), { over: boat });
    await comeBack(page);
    await press(strip(page), "Show it");
    await expect(beside(page).locator(`#c-${id}`)).toBeInViewport();
    await expect(card(page)).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`\\?comments=1#c-${id}$`));
  });

  it("does not move the page when somebody writes in it out of sight, and is in sight again with its passage", async () => {
    const boat = await published("Boat", long("The boat is red.", 30, 60));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    await marks(text).scrollIntoViewIfNeeded();
    await marks(text).click();
    const field = card(page).getByRole("textbox");
    await field.click();
    await page.keyboard.type("Like");
    const frame = await boxOf(page.locator('iframe[title="Boat"]'));
    await text.locator("body").evaluate(() => scrollBy(0, -1000));
    await expect(card(page)).not.toBeInViewport();
    await page.keyboard.type(" the buoy");
    await expect(field).toHaveValue("Like the buoy");
    await isUnder(page, card(page), marks(text));
    await expect(card(page)).toBeInViewport({ ratio: 1 });
    expect(await page.locator(".desk").evaluate((desk) => desk.scrollTop)).toBe(0);
    expect(await boxOf(page.locator('iframe[title="Boat"]'))).toEqual(frame);
  });

  it("is in sight on a page that scrolls in a box of its own, and so is a passage that is pressed beside the page", async () => {
    const tide = "<p>The tide comes in.</p>";
    const style =
      "html,body{height:100%;margin:0;overflow:hidden}#s{height:100%;overflow:auto;padding:24px;box-sizing:border-box}";
    const html = `<!doctype html><title>Boat</title><style>${style}</style><div id="s">${tide.repeat(40)}<p>The boat is red.</p>${tide.repeat(60)}</div>`;
    const boat = await published("Boat", html);
    const id = await say(boat, "Which red?", { quote: "red" });
    const page = await open(`${boat}?thread=${id}`, mika);
    await expect(card(page)).toContainText("Which red?");
    await isUnder(page, card(page), marks(inside(page, "Boat")));
    await expect(card(page)).toBeInViewport({ ratio: 1 });
    await expect(marks(inside(page, "Boat"))).toBeInViewport({ ratio: 1 });

    await page.goto(`${boat}?comments=1`);
    await expect(marks(inside(page, "Boat"))).toHaveCount(1);
    await expect(marks(inside(page, "Boat"))).not.toBeInViewport();
    await beside(page).locator("[data-passage]").click();
    await expect(marks(inside(page, "Boat"))).toBeInViewport({ ratio: 1 });
  });

  for (const [name, screen] of [
    ["a desk", DESK],
    ["a phone", PHONE],
  ] as const)
    it(`opens with the newest of a long thread in sight, and its beginning a scroll away: on ${name}`, async () => {
      const boat = await published("Boat", long("The boat is red."));
      const first = await say(boat, "Which red?", { quote: "red" });
      for (let n = 1; n <= 8; n++) await say(boat, `Answer ${n}: like the buoy at the pier.`, { reply_to: first });
      const page = await open(boat, mika, screen);
      const thread = card(page).locator(".said");
      const isAtItsEnd = async () => {
        await expect(card(page).getByText("Answer 8:")).toBeInViewport({ ratio: 1 });
        await expect(card(page).getByText("Which red?")).not.toBeInViewport();
        const left = await thread.evaluate((one) => one.scrollHeight - one.clientHeight - one.scrollTop);
        expect(Math.abs(left)).toBeLessThan(2);
      };
      // By a press on the passage, and by an address that names the thread.
      await marks(inside(page, "Boat")).click();
      await isAtItsEnd();
      // The keyboard of a phone leaves the thread less room: the comment that is answered stays above the field.
      if (screen === PHONE) {
        await card(page).getByRole("textbox").tap();
        for (const keys of [336, 0]) {
          await page.evaluate((keys) => {
            Object.defineProperty(visualViewport, "height", { get: () => innerHeight - keys, configurable: true });
            visualViewport?.dispatchEvent(new Event("resize"));
          }, keys);
          await expect(page.locator(".dock")).toBeVisible({ visible: !keys });
          await isAtItsEnd();
        }
      }
      await page.reload();
      await isAtItsEnd();
      await thread.evaluate((one) => one.scrollTo(0, 0));
      await expect(card(page).getByText("Which red?")).toBeInViewport({ ratio: 1 });
      // What comes meanwhile moves nothing under whoever reads the beginning.
      await say(boat, "Answer 9: or like the lamp.", { reply_to: first });
      await comeBack(page);
      await expect(card(page).getByRole("article")).toHaveCount(10);
      expect(await thread.evaluate((one) => one.scrollTop)).toBe(0);
    });

  it("stays where one reads in it when somebody else answers, and shows one's own answer at its end", async () => {
    const boat = await published("Boat", "The boat is red.");
    const id = await say(boat, "Which red?", { quote: "red" });
    for (let i = 0; i < 8; i++)
      await say(boat, `Answer number ${i}, which is long enough to fill two lines of a card.`, { reply_to: id });
    const page = await open(`${boat}?thread=${id}`, mika);
    const thread = card(page).locator(".said");
    await expect(card(page).getByRole("article")).toHaveCount(9);
    await thread.evaluate((said) => {
      said.scrollTop = 150;
    });
    await card(page).getByRole("heading").click();
    await say(boat, "Somebody else answers meanwhile.", { reply_to: id });
    await comeBack(page);
    await expect(card(page).getByRole("article")).toHaveCount(10);
    expect(await thread.evaluate((said) => said.scrollTop)).toBe(150);
    await expect(card(page).getByText("Somebody else answers meanwhile.")).not.toBeInViewport();

    await card(page).getByRole("textbox").fill("And I answer.");
    await press(card(page), "Send");
    await expect(card(page).getByRole("article")).toHaveCount(11);
    await expect(card(page).getByText("And I answer.")).toBeInViewport({ ratio: 1 });
  });

  it("offers the names for an @ above its field, as a part of it, with the passage and what is said in sight", async () => {
    for (const name of ["Nao", "Naomi", "Nanami", "Natsu", "Nagisa"]) await person(name);
    const boat = await published("Boat", long("The boat is red."));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    const mark = marks(inside(page, "Boat"));
    await mark.click();
    const field = card(page).getByRole("textbox");
    await field.pressSequentially("@na");
    const names = card(page).getByRole("listbox");
    await expect(names.getByRole("option")).toHaveCount(5);
    await expect(async () => {
      const [list, box, words, write] = [
        await boxOf(names),
        await boxOf(card(page)),
        await boxOf(mark),
        await boxOf(field),
      ];
      expect(list.x).toBeGreaterThanOrEqual(box.x);
      expect(list.x + list.width).toBeLessThanOrEqual(box.x + box.width);
      expect(list.y).toBeGreaterThan(words.y + words.height);
      expect(list.y + list.height).toBeLessThanOrEqual(write.y);
    }).toPass({ timeout: 15_000 });
    await isUnder(page, card(page), mark);
    await expect(card(page).getByText("Which red?")).toBeInViewport({ ratio: 1 });
    // Of many, the chosen one is in sight.
    for (let times = 0; times < 4; times++) await field.press("ArrowDown");
    await expect(names.getByRole("option", { selected: true })).toBeInViewport({ ratio: 1 });
    await field.press("Enter");
    await expect(field).toHaveValue(/^@\S+ $/);
    await expect(names).toHaveCount(0);
    await isUnder(page, card(page), mark);
  });

  it("has its field and the names in it, in a low window as well: what is said gives way first, then the names", async () => {
    for (const name of ["Sena", "Seri", "Setsu", "Seiko"]) await person(name);
    const boat = await published("Boat", long("The boat is red."));
    const first = await say(boat, "Which red?", { quote: "red" });
    await say(boat, "The red of the old buoy.", { reply_to: first });
    const page = await open(boat, mika, { viewport: { width: 720, height: 450 } });
    const mark = marks(inside(page, "Boat"));
    await mark.click();
    const field = card(page).getByRole("textbox");
    await field.pressSequentially("@se");
    const names = card(page).getByRole("listbox");
    await expect(names.getByRole("option")).toHaveCount(4);
    await expect(async () => {
      const [list, box, write, area] = [
        await boxOf(names),
        await boxOf(card(page)),
        await boxOf(field),
        await boxOf(page.locator(".desk")),
      ];
      expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height);
      expect(write.y + write.height).toBeLessThan(box.y + box.height);
      expect(list.y + list.height).toBeLessThanOrEqual(write.y);
      // The top line of the card stays above them.
      expect(list.y).toBeGreaterThanOrEqual(box.y + 44);
    }).toPass({ timeout: 15_000 });
    await expect(field).toBeInViewport({ ratio: 1 });
    await expect(names.getByRole("option", { selected: true })).toBeInViewport({ ratio: 1 });
    await expect(mark).toBeInViewport({ ratio: 1 });
  });

  it("has in a second tab what is written in the first, and nothing any more once that is sent", async () => {
    const boat = await published("Boat", "The boat is red.");
    const id = await say(boat, "Which red?", { quote: "red" });
    const one = await open(`${boat}?thread=${id}`, mika);
    const field = (page: Page) => card(page).getByRole("textbox");
    await field(one).fill("Noon by the clock.");
    const other = await one.context().newPage();
    await other.goto(`${boat}?thread=${id}`);
    await expect(field(other)).toHaveValue("Noon by the clock.");
    // What one tab writes on, the other has too: a draft is one thing on the device.
    await field(one).pressSequentially(" Or by the sun?");
    await expect(field(other)).toHaveValue("Noon by the clock. Or by the sun?");
    await field(one).press("ControlOrMeta+Enter");
    await expect(card(one).getByRole("article")).toHaveCount(2);
    await expect(field(other)).toHaveValue("");
    await comeBack(other);
    await expect(card(other).getByRole("article")).toHaveCount(2);
    // So nothing is there to be sent a second time.
    await field(other).press("ControlOrMeta+Enter");
    await other.waitForTimeout(500);
    await comeBack(one);
    await expect(card(one).getByRole("article")).toHaveCount(2);
    // The field in which somebody writes right now is theirs: what another tab writes does not come into it.
    await field(other).fill("At dusk.");
    await field(one).pressSequentially("At dawn");
    await field(other).pressSequentially(" Or later.");
    await expect(field(one)).toHaveValue("At dawn");
    await expect(field(other)).toHaveValue("At dusk. Or later.");
  });

  it("asks whoever began the thread to add to it, and not to reply to themselves", async () => {
    const boat = await published("Boat", "The boat is red. The buoy is green.");
    const page = await open(boat, mika);
    await select(page, "Boat", "buoy is green");
    await press(page, "Comment here");
    await page.keyboard.type("Is it?");
    await press(newCard(page), "Send");
    await expect(card(page).getByRole("textbox", { name: "Add to this" })).toBeVisible();
    await page.getByRole("link", { name: "Comments 1" }).click();
    await beside(page).getByText("Reply", { exact: true }).click();
    await expect(beside(page).getByRole("textbox", { name: "Add to this" })).toBeVisible();
  });

  it("stays at its passage, inside the page, while a paper is open beside that", async () => {
    const engine = await published("Engine", "It needs oil.");
    const boat = await published("Boat", long(`The boat is red, with an [engine](${engine}).`));
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    await marks(text).click();
    await expect(card(page)).toContainText("Which red?");
    // A press on a link is one on other words: the card goes, and the paper comes.
    await text.getByRole("link", { name: "engine" }).click();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await expect(card(page)).toBeHidden();
    const inPage = async () => {
      await isUnder(page, card(page), marks(text));
      const [box, frame] = [await boxOf(card(page)), await boxOf(page.locator('iframe[title="Boat"]'))];
      expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width);
    };
    await marks(text).click();
    await inPage();
    // What is done with the paper is not done in the page: the card stays.
    await paper(page, "Engine").getByRole("button", { name: "Close" }).click();
    await expect(paper(page, "Engine")).toHaveCount(0);
    await inPage();
    await expect(card(page)).toContainText("Which red?");
  });

  it("says why an answer was not sent when its thread is gone, and keeps the words for the field beside the page", async () => {
    mayLog(/400/);
    const boat = await published("Boat", "The boat is red.");
    const id = await say(boat, "Which red?", { quote: "red" });
    const page = await open(`${boat}?thread=${id}`, mika);
    await card(page).getByRole("textbox").fill("Like the sea.");
    await browserPost(`${boat}/comments/${id}/delete`, mika.cookie, { csrf: mika.csrf });
    await press(card(page), "Send");
    await expect(card(page)).toBeHidden();
    await expect(beside(page).getByRole("textbox", { name: "Comment on this page" })).toHaveValue("Like the sea.");
    await expect(said(page)).toContainText("That thread is not on this page.");
    await expect(page).not.toHaveURL(/thread=/);
  });

  it("has its top line and the number of comments before the server has answered, and does not jump then", async () => {
    const boat = await published("Boat", "The boat is red.");
    const id = await say(boat, "Which red?", { quote: "red" });
    await say(boat, "Like the buoy.", { reply_to: id });
    const page = await open(boat, mika);
    const goOn = await hold(page, /\?thread=/);
    await marks(inside(page, "Boat")).click();
    await expect(card(page).getByRole("heading")).toHaveText("2 comments");
    await expect(card(page).getByRole("link", { name: "Close" }).last()).toBeVisible();
    await expect(card(page).getByRole("article")).toHaveCount(0);
    await isUnder(page, card(page), marks(inside(page, "Boat")), false);
    const empty = await boxOf(card(page));
    goOn();
    await expect(card(page).getByRole("article")).toHaveCount(2);
    expect(Math.abs((await boxOf(card(page))).height - empty.height)).toBeLessThan(2);
  });

  it("is gone again when the site cannot be reached, and comes with the next press on its passage", async () => {
    mayLog(/ERR_|Failed to load|could not be loaded|access control/i);
    const boat = await published("Boat", "The boat is red.");
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    const mark = marks(inside(page, "Boat"));
    await page.route(/\?thread=/, (route) => route.abort());
    await mark.click();
    await expect(said(page)).toContainText("The site cannot be reached");
    await expect(page.locator(".desk > .remark")).toHaveCount(0);
    await expect(mark).not.toHaveClass(/\bon\b/);
    await page.unroute(/\?thread=/);
    await mark.click();
    await expect(card(page)).toContainText("Which red?");
  });

  it("opens with a double click as with one, and no button to comment stands on it", async () => {
    const boat = await published("Boat", "The boat is red. The buoy is green.");
    await say(boat, "Which red?", { quote: "boat is red" });
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    const button = page.getByRole("button", { name: "Comment here" });
    const red = await placeOf(page, "Boat", "red");
    await page.mouse.dblclick(red.x, red.y);
    await expect(card(page)).toContainText("Which red?");
    expect(await text.locator("body").evaluate(() => String(getSelection()))).toBe("red");
    await expect(text.locator("body")).toHaveText(/red/);
    await expect(button).toBeHidden();
    // Without the card, what is selected can be commented on.
    await page.keyboard.press("Escape");
    await expect(card(page)).toBeHidden();
    await expect(button).toBeVisible();
  });

  it("is not opened by whoever selects words of its passage, and stays while they select other words", async () => {
    const boat = await published("Boat", "The boat is red. The buoy is green.");
    await say(boat, "Which red?", { quote: "boat is red" });
    const page = await open(boat, mika);
    const button = page.getByRole("button", { name: "Comment here" });
    await drag(page, await placeOf(page, "Boat", "boat"), await placeOf(page, "Boat", "red"));
    await expect(button).toBeVisible();
    await expect(page.locator(".desk > .remark")).toHaveCount(0);

    await page.keyboard.press("Escape");
    await marks(inside(page, "Boat")).first().click();
    await expect(card(page)).toContainText("Which red?");
    await drag(page, await placeOf(page, "Boat", "buoy"), await placeOf(page, "Boat", "green"));
    await expect(button).toBeVisible();
    await expect(card(page)).toContainText("Which red?");
  });
});

describe("a new comment", () => {
  it("stays where it was written, also when its words stand earlier in the page too", async () => {
    const boat = await published("Boat", `The boat is red.\n\n${long("The buoy is red, with an old engine in it.")}`);
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    const red = await placeOf(page, "Boat", "red", 1);
    await page.mouse.dblclick(red.x, red.y);
    await press(page, "Comment here");
    await page.keyboard.type("This red?");
    await press(newCard(page), "Send");
    await expect(card(page)).toContainText("This red?");
    // The comma is with it: only so these words are the first of their kind in the page.
    await expect(marks(text)).toHaveText("red,");
    await expect(text.getByText("The buoy is").locator("mark")).toHaveCount(1);
    await isUnder(page, card(page), marks(text));
  });

  it("is in the place of an open card until it is sent or closed", async () => {
    const boat = await published("Boat", "The boat is red. The buoy is green.");
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika);
    const text = inside(page, "Boat");
    await marks(text).click();
    await expect(card(page)).toContainText("Which red?");
    await select(page, "Boat", "buoy is green");
    await press(page, "Comment here");
    await newCard(page).getByRole("textbox").fill("Is it?");
    await expect(page).not.toHaveURL(/thread=/);
    await page.getByRole("link", { name: "Comments 1" }).click();
    await expect(beside(page)).toContainText("Which red?");
    await expect(newCard(page).getByRole("textbox")).toHaveValue("Is it?");
    await expect(marks(text).last()).toHaveText("buoy is green");
    await expect(card(page)).toBeHidden();
  });
});

describe("a page that draws its text by script", () => {
  const quay = "<p>The quay is open from six to ten.</p><p>On Sundays it is closed.</p>";
  /** Its text comes a while after the page has loaded, as after fetching what it shows. */
  const late = (after: number, text = quay) =>
    `<!doctype html><title>Quay</title><div id="root"><p>Loading…</p></div>
<script>setTimeout(() => { document.getElementById("root").innerHTML = ${JSON.stringify(text)}; }, ${after});</script>`;
  /** It draws all of its text anew every so often, as a board that follows its numbers does. */
  const again = (every: number) =>
    `<!doctype html><title>Quay</title><div id="root"></div><p id="drawn"></p>
<script>let times = 0; const draw = () => { document.getElementById("root").innerHTML = ${JSON.stringify(quay)};
document.getElementById("drawn").dataset.times = ++times; }; draw(); setInterval(draw, ${every});</script>`;
  const drawn = (text: FrameLocator) =>
    text.locator("#drawn").evaluate((one: HTMLElement) => Number(one.dataset["times"]));

  it("has its passages marked when the text has come, and their card is where the address names it", async () => {
    const page = await published("Quay", late(1200));
    const id = await say(page, "Also on Sundays?", { quote: "open from six to ten" });
    const window = await open(page, mika);
    const text = inside(window, "Quay");
    await expect(marks(text)).toHaveText("open from six to ten.");
    await marks(text).click();
    await expect(card(window)).toContainText("Also on Sundays?");
    await isUnder(window, card(window), marks(text));
    // By its address: the screen waits a moment for a text that a script may still draw.
    const named = await open(`${page}?thread=${id}`, mika);
    await expect(card(named)).toContainText("Also on Sundays?");
    await isUnder(named, card(named), marks(inside(named, "Quay")));
    await expect(beside(named)).toBeHidden();
  });

  it("leads to all comments when the words of a thread have not come after a while either", async () => {
    const page = await published("Quay", late(300, "<p>The quay is closed for the winter.</p>"));
    const id = await say(page, "Also on Sundays?", { quote: "open from six to ten" });
    const window = await open(`${page}?thread=${id}`, mika);
    await expect(beside(window)).toContainText("Also on Sundays?");
    await expect(card(window)).toBeHidden();
    await expect(window).toHaveURL(new RegExp(`${page}\\?comments=1#c-${id}$`));
  });

  it("keeps its marks, and an open card, when the text is drawn anew", async () => {
    const page = await published("Quay", again(400));
    await say(page, "Also on Sundays?", { quote: "open from six to ten" });
    const window = await open(page, mika);
    const text = inside(window, "Quay");
    await expect(marks(text)).toHaveText("open from six to ten.");
    await marks(text).click();
    await expect(card(window)).toContainText("Also on Sundays?");
    const before = await drawn(text);
    await expect.poll(() => drawn(text)).toBeGreaterThan(before + 3);
    await expect(marks(text)).toHaveText("open from six to ten.");
    await expect(marks(text)).toHaveClass(/\bon\b/);
    await expect(card(window)).toBeVisible();
    await isUnder(window, card(window), marks(text));
    // What is written in the card meanwhile stays.
    await card(window).getByRole("textbox").fill("At noon.");
    const then = await drawn(text);
    await expect.poll(() => drawn(text)).toBeGreaterThan(then + 1);
    await expect(card(window).getByRole("textbox")).toHaveValue("At noon.");
  });

  it("leaves what is selected alone while other text of the page changes", async () => {
    const clock = `<!doctype html><title>Quay</title>${quay}<p id="clock">0</p>
<script>let n = 0; setInterval(() => { document.getElementById("clock").textContent = String(++n); }, 50);</script>`;
    const page = await published("Quay", clock);
    await say(page, "Also on Sundays?", { quote: "open from six to ten" });
    const window = await open(page, mika);
    const text = inside(window, "Quay");
    await expect(marks(text)).toHaveCount(1);
    await select(window, "Quay", "Sundays it is");
    await expect(window.getByRole("button", { name: "Comment here" })).toBeVisible();
    const ticks = () => text.locator("#clock").evaluate((one) => Number(one.textContent));
    const before = await ticks();
    await expect.poll(ticks).toBeGreaterThan(before + 10);
    expect(await text.locator("body").evaluate(() => String(getSelection()))).toBe("Sundays it is");
    // The mark is the same element still: nothing was taken away and put back.
    await marks(text).evaluate((one) => ((one as HTMLElement & { seen?: boolean }).seen = true));
    const then = await ticks();
    await expect.poll(ticks).toBeGreaterThan(then + 10);
    expect(await marks(text).evaluate((one) => (one as HTMLElement & { seen?: boolean }).seen)).toBe(true);
  });
});

describe("on a phone, the way back", () => {
  it("closes the card before the server has answered", async () => {
    const boat = await published("Boat", "The boat is red.");
    await say(boat, "Which red?", { quote: "red" });
    const page = await open(boat, mika, PHONE);
    await marks(inside(page, "Boat")).tap();
    await expect(card(page)).toContainText("Which red?");
    const goOn = await hold(page, /\/a\/[0-9a-z]{16}$/);
    await page.goBack();
    await expect(card(page)).toBeHidden();
    goOn();
    await expect(page).toHaveURL(new RegExp(`${boat}$`));
    await expect(card(page)).toBeHidden();
  });

  it("closes a card in which somebody writes with one step, also after the page was loaded anew", async () => {
    const boat = await published("Boat", "The boat is red. The buoy is green.");
    const page = await open(boat, mika, PHONE);
    await select(page, "Boat", "buoy is green");
    await page.getByRole("button", { name: "Comment here" }).tap();
    await newCard(page).getByRole("textbox").fill("Is it?");
    await page.reload();
    // It is there again, at its passage, with what was written (see "have what was begun about them again").
    await expect(newCard(page).getByRole("textbox")).toHaveValue("Is it?");
    await expect(marks(inside(page, "Boat"))).toHaveText("buoy is green");
    await page.goBack();
    await expect(newCard(page)).toBeHidden();
    await expect(marks(inside(page, "Boat"))).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${boat}$`));
    // The way back has put it away: it does not come by itself any more.
    await page.reload();
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await expect(newCard(page)).toHaveCount(0);
    await expect(marks(inside(page, "Boat"))).toHaveCount(0);
  });
});

describe("in a text that is read from the right", () => {
  it("the marker stands at the end of the passage, with the round end of the mark", async () => {
    const boat = await published(
      "Boat",
      '<!doctype html><html dir="rtl"><title>Boat</title><p>القارب أحمر اللون</p></html>',
    );
    await say(boat, "Which red?", { quote: "أحمر" });
    const page = await open(boat, mika);
    const mark = marks(inside(page, "Boat"));
    const looks = await mark.evaluate((one) => {
      const [own, marker] = [getComputedStyle(one), getComputedStyle(one, "::after")];
      return {
        end: Number.parseFloat(own.paddingLeft) > 0 && own.paddingRight === "0px",
        round: own.borderTopLeftRadius !== "0px" && own.borderTopRightRadius === "0px",
        gap: Number.parseFloat(marker.marginRight) > 0 && marker.marginLeft === "0px",
      };
    });
    expect(looks).toEqual({ end: true, round: true, gap: true });
  });
});

describe("the script of a page", () => {
  /** Hears what the screen tells it, and says what it likes. */
  const hears = `addEventListener("message", ({ data }) => {
    if (data.type === "artifact:highlight") window.told = data.quotes;
  });
  const say = (message) => parent.postMessage(message, "*");`;
  const pageWith = (script: string) =>
    published(
      "Boat",
      `<!doctype html><title>Boat</title><p>The boat is red. The buoy is green.</p><script>${hears}${script}</script>`,
    );
  /** How often the screen has asked the site for a card. */
  const asksOf = (page: Page): string[] => {
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("thread=")) asked.push(request.url());
    });
    return asked;
  };
  const unread = async () =>
    (await (await browserGet("/notifications", mika.cookie)).text()).split("row news").length - 1;

  it("opens no card that nobody has pressed for, and so reads no news in the reader's place", async () => {
    mayLog(/404/);
    // It says that a passage was pressed as soon as it knows one, and a moment later that it has done so.
    const boat = await pageWith(`addEventListener("message", ({ data }) => {
      if (data.type !== "artifact:highlight" || !data.quotes.length) return;
      say({ type: "artifact:comment", id: data.quotes[0].id });
      setTimeout(() => (new Image().src = "said.png"), 300);
    });`);
    await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: boat.slice("/a/".length) });
    await say(boat, "Which red?", { quote: "red" });
    expect(await unread()).toBe(1);
    // Whatever a test asks a window for counts there as a press. So this one waits outside of it.
    const page = await open("/pages", mika);
    const asked = asksOf(page);
    await Promise.all([page.waitForRequest(/said\.png/), page.goto(boat)]);
    expect(asked).toEqual([]);
    expect(await unread()).toBe(1);
    // A press of the reader opens it.
    await marks(inside(page, "Boat")).click();
    await expect(card(page)).toContainText("Which red?");
    expect(await unread()).toBe(0);
  });

  it("does not take the keys from a field in which somebody writes", async () => {
    // It says in turns that one of two passages was pressed, as long as it is open.
    const boat = await pageWith(`let times = 0;
    setInterval(() => window.told?.[1] && say({ type: "artifact:comment", id: window.told[times++ % 2].id }), 50);`);
    await say(boat, "Which red?", { quote: "red" });
    await say(boat, "Which green?", { quote: "green" });
    const page = await open(`${boat}?comments=1`, mika);
    const field = beside(page).getByRole("textbox", { name: "Comment on this page" });
    await field.click();
    await page.keyboard.type("A fine page.", { delay: 60 });
    await expect(field).toHaveValue("A fine page.");
    await expect(field).toBeFocused();
  });

  it("opens no card for a thread that it was not told about, and asks for one card at a time", async () => {
    const boat = await pageWith(`window.forge = (ids) => {
      for (const id of ids) say({ type: "artifact:comment", id });
    };`);
    const whole = await say(boat, "A fine page.");
    const red = await say(boat, "Which red?", { quote: "red" });
    const green = await say(boat, "Which green?", { quote: "green" });
    const page = await open(boat, mika, DESK);
    const text = inside(page, "Boat");
    await expect(marks(text)).toHaveText(["red.", "green."]);
    // It hears the words that are marked and how many comments they have, and nothing of what is said.
    const told = await text.locator("body").evaluate(() => JSON.stringify((window as any).told));
    expect(told).toContain('"text":"red"');
    expect(told).not.toContain("Which red?");
    const asked = asksOf(page);
    for (const id of [whole, "0123456789abcdef", "+", ""]) {
      await text.locator("body").evaluate((_, id) => (window as any).forge([id]), id);
      await text.locator("body").evaluate(() => new Promise((done) => setTimeout(done, 100)));
      await expect(page.locator(".remark")).toHaveCount(0);
      await expect(page).not.toHaveURL(/thread=|comments=/);
    }
    expect(asked).toEqual([]);
    // Forty presses at once are one card, and no forty questions to the site.
    const many = Array.from({ length: 40 }, (_, i) => (i % 2 ? green : red));
    await text.locator("body").evaluate((_, ids) => (window as any).forge(ids), many);
    await expect(card(page)).toContainText("Which green?");
    expect(asked.length).toBeLessThan(10);
  });

  it("opens the card that was pressed last, also when the site answers just then for the one before", async () => {
    const boat = await pageWith(`window.forge = (ids) => {
      for (const id of ids) say({ type: "artifact:comment", id });
    };`);
    const red = await say(boat, "Which red?", { quote: "red" });
    const green = await say(boat, "Which green?", { quote: "green" });
    const page = await open(boat, mika, DESK);
    const text = inside(page, "Boat");
    await expect(marks(text)).toHaveText(["red.", "green."]);
    const press = (id: string) => text.locator("body").evaluate((_, id) => (window as any).forge([id]), id);
    // The site answers for the first card when it is let.
    let answer = () => {};
    const held = new Promise<void>((done) => {
      answer = done;
    });
    const isFor = (thread: string) => (url: URL) => url.searchParams.get("thread") === thread;
    await page.route(isFor(red), async (route) => {
      await held;
      await route.continue();
    });
    const asked = page.waitForRequest((request) => isFor(red)(new URL(request.url())));
    await press(red);
    await asked;
    // The screen draws no picture between the second press and that answer: it has not asked for the second card yet.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 1000);
    await press(green);
    await expect(page.locator(".remark")).toHaveAttribute("data-card", green);
    const answered = page.waitForResponse((response) => isFor(red)(new URL(response.url())));
    answer();
    await (await answered).finished();
    await expect(page).toHaveURL(isFor(red));
    await page.clock.resume();
    await expect(card(page)).toContainText("Which green?");
    await expect(page).toHaveURL(isFor(green));
  });

  it("cannot take an open card away with a place that is none, nor out of the page with one that is far off", async () => {
    const boat = await pageWith(`window.forge = (places) => {
      for (const place of places) say({ type: "artifact:place", ...place });
    };`);
    const red = await say(boat, "Which red?", { quote: "red" });
    const green = await say(boat, "Which green?", { quote: "green" });
    const page = await open(`${boat}?thread=${red}`, mika, DESK);
    const text = inside(page, "Boat");
    await isUnder(page, card(page), marks(text).first());
    const forge = (places: object[]) =>
      text.locator("body").evaluate((_, places) => (window as any).forge(places), places);
    const rests = () =>
      page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    // What is no number is no place, and what is said of another thread is not about this card.
    await forge([
      { id: red, x: "1", y: {}, width: null, height: -5, top: "top" },
      { id: red, x: 10, y: 10, width: 10, height: 10 },
      { id: red, x: 10, y: Number.NaN, width: 10, height: 10, top: 10 },
      { id: green, x: 900, y: 500, width: 10, height: 10, top: 500 },
      { id: "+", x: 900, y: 500, width: 10, height: 10, top: 500 },
    ]);
    await rests();
    await isUnder(page, card(page), marks(text).first());
    await expect(page).toHaveURL(new RegExp(`thread=${red}$`));
    // A place far off is still one in the page's area.
    const area = await boxOf(page.locator(".desk"));
    for (const far of [1e9, -1e9]) {
      await forge([{ id: red, x: far, y: 40, width: 1e300, height: 20, top: 40 }]);
      await rests();
      const box = await boxOf(card(page));
      expect(box.x).toBeGreaterThanOrEqual(area.x + 12 - 1);
      expect(box.x + box.width).toBeLessThanOrEqual(area.x + area.width - 12 + 1);
    }
    await expect(card(page)).toContainText("Which red?");
  });
});
