/** One issue: writing it, ticking its boxes, talking about it, and changing it while others do. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { signedFetch, signedJson } from "../test/support/helpers.ts";
import { comeBack, expect, mayLog, open, PHONE } from "./browser.ts";
import { agent, issue, type Person, person } from "./seed.ts";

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
    await page.getByText("Labels…").click();
    await page.getByRole("textbox", { name: "A new label" }).fill("colour");
    await text.press("ControlOrMeta+Enter");
    await expect(page.getByRole("heading", { name: "Paint the boat" })).toBeVisible();
    await expect(page.getByRole("link", { name: "colour" })).toBeVisible();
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

    await page.context().clearCookies(); // signed out, so that it cannot be ticked
    await box(page, "rope").click();
    await expect(page.getByText(/^You are signed out/)).toBeVisible();
    await expect(box(page, "rope")).not.toBeChecked();
  });

  it("takes another state or priority as soon as it is chosen", async () => {
    const page = await see("Mend the sail");
    await page.getByRole("combobox", { name: "State" }).selectOption("In Progress");
    await expect(page.getByText("Mika moved it from Todo to In Progress")).toBeVisible();
    await page.getByRole("combobox", { name: "Priority" }).selectOption("Urgent");
    await expect(page.getByText("Mika set its priority to urgent")).toBeVisible();
    await page.goto("/issues");
    await expect(page.getByRole("button", { name: /: In Progress\. Change$/ })).toBeVisible();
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
    const answer = first.getByRole("article");
    await expect(answer.getByRole("paragraph")).toHaveText("Or Anchor.");
    await answer.getByText("Edit").first().click();
    await answer.getByRole("textbox", { name: "Edit" }).fill("Or Lighthouse.");
    await answer.getByRole("button", { name: "Save" }).click();
    await expect(answer.getByRole("paragraph")).toHaveText("Or Lighthouse.");
    page.once("dialog", (question) => question.accept());
    await answer.getByRole("button", { name: "Delete" }).click();
    await expect(answer).toHaveCount(0);
    await expect(first).toBeVisible();
  });

  it("gets labels, known ones and new ones, and loses them", async () => {
    await issue("Paint the boat", { labels: ["outside"] });
    const page = await see("Mend the sail");
    const label = (name: string) => page.getByRole("link", { name, exact: true });
    await page.getByText("Labels…").click();
    await page.getByRole("checkbox", { name: "outside" }).check();
    await page.getByRole("textbox", { name: "A new label" }).fill("sails");
    await page.getByRole("button", { name: "Save" }).last().click();
    await expect(label("sails")).toBeVisible();
    await page.getByRole("checkbox", { name: "outside" }).uncheck();
    await page.getByRole("button", { name: "Save" }).last().click();
    await expect(label("outside")).toHaveCount(0);
    await expect(label("sails")).toBeVisible();
  });

  it("waits for a decision when the owner says so", async () => {
    const page = await see("Choose a colour", { body: "Red or blue." });
    await page.getByRole("button", { name: "I have to decide this" }).click();
    await page.getByRole("textbox", { name: "Your decision" }).fill("Blue.");
    await page.getByRole("button", { name: "Decide", exact: true }).click();
    await expect(page.getByRole("article").filter({ hasText: "Blue." })).toBeVisible();
    await expect(page.getByRole("button", { name: "I have to decide this" })).toBeVisible();
  });

  it("can say again what it said before somebody rewrote it", async () => {
    const key = await issue("Plan the trip", { body: "Sail on Monday." });
    await signedJson(await agent(), "PATCH", `/api/v1/issues/${key}`, { body: "Sail on Friday." });
    const page = await open(`/issues/${key}`, mika);
    await page.getByRole("link", { name: "what it said before" }).click();
    await expect(page.getByText("Sail on Friday.").first()).toBeVisible();
    await page.getByRole("button", { name: "Put back what it said before" }).click();
    await expect(page.getByRole("paragraph").filter({ hasText: "Sail on Monday." })).toBeVisible();
  });

  it("keeps what is being written, until it is sent", async () => {
    mayLog(/Failed to load resource/);
    const page = await see("Write a song");
    await comment(page).fill("It begins with the sea");
    await page.reload();
    await expect(comment(page)).toHaveValue("It begins with the sea");
    await page.context().setOffline(true);
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(page.getByText("The site cannot be reached. What you wrote is still here.")).toBeVisible();
    await page.context().setOffline(false);
    await page.context().clearCookies();
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(page.getByText(/^You are signed out\. What you wrote is kept/)).toBeVisible();
    await expect(comment(page)).toHaveValue("It begins with the sea");
  });

  it("forgets a change that is given up", async () => {
    const page = await see("Plan the trip", { body: "Sail on Monday." });
    const text = page.getByRole("textbox", { name: "Description" });
    await page.getByText("Edit", { exact: true }).first().click();
    await text.fill("Sail on Tuesday.");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(text).toBeHidden();
    await page.reload();
    await page.getByText("Edit", { exact: true }).first().click();
    await expect(text).toHaveValue("Sail on Monday.");
  });

  it("takes pictures that are pasted, dropped or picked", async () => {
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
    await comment(page).drop({ files: { name: "map.png", mimeType: "image/png", buffer: PICTURE } });
    await expect(comment(page)).toHaveValue(/!\[map\]\(\/issues\/files\//);
    const picked = page.waitForEvent("filechooser");
    await page.getByText("Add a picture").last().click();
    await (await picked).setFiles({ name: "photo.png", mimeType: "image/png", buffer: PICTURE });
    await expect(comment(page)).toHaveValue(/!\[photo\]\(\/issues\/files\//);
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(page.getByRole("img", { name: "sketch" })).toHaveJSProperty("naturalWidth", 1);
    await expect(page.getByRole("img", { name: "photo" })).toBeVisible();
  });

  it("sends a comment once, and when its picture has arrived, however fast the person is", async () => {
    const page = await see("Draw the harbor");
    let goOn = () => {};
    const sent = new Promise<void>((done) => (goOn = done));
    await page.route(/\/issues\/files\?/, (route) => sent.then(() => route.continue()));
    await comment(page).drop({ files: { name: "map.png", mimeType: "image/png", buffer: PICTURE } });
    await comment(page).press("ControlOrMeta+Enter");
    await comment(page).press("ControlOrMeta+Enter");
    goOn();
    await expect(page.getByRole("img", { name: "map" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("article")).toHaveCount(1);
  });

  it("leaves open what the person has opened when an agent changes something there", async () => {
    const [rope, key] = [await issue("Buy a rope"), await issue("Get ready")];
    const page = await open(`/issues/${key}`, mika);
    await page.getByText("+ Link an issue").click();
    await signedJson(await agent(), "PATCH", `/api/v1/issues/${key}`, { blocked_by: [rope] });
    await comeBack(page);
    await expect(page.getByRole("link", { name: /Buy a rope/ }).first()).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Link an issue" })).toBeVisible();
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

  it("shows the question as it is now, when an agent has changed it before the owner decides", async () => {
    mayLog(/409/);
    const page = await see("Buy paint", { decision: "Red or blue?", choices: ["Red", "Blue"] });
    await page.getByRole("radio", { name: "Blue" }).check();
    const api = new URL(page.url()).pathname.replace("/issues/", "/api/v1/issues/");
    const { questions } = (await (await signedFetch(await agent(), "GET", api)).json()) as {
      questions: { id: string }[];
    };
    await signedJson(await agent(), "PATCH", `${api}/comments/${questions[0]!.id}`, { body: "Green or blue?" });
    await page.getByRole("button", { name: "Decide", exact: true }).click();
    await expect(page.getByText("Green or blue?").first()).toBeVisible();
    await page.getByRole("radio", { name: "Blue" }).check();
    await page.getByRole("button", { name: "Decide", exact: true }).click();
    await expect(page.getByRole("button", { name: "Decide", exact: true })).toHaveCount(0);
  });

  it("has parts and links, and may wait for another issue", async () => {
    const rope = await issue("Buy a rope");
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

    await page.getByText("+ Link an issue").click();
    await page.getByRole("combobox", { name: "Link an issue" }).selectOption("is blocked by");
    const other = page.getByRole("combobox", { name: "Issue", exact: true });
    await other.fill(rope);
    const suggested = () => other.evaluate((field: HTMLInputElement) => [...field.list!.options].map((o) => o.value));
    await expect.poll(suggested).toContain(`${rope} Buy a rope`);
    await page.getByRole("button", { name: "Add", exact: true }).last().click();
    await expect(page.getByRole("link", { name: "Buy a rope" }).first()).toBeVisible();
    await page.getByRole("button", { name: `Remove: ${rope}` }).click();
    await expect(page.getByRole("button", { name: `Remove: ${rope}` })).toHaveCount(0);
    await page.getByRole("button", { name: "Remove: https://example.com/tides" }).click();
    await expect(page.getByRole("button", { name: /^Remove: / })).toHaveCount(0);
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
