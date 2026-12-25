/** One issue: creating it, ticking its boxes, talking about it, deciding, and changing it while others do. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { signedJson } from "../test/support/helpers.ts";
import { comeBack, expect, mayLog, open, PHONE } from "./browser.ts";
import { agent, changed, elsewhere, issue, type Person, person, reworded } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa", "root");
});

const see = async (title: string, more = {}, who = mika) => open(`/issues/${await issue(title, more)}`, who);
const box = (page: Page, words: string) => page.getByRole("listitem").filter({ hasText: words }).getByRole("checkbox");
const comment = (page: Page) => page.getByRole("textbox", { name: "Comment" });

describe("an issue", () => {
  it("is written from the keyboard, with a look at how it will be", async () => {
    await issue("The first one");
    const page = await open("/p/Harbor/issues", mika);
    await page.getByRole("link", { name: "New issue" }).press("Enter");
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
    await box(his, "lamp").uncheck();
    await comeBack(page);
    await expect(box(page, "lamp")).not.toBeChecked();
  });

  it("has boxes that stay as they are when they cannot be ticked", async () => {
    mayLog(/409/);
    const key = await issue("Pack", { body: "- [ ] rope" });
    const page = await open(`/issues/${key}`, mika);
    await changed(key, { body: "- [ ] lamp" });
    await box(page, "rope").click();
    await expect(page.getByRole("status")).toHaveText(/^The description changed meanwhile\./);
    await expect(box(page, "lamp")).not.toBeChecked();
    await page.context().clearCookies();
    await box(page, "lamp").click();
    await expect(page.getByRole("status")).toHaveText(/^You are signed out/);
    await expect(box(page, "lamp")).not.toBeChecked();
  });

  it("takes another state or priority as soon as it is chosen", async () => {
    const page = await see("Mend the sail");
    await page.getByRole("combobox", { name: "State" }).selectOption("In Progress");
    await expect(page.getByText("Mika moved it from Todo to In Progress")).toBeVisible();
    await page.getByRole("combobox", { name: "Priority" }).selectOption("Urgent");
    await expect(page.getByText("Mika set its priority to urgent")).toBeVisible();
    await page.goto("/p/Harbor/issues?issues.state=in_progress");
    await expect(page.locator("main .is-list .row")).toContainText("Mend the sail");
  });

  it("is talked about: a comment is written, answered, corrected and deleted", async () => {
    const page = await see("Name the boat");
    await comment(page).fill("What about Lantern?");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    const first = page.getByRole("article").filter({ hasText: "What about Lantern?" });
    await expect(first).toBeVisible();
    await expect(first.getByRole("time")).not.toHaveAttribute("title", /UTC$/); // but the reader's own time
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

  it("hands over the name of its branch", async () => {
    const page = await see("Mend the sail", { branch: "mend-the-sail" });
    await page.getByRole("button", { name: "Copy" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    await comment(page).focus();
    await page.keyboard.press("ControlOrMeta+V");
    await expect(comment(page)).toHaveValue("mend-the-sail");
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
    await changed(key, { body: "Sail on Friday." });
    const page = await open(`/issues/${key}`, mika);
    await page.getByRole("link", { name: "what it said before" }).click();
    await expect(page.getByText("Sail on Friday.").first()).toBeVisible();
    await page.getByRole("button", { name: "Put back what it said before" }).click();
    await expect(page.getByRole("paragraph").filter({ hasText: "Sail on Monday." })).toBeVisible();
  });

  it("leaves open what the person has opened when an agent changes something there", async () => {
    const [rope, key] = [await issue("Buy a rope"), await issue("Get ready")];
    const page = await open(`/issues/${key}`, mika);
    await page.getByText("+ Link an issue").click();
    await changed(key, { blocked_by: [rope] });
    await comeBack(page);
    await expect(page.getByRole("link", { name: /Buy a rope/ }).first()).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Link an issue" })).toBeVisible();
  });

  it("shows the question as it is now, when an agent has changed it before the owner decides", async () => {
    mayLog(/409/);
    const key = await issue("Buy paint", { decision: "Red or blue?", choices: ["Red", "Blue"] });
    const page = await open(`/issues/${key}`, mika);
    await page.getByRole("radio", { name: "Blue" }).check();
    await reworded(key, "Green or blue?");
    await page.getByRole("button", { name: "Decide", exact: true }).click();
    await expect(page.getByText("Green or blue?").first()).toBeVisible();
    await page.getByRole("radio", { name: "Blue" }).check();
    await page.getByRole("button", { name: "Decide", exact: true }).click();
    await expect(page.getByRole("button", { name: "Decide", exact: true })).toHaveCount(0);
  });

  it("loses a question that was decided elsewhere, while the person writes an answer to another one", async () => {
    const key = await issue("Buy paint", { decision: "Red or blue?" });
    await signedJson(await agent(), "POST", `/api/v1/issues/${key}/comments`, { body: "How much?", ask: true });
    const page = await open(`/issues/${key}`, mika);
    const answers = page.getByRole("textbox", { name: "Your decision" });
    await answers.last().fill("Three");
    const phone = await open(`/issues/${key}`, await elsewhere(mika), PHONE);
    await phone.getByRole("textbox", { name: "Your decision" }).first().fill("Blue.");
    await phone.getByRole("button", { name: "Decide", exact: true }).first().click();
    await expect(phone.getByRole("textbox", { name: "Your decision" })).toHaveCount(1);
    await comeBack(page);
    await expect(answers).toHaveCount(1);
    await expect(answers).toBeFocused();
    await page.keyboard.type(" cans.");
    await expect(answers).toHaveValue("Three cans.");
  });

  it("has parts and links, and may wait for another issue", async () => {
    const [rope, key] = [await issue("Buy a rope"), await issue("Get ready")];
    const page = await open(`/issues/${key}`, mika);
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
    const suggested = () => other.evaluate((field: HTMLInputElement) => [...field.list!.options].map((o) => o.value));
    mayLog(/Failed to load resource/);
    await page.route(/\/issues\/options\?/, (route) => route.abort(), { times: 1 });
    await other.focus();
    await expect(other).not.toHaveAttribute("data-ready"); // they did not come, so they are asked for the next time
    await other.blur();
    await other.fill(rope);
    await expect.poll(suggested).toContain(`${rope} Buy a rope`);
    expect(await suggested()).not.toContain(`${key} Get ready`);
    await page.getByRole("button", { name: "Add", exact: true }).last().click();
    await expect(page.getByRole("link", { name: "Buy a rope" }).first()).toBeVisible();
    await page.getByRole("button", { name: `Remove: ${rope}` }).click();
    await expect(page.getByRole("button", { name: `Remove: ${rope}` })).toHaveCount(0);
    await page.getByRole("button", { name: "Remove: https://example.com/tides" }).click();
    await expect(page.getByRole("button", { name: /^Remove: / })).toHaveCount(0);
  });

  it("is deleted after a question, and brought back", async () => {
    const page = await see("Sell the boat");
    page.once("dialog", (question) => question.dismiss());
    await page.getByRole("button", { name: "Delete the issue" }).click();
    await page.reload();
    page.once("dialog", (question) => question.accept());
    await page.getByRole("button", { name: "Delete the issue" }).click();
    await expect(page.getByRole("heading", { name: "Issues", exact: true })).toBeVisible();
    await expect(page.getByText("Sell the boat")).toHaveCount(0);
    await page.goto("/settings/trash");
    await page.getByRole("button", { name: /^Bring back .* Sell the boat$/ }).click();
    await page.getByRole("status").getByRole("link", { name: "Open" }).click();
    await expect(page.getByRole("heading", { name: "Sell the boat" })).toBeVisible();
  });

  it("stays on the screen when somebody else deletes it, with what is being written", async () => {
    mayLog(/404/);
    const page = await see("Sell the boat");
    await comment(page).fill("Not yet!");
    const his = await open(page.url(), noa);
    his.once("dialog", (question) => question.accept());
    await his.getByRole("button", { name: "Delete the issue" }).click();
    await expect(his.getByRole("heading", { name: "Issues", exact: true })).toBeVisible();
    await comeBack(page);
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("There is no such issue (any more).");
    await expect(comment(page)).toHaveValue("Not yet!");
  });
});
