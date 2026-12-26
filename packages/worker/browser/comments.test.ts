/** Comments beside a page: about a passage of it, in threads, and to somebody by name. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { browserPost, signedJson } from "../test/support/helpers.ts";
import { comeBack, expect, inside, onPaper, open, PHONE } from "./browser.ts";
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

describe("comments", () => {
  it("are about the passage that was selected, which stays marked in the page", async () => {
    const more = "Beans grow outside.\n\n".repeat(60);
    const page = await open(await published("Garden", `Tomatoes grow indoors.\n\n${more}The end.`), mika);
    const text = inside(page, "Garden");
    await text.getByText("Tomatoes grow indoors.").click({ clickCount: 3 });
    await press(page, "Comment on the selection");
    await expect(field(page)).toBeFocused();
    await expect(beside(page).locator("q")).toHaveText("Tomatoes grow indoors.");
    await page.keyboard.type("Which kind?");
    await press(beside(page), "Send");

    await expect(thread(page)).toContainText("Which kind?");
    await expect(field(page)).toHaveValue("");
    await expect(beside(page).locator("form q")).toHaveCount(0);
    await expect(text.locator("mark")).toHaveText("Tomatoes grow indoors.");
    await page.keyboard.press("Escape");
    await expect(beside(page)).toBeHidden();
    await text.locator("mark").click();
    await expect(thread(page)).toBeInViewport();
    await text.getByText("The end.").scrollIntoViewIfNeeded();
    await expect(text.locator("mark")).not.toBeInViewport();
    await thread(page).getByRole("button", { name: "Tomatoes grow indoors." }).click();
    await expect(text.locator("mark")).toBeInViewport();
  });

  it("are about the whole page when the passage is taken off again", async () => {
    const page = await open(`${await published("Garden", "Beans.")}?comments=1`, mika);
    await inside(page, "Garden").getByText("Beans.").click({ clickCount: 3 });
    await press(page, "Comment on the selection");
    await field(page).fill("Which kind?");
    await press(beside(page), "Not about these words");
    await expect(field(page)).toBeFocused();
    await press(beside(page), "Send");
    await expect(thread(page)).toContainText("Which kind?");
    await expect(thread(page).locator("q")).toHaveCount(0);
  });

  it("leave a link as it was when they are about its words", async () => {
    const map = await published("Map", `See the [garden](${await published("Garden", "Beans.")}).`);
    await say(map, "Which one?", "garden");
    const page = await open(map, mika);
    await inside(page, "Map").locator("mark").click();
    await expect(thread(page)).toContainText("Which one?");
    await expect(onPaper(page, "Garden").getByText("Beans.")).toBeVisible();
  });

  it("are answered, settled, opened again and deleted", async () => {
    const page = await open(await published("Boat", "The boat is red."), mika);
    await openBeside(page, "Comments");
    await expect(beside(page)).toContainText("Nobody has said anything yet.");
    await field(page).fill("Why red?");
    await press(beside(page), "Send");

    await thread(page).getByText("Reply", { exact: true }).click();
    await thread(page).getByRole("textbox", { name: "Reply to You" }).fill("It was on offer.");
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

  it("come in while the page is open, and mark their passages", async () => {
    const boat = await published("Boat", "The boat is red.", { project: "Quay" });
    const page = await open(`${boat}?comments=1`, mika);
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await say(boat, "Which red?", "red");
    await comeBack(page);
    await expect(thread(page)).toContainText("Which red?");
    await expect(inside(page, "Boat").locator("mark")).toHaveText("red");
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
