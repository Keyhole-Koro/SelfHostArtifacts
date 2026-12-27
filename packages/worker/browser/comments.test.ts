/** Comments beside a page: about a passage of it, in threads, and to somebody by name. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { browserPost, signedJson } from "../test/support/helpers.ts";
import { comeBack, expect, hold, inside, mayLog, onPaper, open, PHONE } from "./browser.ts";
import { beside, openBeside } from "./page.ts";
import { press, said } from "./project.ts";
import { agent, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const thread = (page: Page) => page.getByRole("article");
/** The field in which one begins a thread. */
const field = (page: Page) => page.getByRole("textbox", { name: "Comment on this page" });

/** An agent says something about a page, or about a passage of it. */
const say = async (address: string, body: string, quote?: string) =>
  signedJson(await agent(), "POST", `/api/v1/artifacts/${address.slice("/a/".length)}/comments`, { body, quote });

/** An agent answers in a thread. */
const answer = async (address: string, reply_to: string, body: string, more: object = {}) =>
  signedJson(await agent(), "POST", `/api/v1/artifacts/${address.slice("/a/".length)}/comments`, {
    body,
    reply_to,
    ...more,
  });

describe("comments", () => {
  it("show their passage in the page, from where they stand beside it", async () => {
    const more = "Beans grow outside.\n\n".repeat(60);
    const garden = await published("Garden", `Tomatoes grow indoors.\n\n${more}The end.`);
    await say(garden, "Which kind?", "Tomatoes grow indoors.");
    const page = await open(`${garden}?comments=1`, mika);
    const text = inside(page, "Garden");
    await expect(text.locator("mark")).toHaveText("Tomatoes grow indoors.");
    await text.getByText("The end.").scrollIntoViewIfNeeded();
    await expect(text.locator("mark")).not.toBeInViewport();
    await thread(page).getByRole("button", { name: "Tomatoes grow indoors." }).click();
    await expect(text.locator("mark")).toBeInViewport();
    // No card opens over the same thread beside the page.
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  it("leave a link as it was when they are about its words", async () => {
    const map = await published("Map", `See the [garden](${await published("Garden", "Beans.")}).`);
    await say(map, "Which one?", "garden");
    const page = await open(map, mika);
    await inside(page, "Map").locator("mark").click();
    await expect(page.getByRole("dialog", { name: "Comments on these words" })).toContainText("Which one?");
    await expect(onPaper(page, "Garden").getByText("Beans.")).toBeVisible();
  });

  it("are answered, settled, opened again and deleted", async () => {
    const page = await open(await published("Boat", "The boat is red."), mika);
    await openBeside(page, "Comments");
    await expect(beside(page)).toContainText("Nobody has said anything yet.");
    await field(page).fill("Why red?");
    await press(beside(page), "Send");

    await thread(page).getByText("Reply", { exact: true }).click();
    await thread(page).getByRole("textbox", { name: "Add to this" }).fill("It was on offer.");
    await press(thread(page), "Send");
    await expect(thread(page).first()).toContainText("It was on offer.");

    await press(thread(page).first(), "Settle");
    await expect(said(page)).toContainText("Settled");
    await press(said(page), "Undo");
    await expect(thread(page).first()).toBeVisible();
    await press(thread(page).first(), "Settle");
    await beside(page).getByText("1 settled").click();
    await press(thread(page).first(), "Open again");
    await expect(beside(page).getByText("1 settled")).toBeHidden();

    await thread(page).first().getByLabel("What can be done with the comment by You").first().click();
    await thread(page).first().getByText("Delete", { exact: true }).first().click();
    await expect(thread(page).first()).toContainText("It is gone for good, with all answers to it.");
    await press(thread(page).first(), "Delete");
    await expect(beside(page)).toContainText("Nobody has said anything yet.");
  });

  it("have the caret in the field for an answer as soon as that opens, in sight also under a long thread", async () => {
    const boat = await published("Boat", "The boat is red.");
    const first = await (await say(boat, "Why red?")).json<{ id: string }>();
    for (let n = 1; n <= 12; n++) await answer(boat, first.id, `Because of the paint, ${n}.`);
    const page = await open(`${boat}?comments=1`, mika);
    const reply = thread(page).first().getByText("Reply", { exact: true });
    const words = thread(page).first().getByRole("textbox", { name: "Reply to laptop" });
    await reply.click();
    await page.keyboard.type("Typed at once.");
    await expect(words).toHaveValue("Typed at once.");
    await expect(words).toBeInViewport({ ratio: 1 });
    await expect(thread(page).first().getByRole("button", { name: "Send" })).toBeInViewport({ ratio: 1 });
    // Escape closes what is nearest: the field, once nothing is written in it. The keys are at its word again.
    await words.fill("");
    await page.keyboard.press("Escape");
    await expect(words).toBeHidden();
    await expect(reply).toBeFocused();
    await expect(beside(page)).toBeVisible();
    // With the keyboard as with the mouse, and a space is a letter of the answer.
    await page.keyboard.press("Enter");
    await page.keyboard.type("Yes and");
    await expect(words).toHaveValue("Yes and");

    // A finger brings the keyboard up with the same tap.
    const phone = await open(`${boat}?comments=1`, mika, PHONE);
    await thread(phone).first().getByText("Reply", { exact: true }).tap();
    const there = thread(phone).first().getByRole("textbox", { name: "Reply to laptop" });
    await expect(there).toBeFocused();
    await expect(there).toBeInViewport({ ratio: 1 });
  });

  it("say what is so: that nothing is written, that a thread was opened again, that the site has failed", async () => {
    mayLog(/400|500/);
    const page = await open(`${await published("Boat", "The boat is red.")}?comments=1`, mika);
    await field(page).fill("   ");
    await press(beside(page), "Send");
    await expect(said(page)).toContainText("Write something first.");
    await field(page).fill("Why red?");
    await press(beside(page), "Send");
    await press(thread(page).first(), "Settle");
    await beside(page).getByText("1 settled").click();
    await press(thread(page).first(), "Open again");
    await expect(said(page)).toContainText("Opened again");
    // What stands between the reader and the site answers in words of its own.
    await page.route(/\/comments$/, (route) => route.fulfill({ status: 500, body: "Internal Server Error" }));
    await field(page).fill("And the sail?");
    await press(beside(page), "Send");
    await expect(said(page)).toContainText("It did not work (500). Try again.");
    await expect(field(page)).toHaveValue("And the sail?");
  });

  it("keep what is written while one is on its way for the next one, and send no words twice", async () => {
    const page = await open(`${await published("Boat", "The boat is red.")}?comments=1`, mika);
    const goOn = await hold(page, /\/comments$/);
    await field(page).pressSequentially("First thought.");
    await field(page).press("Control+Enter");
    await field(page).pressSequentially(" Second thought.");
    // A press that comes too early sends nothing more.
    await field(page).press("Control+Enter");
    goOn();
    await expect(thread(page).first()).toContainText("First thought.");
    await expect(field(page)).toHaveValue("Second thought.");
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(" And more.");
    await expect(field(page)).toHaveValue("Second thought. And more.");
    // It is what is begun now, on this device.
    await page.reload();
    await expect(field(page)).toHaveValue("Second thought. And more.");
    await field(page).press("Control+Enter");
    await expect(thread(page)).toHaveCount(2);
    await expect(thread(page).first().getByRole("paragraph")).toHaveText("Second thought. And more.");
    await expect(thread(page).last().getByRole("paragraph")).toHaveText("First thought.");
    await expect(field(page)).toHaveValue("");
  });

  it("are settled one at a time: a second press at the same spot does not settle the one that moved up", async () => {
    const boat = await published("Boat", "The boat is red.");
    for (const words of ["First.", "Second.", "Third."]) await say(boat, words);
    const page = await open(`${boat}?comments=1`, mika);
    const about = (words: string) => thread(page).filter({ hasText: words });
    const settle = (words: string) => about(words).getByRole("button", { name: "Settle" });
    const spot = (await settle("Third.").boundingBox())!;
    const at = { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 };
    await page.mouse.click(at.x, at.y);
    await expect(said(page)).toContainText("Settled");
    // The one below has taken its place, and its button says the same.
    const there = (await settle("Second.").boundingBox())!;
    expect(Math.abs(there.y + there.height / 2 - at.y)).toBeLessThan(8);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(600);
    await expect(beside(page).getByText("1 settled")).toBeVisible();
    await expect(about("Second.")).toBeVisible();
    // Whoever has read what came presses it.
    await page.mouse.click(at.x, at.y);
    await expect(beside(page).getByText("2 settled")).toBeVisible();
  });

  it("stand as far from each other among those that are settled as among the open ones", async () => {
    const address = await published("Pier", "The pier is long.");
    for (const body of ["First.", "Second.", "Third.", "Fourth."]) {
      const { id } = (await (await say(address, body)).json()) as { id: string };
      if (body > "G") await answer(address, id, "Done.", { resolve: true });
    }
    const page = await open(address, mika);
    await openBeside(page, "Comments");
    await beside(page).getByText("2 settled").click();
    const threads = (among: string) => beside(page).locator(`${among} > .comment`);
    /** From the end of one thread to the beginning of the next. */
    const between = async (among: string) => {
      const [one, next] = [(await threads(among).nth(0).boundingBox())!, (await threads(among).nth(1).boundingBox())!];
      return Math.round(next.y - one.y - one.height);
    };
    await expect(threads("details")).toHaveCount(2);
    expect(await between("details")).toBe(await between(".talk"));
    // And the first of them is not at the line that unfolds them.
    const [line, first] = [beside(page).getByText("2 settled"), threads("details").first()];
    const under = (await first.boundingBox())!.y - (await line.boundingBox())!.y - (await line.boundingBox())!.height;
    expect(under).toBeGreaterThanOrEqual(8);
  });

  it("keep the keys in the list when one of them is settled, opened again or deleted with the keyboard", async () => {
    const boat = await published("Boat", "The boat is red.");
    for (const words of ["First.", "Second.", "Third.", "Fourth."]) await say(boat, words);
    const page = await open(`${boat}?comments=1`, mika);
    const about = (words: string) => thread(page).filter({ hasText: words });
    const settle = (words: string) => about(words).getByRole("button", { name: "Settle" });
    // The newest is first. The one below takes the place of the one that goes.
    await settle("Third.").focus();
    await page.keyboard.press("Enter");
    await expect(said(page)).toContainText("Settled");
    await expect(settle("Second.")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(settle("First.")).toBeFocused();
    // The last of the list: the one above it.
    await page.keyboard.press("Enter");
    await expect(about("First.")).toBeHidden();
    await expect(settle("Fourth.")).toBeFocused();

    // Among those that are settled it is the same, and the last of them is where it has gone.
    await beside(page).getByText("3 settled").click();
    const reopen = (words: string) => about(words).getByRole("button", { name: "Open again" });
    await reopen("Third.").focus();
    await page.keyboard.press("Enter");
    await expect(said(page)).toContainText("Opened again");
    await expect(reopen("Second.")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(reopen("First.")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(settle("First.")).toBeFocused();

    // What is deleted leaves the keys at the menu of the next one.
    const menu = (words: string) => about(words).getByLabel("What can be done with the comment by laptop");
    await menu("Third.").focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(about("Third.").getByRole("button", { name: "Delete" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(about("Third.")).toHaveCount(0);
    await expect(menu("Second.")).toBeFocused();
  });

  it("tell somebody who is named with @", async () => {
    await person("Nils");
    const noa = await person("Noa");
    const page = await open(`${await published("Menu", "Soup.")}?comments=1`, mika);
    await field(page).pressSequentially("@n");
    await expect(page.getByRole("option", { name: "Noa" })).toBeVisible();
    await field(page).press("ArrowDown");
    await expect(page.getByRole("option", { selected: true })).toHaveText("Noa");
    await field(page).press("Enter");
    await expect(field(page)).toHaveValue("@Noa ");
    await expect(page.getByRole("option")).toHaveCount(0);
    // Japanese has no space before the "@", and its keyboard writes a wide one.
    await field(page).fill("");
    await field(page).pressSequentially("これは＠no");
    await page.getByRole("option", { name: "Noa" }).click();
    await expect(field(page)).toHaveValue("これは@Noa ");
    await field(page).fill("@Noa ");
    await field(page).pressSequentially("with bread?");
    await press(beside(page), "Send");
    await expect(thread(page)).toContainText("@Noa with bread?");

    const hers = await open("/", noa);
    await hers.getByRole("link", { name: "Notifications 1" }).click();
    const news = hers.locator("main .row.news");
    await expect(news).toContainText("Mika commented");
    await expect(news).toContainText("Names you");
    await news.click();
    await expect(thread(hers)).toContainText("@Noa with bread?");
    await hers.goto("/");
    await expect(hers.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
  });

  it("offer names while the caret is behind the @, and never the writer", async () => {
    await person("Rin");
    await person("Rio");
    const page = await open(`${await published("Menu", "Soup.")}?comments=1`, mika);
    const names = page.getByRole("option");
    await field(page).pressSequentially("and @ri");
    await expect(names).toHaveText(["Rin", "Rio"]);
    await field(page).press("ArrowDown");
    await expect(page.getByRole("option", { selected: true })).toHaveText("Rio");
    // The caret leaves the word: there is nothing to choose for any more, and Enter is a new line.
    for (let step = 0; step < 4; step++) await field(page).press("ArrowLeft");
    await expect(names).toHaveCount(0);
    await field(page).press("Enter");
    await expect(field(page)).toHaveValue("and\n @ri");
    // Back behind it, they are offered again. Escape puts them away until one writes on.
    await field(page).press("Control+End");
    await expect(names).toHaveText(["Rin", "Rio"]);
    await field(page).press("Escape");
    await expect(names).toHaveCount(0);
    await field(page).press("ArrowLeft");
    await field(page).press("ArrowRight");
    await expect(names).toHaveCount(0);
    await expect(beside(page)).toBeVisible();
    await field(page).pressSequentially("n");
    await expect(names).toHaveText(["Rin"]);
    // A press elsewhere in the text closes them too.
    await field(page).click({ position: { x: 12, y: 12 } });
    await expect(names).toHaveCount(0);

    // Nobody names themselves.
    await field(page).fill("");
    await field(page).pressSequentially("@");
    await expect(names.first()).toBeVisible();
    await expect(names.filter({ hasText: "Mika" })).toHaveCount(0);

    // The Enter that ends a Japanese word chooses nobody: Safari says so only by the number of the key.
    await field(page).fill("");
    await field(page).pressSequentially("＠ri");
    await expect(names).toHaveText(["Rin", "Rio"]);
    await field(page).evaluate((one) => {
      one.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "＠ri" }));
      one.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true }));
    });
    await expect(field(page)).toHaveValue("＠ri");
    await expect(names).toHaveText(["Rin", "Rio"]);
  });

  it("are no news any more once they have been opened beside the page", async () => {
    const boat = await published("Boat", "Red.");
    await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: boat.slice("/a/".length) });
    await say(boat, "Why not blue?");
    const page = await open(boat, mika);
    await expect(page.getByRole("link", { name: "Notifications 1" })).toBeVisible();
    await page.getByRole("link", { name: "Comments 1" }).click();
    await expect(thread(page)).toContainText("Why not blue?");
    await expect(page.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
  });

  it("stay where one reads them, with a word, when somebody settles them meanwhile", async () => {
    const boat = await published("Boat", "The boat is red.");
    const ids: string[] = [];
    for (const words of ["First.", "Second.", "Third."])
      ids.push(((await (await say(boat, words)).json()) as { id: string }).id);
    const page = await open(`${boat}?comments=1`, mika);
    const about = (words: string) => thread(page).filter({ hasText: words }).first();
    const top = async (words: string) => (await about(words).boundingBox())!.y;
    /** The lines that say so, each above its thread. */
    const lines = beside(page).getByText("Settled meanwhile");
    const lineAt = async (nth: number) => (await lines.nth(nth).boundingBox())!.y;
    await expect(about("Second.")).toBeVisible();
    await answer(boat, ids[1]!, "Done: it is repainted.", { resolve: true });
    await comeBack(page);
    // The answer for which one has waited is where one looked: between the same two threads, and it says what it is.
    await expect(page.getByText("Done: it is repainted.")).toBeVisible();
    await expect(lines).toHaveCount(1);
    expect(await top("Third.")).toBeLessThan(await lineAt(0));
    expect(await lineAt(0)).toBeLessThan(await top("Second."));
    expect(await top("Second.")).toBeLessThan(await top("First."));
    // It is the only one that is settled: nothing is folded away.
    await expect(beside(page).getByText("1 settled")).toBeHidden();
    // It stays there when the screen is drawn anew.
    await say(boat, "Fourth.");
    await comeBack(page);
    await expect(about("Fourth.")).toBeVisible();
    await expect(lines).toHaveCount(1);
    expect(await top("Third.")).toBeLessThan(await lineAt(0));
    expect(await top("Second.")).toBeLessThan(await top("First."));
    // From there it is opened again, and settled by oneself it goes to the others that are.
    await about("Second.").getByRole("button", { name: "Open again" }).click();
    await expect(said(page)).toContainText("Opened again");
    await expect(lines).toHaveCount(0);
    await about("Second.").getByRole("button", { name: "Settle" }).click();
    await expect(beside(page).getByText("1 settled")).toBeVisible();
    await expect(page.getByText("Done: it is repainted.")).toBeHidden();

    // An answer of one's own to a thread that was settled while one wrote it is read where it was written.
    await about("First.").getByText("Reply", { exact: true }).click();
    await page.keyboard.type("Is it dry?");
    await answer(boat, ids[0]!, "It is.", { resolve: true });
    await page.keyboard.press("Control+Enter");
    await expect(page.getByText("Is it dry?")).toBeInViewport();
    await expect(lines).toHaveCount(1);
    expect(await lineAt(0)).toBeLessThan(await top("First."));
    expect(await top("Third.")).toBeLessThan(await lineAt(0));
    await expect(page.getByText("It is.")).toBeVisible();

    // What one has begun to write in a thread is not folded away with it either, also on the next visit.
    await about("Third.").getByText("Reply", { exact: true }).click();
    await page.keyboard.type("Half a thought");
    await answer(boat, ids[2]!, "No need.", { resolve: true });
    await page.reload();
    await expect(about("Third.").getByRole("textbox")).toHaveValue("Half a thought");
    await expect(about("Third.").getByRole("textbox")).toBeVisible();
    await expect(lines).toHaveCount(1);
    // The others are with those that are settled by then.
    await expect(beside(page).getByText("3 settled")).toBeVisible();
    await expect(page.getByText("Is it dry?")).toBeHidden();
    // With nothing begun in it any more, it is with them on the visit after that.
    await about("Third.").getByRole("textbox").fill("");
    await page.reload();
    await expect(beside(page).getByText("3 settled")).toBeVisible();
    await expect(lines).toHaveCount(0);
    await expect(about("Third.")).toBeHidden();
  });

  it("come in while the page is open, and mark their passages", async () => {
    const boat = await published("Boat", "The boat is red.", { project: "Quay" });
    const page = await open(`${boat}?comments=1`, mika);
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await say(boat, "Which red?", "red");
    await comeBack(page);
    await expect(thread(page)).toContainText("Which red?");
    await expect(inside(page, "Boat").locator("mark")).toHaveText("red.");
  });

  it("stand under the field as soon as they are sent, also on a phone and among many others", async () => {
    const boat = await published("Boat", "The boat is red.");
    for (let n = 1; n <= 8; n++) await say(boat, `Said before, ${n}.`);
    const page = await open(`${boat}?comments=1`, mika, PHONE);
    await field(page).fill("Said now.");
    await beside(page).getByRole("button", { name: "Send" }).first().tap();
    await expect(thread(page).first()).toContainText("Said now.");
    await expect(thread(page).first()).toBeInViewport({ ratio: 1 });
  });

  it("have a sheet of their own on a phone, which a passage takes down", async () => {
    const boat = await published("Boat", `The boat is red.\n\n${"It floats.\n\n".repeat(60)}`);
    await say(boat, "Which red?", "red");
    const page = await open(boat, mika, PHONE);
    await page.getByRole("link", { name: "Comments 1" }).tap();
    await expect(thread(page)).toBeInViewport();
    await thread(page).getByRole("button", { name: "red" }).tap();
    await expect(beside(page)).toBeHidden();
    await expect(inside(page, "Boat").locator("mark")).toBeInViewport();
  });
});

describe("the place in a page", () => {
  const rows = (from: number) => Array.from({ length: 60 }, (_, n) => `Row ${from + n} of the log.`);
  const written = [...rows(1), "The buoy is red.", ...rows(61)];
  const kinds = {
    HTML: `<!doctype html><title>Log</title>${written.map((row) => `<p>${row}</p>`).join("")}`,
    Markdown: written.join("\n\n"),
  };
  for (const [kind, source] of Object.entries(kinds))
    for (const [size, on] of Object.entries({ "a desk": undefined, "a phone": PHONE }))
      it(`stays while one comments, answers, settles, opens again and deletes: ${kind} on ${size}`, async () => {
        const log = await published("Log", source);
        await say(log, "Since when?", "The buoy is red.");
        const page = await open(`${log}?comments=1`, mika, on);
        const text = inside(page, "Log");
        await expect(text.locator("mark")).toHaveText("The buoy is red.");
        // Far down, and with something in the page that would be gone if it were loaded anew.
        const were = await text.getByText("Row 90 of").evaluate((row) => {
          row.scrollIntoView({ block: "start", behavior: "instant" });
          document.documentElement.dataset["stays"] = "yes";
          return scrollY;
        });
        expect(were).toBeGreaterThan(1000);
        const isThere = async () =>
          expect(await text.locator("html").evaluate((html) => [scrollY, html.dataset["stays"]])).toEqual([
            were,
            "yes",
          ]);

        await field(page).fill("A long night.");
        await press(beside(page), "Send");
        const mine = thread(page).filter({ hasText: "A long night." }).first();
        await expect(mine).toBeVisible();
        await isThere();
        await mine.getByText("Reply", { exact: true }).click();
        await mine.getByRole("textbox", { name: "Add to this" }).fill("And a cold one.");
        await press(mine, "Send");
        await expect(mine).toContainText("And a cold one.");
        await isThere();

        // The thread at the passage: its mark goes and comes, far from what one reads.
        const theirs = thread(page).filter({ hasText: "Since when?" }).first();
        await press(theirs, "Settle");
        await expect(text.locator("mark")).toHaveCount(0);
        await isThere();
        await beside(page).getByText("1 settled").click();
        await press(theirs, "Open again");
        await expect(text.locator("mark")).toHaveText("The buoy is red.");
        await isThere();

        await mine.getByLabel("What can be done with the comment by You").first().click();
        await mine.getByText("Delete", { exact: true }).first().click();
        await press(mine, "Delete");
        await expect(mine).toHaveCount(0);
        await isThere();
      });
});
