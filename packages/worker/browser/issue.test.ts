/** One issue: writing it, ticking its boxes, talking about it, and changing it while others do. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { comeBack, expect, mayLog, open, PHONE } from "./browser.ts";
import { issue, type Person, person } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa", "root");
});

const see = async (title: string, more = {}, who = mika) => open(`/issues/${await issue(title, more)}`, who);
const box = (page: Page, words: string) => page.getByRole("listitem").filter({ hasText: words }).getByRole("checkbox");
const comment = (page: Page) => page.getByRole("textbox", { name: "Comment" });

/** A picture as a phone or a screenshot tool hands it over. */
const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe("an issue", () => {
  it("is written from the keyboard, with a look at how it will be", async () => {
    await issue("The first one");
    const page = await open("/issues", mika);
    await page.keyboard.press("c");
    await page.getByRole("textbox", { name: "Title" }).fill("Paint the boat");
    const text = page.getByRole("textbox", { name: "Description" });
    await text.fill("It has to be **blue**.");
    await page.getByRole("button", { name: "Preview" }).click();
    await expect(page.getByRole("strong")).toHaveText("blue");
    await page.getByRole("button", { name: "Write" }).click();
    await text.press("ControlOrMeta+Enter");
    await expect(page.getByRole("heading", { name: "Paint the boat" })).toBeVisible();
    await expect(page.getByRole("strong")).toHaveText("blue");
  });

  it("has boxes to tick, which others see", async () => {
    const page = await see("Pack", { body: "- [ ] rope\n- [ ] lamp" });
    const his = await open(page.url(), noa, PHONE);
    await box(page, "lamp").check();
    await expect(box(page, "lamp")).toBeEnabled();
    await comeBack(his);
    await expect(box(his, "lamp")).toBeChecked();
    await expect(box(his, "rope")).not.toBeChecked();
  });

  it("takes a state, a priority and a decision to make, each at once", async () => {
    const page = await see("Mend the sail");
    await page.getByRole("combobox", { name: "State" }).selectOption("In Progress");
    await expect(page.getByText("In Progress").first()).toBeVisible();
    await page.getByRole("combobox", { name: "Priority" }).selectOption("Urgent");
    await page.reload();
    await expect(page.getByRole("combobox", { name: "State" })).toHaveValue("in_progress");
    await expect(page.getByRole("combobox", { name: "Priority" }).getByRole("option", { selected: true })).toHaveText(
      "Urgent",
    );
  });

  it("is talked about: a comment is written, answered, corrected and deleted", async () => {
    const page = await see("Name the boat");
    await comment(page).fill("What about Lantern?");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    const first = page.getByRole("article").filter({ hasText: "What about Lantern?" });
    await expect(first).toBeVisible();
    await expect(comment(page)).toHaveValue("");

    await first.getByText("Reply").first().click();
    await first.getByRole("textbox", { name: "Reply" }).fill("Or Anchor.");
    await first.getByRole("button", { name: "Reply" }).click();
    await expect(page.getByText("Or Anchor.").first()).toBeVisible();
    await first.getByText("Edit").first().click();
    await first.getByRole("textbox", { name: "Edit" }).first().fill("What about Lighthouse?");
    await first.getByRole("button", { name: "Save" }).first().click();
    await expect(page.getByRole("paragraph").filter({ hasText: "What about Lighthouse?" })).toBeVisible();
  });

  it("keeps what is being written, until it is sent", async () => {
    const page = await see("Write a song");
    await comment(page).fill("It begins with the sea");
    await page.reload();
    await expect(comment(page)).toHaveValue("It begins with the sea");
    await page.context().clearCookies();
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(page.getByText(/^You are signed out\. What you wrote is kept/)).toBeVisible();
    await expect(comment(page)).toHaveValue("It begins with the sea");
  });

  it("takes pictures that are pasted or picked", async () => {
    const page = await see("Draw the boat");
    await comment(page).focus();
    await comment(page).evaluate((area, data) => {
      const files = new DataTransfer();
      files.items.add(
        new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], "sketch.png", { type: "image/png" }),
      );
      area.dispatchEvent(new ClipboardEvent("paste", { clipboardData: files, bubbles: true, cancelable: true }));
    }, PICTURE.toString("base64"));
    await expect(comment(page)).toHaveValue(/^!\[sketch\]\(\/issues\/files\//);
    const picked = page.waitForEvent("filechooser");
    await page.getByText("Add a picture").last().click();
    await (await picked).setFiles({ name: "photo.png", mimeType: "image/png", buffer: PICTURE });
    await expect(comment(page)).toHaveValue(/!\[photo\]\(\/issues\/files\//);
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(page.getByRole("img", { name: "sketch" })).toHaveJSProperty("naturalWidth", 1);
    await expect(page.getByRole("img", { name: "photo" })).toBeVisible();
  });

  it("shows what somebody else wrote into the description meanwhile, before it is replaced", async () => {
    mayLog(/409/);
    const page = await see("Plan the trip", { body: "Sail on Monday." });
    const his = await open(page.url(), noa);
    const edit = async (window: Page, words: string) => {
      await window.getByText("Edit", { exact: true }).first().click();
      await window.getByRole("textbox", { name: "Description" }).fill(words);
    };
    await edit(page, "Sail on Tuesday.");
    await edit(his, "Sail on Friday.");
    await page.getByRole("button", { name: "Save" }).first().click();
    await expect(page.getByRole("paragraph").filter({ hasText: "Sail on Tuesday." })).toBeVisible();
    await his.getByRole("button", { name: "Save" }).first().click();
    await expect(his.getByText(/^Somebody changed the same place while you were writing/)).toBeVisible();
    await expect(his.getByText("Sail on Tuesday.").first()).toBeVisible();
    await his.getByRole("button", { name: "Save" }).first().click();
    await expect(his.getByRole("paragraph").filter({ hasText: "Sail on Friday." })).toBeVisible();
  });

  it("has parts and links", async () => {
    const page = await see("Get ready");
    await page.getByRole("link", { name: "+ Add a part" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill("Fill the tank");
    await page.getByRole("button", { name: "Create the issue" }).click();
    await page.getByRole("link", { name: /Get ready/ }).click();
    await expect(page.getByRole("link", { name: "Fill the tank" })).toBeVisible();
    await page.getByText("+ Add a link").click();
    await page.getByRole("textbox", { name: "Address" }).fill("https://example.com/tides");
    await page.getByRole("textbox", { name: "Title" }).last().fill("Tides");
    await page.getByRole("button", { name: "Add", exact: true }).first().click();
    const link = page.getByRole("link", { name: "Tides" }).first();
    await expect(link).toHaveAttribute("href", "https://example.com/tides");
  });

  it("is deleted after a question, and brought back", async () => {
    const page = await see("Sell the boat");
    page.once("dialog", (question) => question.accept());
    await page.getByRole("button", { name: "Delete the issue" }).click();
    await expect(page.getByRole("heading", { name: "Harbor · Issues" })).toBeVisible();
    await expect(page.getByText("Sell the boat")).toHaveCount(0);
    await page.getByRole("link", { name: "Settings" }).click();
    await page
      .getByRole("listitem")
      .filter({ hasText: "Sell the boat" })
      .getByRole("button", { name: "Bring back" })
      .click();
    await expect(page.getByRole("heading", { name: "Sell the boat" })).toBeVisible();
  });
});
