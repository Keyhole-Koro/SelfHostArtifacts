/** What a person does with a page from its menus: label it, move it, say who sees it, hand it to others. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { DESK, expect, inside, mayLog, open, TABLET } from "./browser.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa");
});

/** Opens the menu of the page and in it the part with this name. After something was done there it is still open. */
async function openMenu(page: Page, part: string): Promise<void> {
  await page.getByLabel("More", { exact: true }).click();
  await page.getByText(part).first().click();
}

describe("the menus of a page", () => {
  it("close with Escape, by a click beside them, and by a click into the page", async () => {
    const page = await open(await published("Boat", "Red."), mika);
    const menu = page.getByRole("button", { name: "Copy link" });
    const more = page.getByLabel("More", { exact: true });
    await more.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(more).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    await page.getByRole("navigation", { name: "Where this page is" }).click();
    await expect(menu).toBeHidden();
    await more.click();
    await expect(menu).toBeVisible();
    await inside(page, "Boat").getByText("Red.").click();
    await expect(menu).toBeHidden();

    await openMenu(page, "Labels");
    const labels = page.getByRole("combobox", { name: /^Labels to add/ });
    await expect(labels).toBeVisible();
    await page.getByText("Public link").first().click();
    await expect(page.getByRole("button", { name: "Create public link" })).toBeVisible();
    await expect(labels).toBeHidden();
  });

  it("add a label and take it off", async () => {
    const page = await open(await published("Garden", "Beans."), mika);
    await openMenu(page, "Labels");
    await page.getByRole("combobox", { name: /^Labels to add/ }).fill("plants, summer");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("link", { name: "summer" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Remove the label summer" }).click();
    await expect(page.getByRole("link", { name: "plants" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "summer" })).toHaveCount(0);
  });

  it("put a page under another, and into another project", async () => {
    await published("Guide", "Start here.", { project: "Harbor" });
    const page = await open(await published("Boat", "Red.", { project: "Harbor" }), mika);
    const where = page.getByRole("navigation", { name: "Where this page is" });
    await openMenu(page, "Move");
    await page.getByRole("combobox", { name: "Put this page under" }).selectOption("Guide");
    await page.getByRole("button", { name: "Move here" }).click();
    await expect(where.getByRole("link", { name: "Guide" })).toBeVisible();
    await page.getByRole("combobox", { name: "Project" }).fill("Shipyard");
    await page.getByRole("button", { name: "Move", exact: true }).click();
    await expect(where.getByRole("link", { name: "Shipyard" })).toBeVisible();
    await page.getByRole("button", { name: "Take it out of Shipyard" }).click();
    await expect(where.getByRole("link", { name: "Shipyard" })).toHaveCount(0);
  });

  it("change the order of the pages in a project", async () => {
    await published("Bow", "The front.", { project: "Ship" });
    const page = await open(await published("Stern", "The back.", { project: "Ship" }), mika);
    const list = page.getByRole("navigation", { name: "Pages in this project" }).getByRole("listitem");
    await openMenu(page, "Move");
    await page.getByRole("button", { name: "Up" }).click();
    await expect(list).toHaveText([/Stern/, /Bow/]);
    await page.getByRole("button", { name: "Down" }).click();
    await expect(list).toHaveText([/Bow/, /Stern/]);
  });

  it("say who may see a page", async () => {
    mayLog(/404/);
    const diary = await published("Diary", "Not for everybody.");
    const page = await open(diary, mika);
    await openMenu(page, "Who can see and edit");
    await page.getByRole("radio", { name: /^Limit viewing/ }).check();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("combobox", { name: "Person" })).toBeVisible();
    const hers = await open("/", noa);
    await expect(hers.getByRole("main")).not.toContainText("Diary");
    await page.getByRole("combobox", { name: "Person" }).selectOption("Noa");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("button", { name: "Take Noa off" })).toBeAttached();
    await hers.goto(diary);
    await expect(inside(hers, "Diary").getByText("Not for everybody.")).toBeVisible();
    await page.getByRole("button", { name: "Take Noa off" }).click();
    await expect(page.getByRole("button", { name: "Take Noa off" })).toHaveCount(0);
    expect((await hers.reload())!.status()).toBe(404);
  });

  it("make a public link, which works without signing in", async () => {
    const party = await published(
      "Party",
      `Saturday at six.\n\n${"Bring a cake.\n\n".repeat(60)}## Where\n\nOn the pier.`,
    );
    const page = await open(party, mika, TABLET);
    await openMenu(page, "Public link");
    await page.getByRole("button", { name: "Create public link" }).tap();
    const link = await page.getByRole("textbox", { name: "Public link" }).inputValue();
    await page.getByRole("button", { name: "Copy", exact: true }).tap();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();

    const guest = await open("about:blank");
    await guest.clock.install();
    await guest.goto(link);
    await expect(inside(guest, "Party").getByText("Saturday at six.")).toBeInViewport();
    await expect(guest.getByRole("link", { name: "Edit" })).toHaveCount(0);
    const renewed = guest.waitForResponse(/\/lease$/); // so that the page goes on when it stays open for an hour
    await guest.clock.fastForward("01:00:00");
    expect((await renewed).ok()).toBe(true);

    const another = await open(`${link}#where`);
    await expect(inside(another, "Party").getByText("On the pier.")).toBeInViewport();
    const alone = another.waitForEvent("popup");
    await another.getByRole("link", { name: "Open" }).click();
    await expect((await alone).getByText("Saturday at six.")).toBeVisible();
  });

  it("replace the public link, or turn it off, after which it leads nowhere", async () => {
    mayLog(/404/);
    const page = await open(await published("Party", "Saturday at six."), mika);
    await openMenu(page, "Public link");
    await page.getByRole("button", { name: "Create public link" }).click();
    const address = page.getByRole("textbox", { name: "Public link" });
    const first = await address.inputValue();
    await page.getByRole("button", { name: "New link" }).click();
    await expect(address).not.toHaveValue(first);
    const guest = await open(first);
    await expect(guest.getByText("This link has expired or was turned off.")).toBeVisible();
    await guest.goto(await address.inputValue());
    await expect(inside(guest, "Party").getByText("Saturday at six.")).toBeVisible();
    await page.getByRole("button", { name: "Turn off" }).click();
    await expect(page.getByRole("button", { name: "Create public link" })).toBeVisible();
    await guest.reload();
    await expect(guest.getByText("This link has expired or was turned off.")).toBeVisible();
  });

  it("copy the link to the page", async () => {
    const boat = await published("Boat", "Red.");
    const page = await open(boat, mika);
    await page.getByLabel("More", { exact: true }).click();
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("searchbox", { name: "Search pages" }).focus();
    await page.keyboard.press("ControlOrMeta+V");
    await expect(page.getByRole("searchbox", { name: "Search pages" })).toHaveValue(new URL(boat, page.url()).href);
    await page.getByLabel("More", { exact: true }).click();
    await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible(); // again, after a moment
  });

  it("show the link to the page when it cannot be copied", async () => {
    const boat = await published("Boat", "Red.");
    const page = await open(boat, mika);
    await page.evaluate(() => (navigator.clipboard.writeText = () => Promise.reject(new Error("Not allowed."))));
    await page.getByLabel("More", { exact: true }).click();
    let shown = "";
    page.once("dialog", (window) => {
      shown = window.defaultValue();
      return window.dismiss();
    });
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect.poll(() => shown).toBe(new URL(boat, page.url()).href);
  });

  it("say until when a public link is open, by the reader's own clock", async () => {
    const page = await open(await published("Party", "Saturday at six."), mika, { ...DESK, timezoneId: "Asia/Tokyo" });
    await openMenu(page, "Public link");
    await page.getByRole("button", { name: "Create public link" }).click();
    const until = page.getByRole("paragraph").filter({ hasText: "Open until" }).getByRole("time");
    const clock = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tokyo" });
    await expect(until).toHaveText(clock.format(new Date((await until.getAttribute("datetime"))!)));
  });

  it("show the page alone in a new tab", async () => {
    const page = await open(await published("Boat", "Red."), mika);
    await page.getByLabel("More", { exact: true }).click();
    const alone = page.waitForEvent("popup");
    await page.getByRole("link", { name: "Open in a new tab" }).click();
    await expect((await alone).getByText("Red.")).toBeVisible();
  });

  it("begin a page under this one", async () => {
    const page = await open(await published("Guide", "Start here.", { project: "Harbor" }), mika);
    await openMenu(page, "New page");
    await page.getByRole("textbox", { name: "Title of the new page" }).fill("Tides");
    await page.getByRole("button", { name: "Start writing" }).click();
    await inside(page, "Editor").locator("[contenteditable]:visible").fill("High at noon.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(inside(page, "Tides").getByText("High at noon.")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Where this page is" })).toContainText("Guide");
  });

  it("watch a page: what others do to it is told in the notifications", async () => {
    const boat = await published("Boat", "Red.");
    const page = await open(boat, noa);
    await page.getByRole("button", { name: "Watch" }).click();
    await expect(page.getByRole("button", { name: "Watching" })).toBeVisible();
    await published("Boat", "Blue.", { over: boat, base_version: 1 });
    await page.goto("/notifications");
    await expect(page.getByRole("listitem").filter({ hasText: "you watch it" })).toContainText("Boat");
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(page.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
  });
});
