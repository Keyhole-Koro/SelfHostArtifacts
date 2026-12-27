/** One issue: creating it, ticking its boxes, talking about it, deciding, and changing it while others do. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { signedJson } from "../test/support/helpers.ts";
import { BROWSER, comeBack, expect, hold, mayLog, open, PHONE } from "./browser.ts";
import { centre, choose, follow, press, right, said } from "./project.ts";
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
const article = (page: Page, words: string) => page.getByRole("article").filter({ hasText: words });
/** One of the values beside the centre, which opens what it can be. */
const fact = (page: Page, name: string) => right(page).getByLabel(new RegExp(`^${name}: `));
const state = (page: Page) => centre(page).getByLabel(/^State: /);
/** Tells later whether it is still the same page, which has only changed. */
const mark = (page: Page) => page.evaluate(() => void Object.assign(window, { isMarked: true }));
const isSame = (page: Page) => page.evaluate(() => "isMarked" in window);

describe("an issue", () => {
  it("is written from the keyboard, with a look at how it will be", async () => {
    await issue("The first one", { labels: ["inside"] });
    const page = await open("/p/Harbor/issues", mika);
    await page.getByRole("link", { name: "New issue" }).press("Enter");
    const title = page.getByRole("textbox", { name: "Title" });
    await expect(title).toBeFocused();
    await page.keyboard.type("Paint the boat");
    await page.keyboard.press("Enter"); // A title has one line: this goes on to the text.
    const text = page.getByRole("textbox", { name: "Description" });
    await expect(text).toBeFocused();
    await page.keyboard.type("It has to be **blue**.");
    await press(page, "Preview");
    await expect(page.getByRole("strong")).toHaveText("blue");
    await press(page, "Write");
    const labels = page.locator("[data-labels]");
    await labels.click();
    await page.getByRole("checkbox", { name: "inside" }).check();
    await page.getByRole("textbox", { name: "A new label" }).fill("colour");
    await page.keyboard.press("Enter"); // which does not send what is only half there
    await expect(labels).toHaveText("inside, colour");
    await text.press("ControlOrMeta+Enter");
    await expect(page.getByRole("heading", { name: "Paint the boat" })).toBeVisible();
    await expect(fact(page, "Labels")).toHaveText("colour, inside");
    await expect(page.getByRole("strong")).toHaveText("blue");
  });

  it("takes the keys on from its title before the script of issues is there", async () => {
    await issue("Grease the lock");
    const page = await open("/p/Harbor/issues", mika);
    const arrive = await hold(page, /\/assets\/issue/);
    await page.getByRole("link", { name: "New issue" }).press("Enter");
    const title = page.getByRole("textbox", { name: "Title" });
    await expect(title).toBeFocused();
    await page.keyboard.type("Oil the hinges");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "Description" })).toBeFocused();
    await expect(title).toHaveValue("Oil the hinges");
    arrive();
  });

  it("is followed by the next one with the same key, from its own screen", async () => {
    const page = await see("Scrub the hull");
    await page.keyboard.press("c");
    await expect(page).toHaveURL(/\/issues\/new\?project=Harbor$/);
    const title = page.getByRole("textbox", { name: "Title" });
    await expect(title).toBeFocused();
    await page.keyboard.type("Scrub the keel");
    await title.press("ControlOrMeta+Enter");
    await expect(page.getByRole("heading", { name: "Scrub the keel" })).toBeVisible();
    await expect(fact(page, "Priority"), "not a part of the one before, nor like it").toHaveText("None");
    await expect(right(page).getByRole("link", { name: /Scrub the hull/ })).toHaveCount(0);
    await page.keyboard.press("c");
    await expect(title).toBeFocused();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Scrub the keel" })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Scrub the hull" })).toBeVisible();
    // Whoever writes means the letter.
    await comment(page).focus();
    await page.keyboard.type("c");
    await expect(comment(page)).toHaveValue("c");
  });

  it("is written after its project is chosen, when there are several", async () => {
    await issue("Paint the tower", { project: "Lighthouse", key: "LIG" });
    const page = await open("/issues/new", mika);
    await follow(centre(page), /Lighthouse/);
    await page.getByRole("textbox", { name: "Title" }).fill("Clean the lamp");
    await press(page, "Create");
    await expect(page.getByRole("heading", { name: "Clean the lamp" })).toBeVisible();
    await expect(page).toHaveURL(/\/issues\/LIG-2$/);
  });

  it("has boxes to tick, which others see", async () => {
    const page = await see("Pack", { body: "- [ ] rope\n- [ ] lamp" });
    const theirs = await open(page.url(), noa, PHONE);
    await mark(page);
    await box(page, "lamp").check();
    await expect(page.getByText(/ticked “lamp” \(1 of 2\)/)).toBeVisible();
    expect(await isSame(page)).toBe(true);
    await comeBack(theirs);
    await expect(box(theirs, "lamp")).toBeChecked();
    await expect(box(theirs, "rope")).not.toBeChecked();
    await box(theirs, "lamp").uncheck();
    await comeBack(page);
    await expect(box(page, "lamp")).not.toBeChecked();
  });

  it("takes boxes that are ticked faster than the site answers, one after the other", async () => {
    const page = await see("Pack", { body: "- [ ] rope\n- [ ] lamp\n- [ ] map" });
    for (const one of ["rope", "lamp", "map"]) await box(page, one).click();
    await box(page, "lamp").click();
    await expect(page.getByText(/2 of 3/)).toBeVisible();
    const checked = () =>
      page.getByRole("checkbox").evaluateAll((all: HTMLInputElement[]) => all.map((b) => b.checked));
    await expect.poll(checked).toEqual([true, false, true]);
    await page.reload();
    expect(await checked()).toEqual([true, false, true]);
  });

  it("has boxes that stay as they are when they cannot be ticked", async () => {
    mayLog(/409/);
    const key = await issue("Pack", { body: "- [ ] rope" });
    const page = await open(`/issues/${key}`, mika);
    await changed(key, { body: "- [ ] lamp" });
    await box(page, "rope").click();
    await expect(said(page)).toHaveText(/changed/);
    await expect(box(page, "lamp")).not.toBeChecked();
    await page.context().clearCookies();
    await box(page, "lamp").click();
    await expect(said(page)).toHaveText(/you are signed out/);
    await expect(box(page, "lamp")).not.toBeChecked();
  });

  it("takes another state or priority as soon as it is chosen, and the old one back", async () => {
    const page = await see("Mend the sail");
    await mark(page);
    await state(page).click();
    await press(centre(page), "In progress");
    await expect(said(page)).toHaveText(/ is now in “In progress”/);
    await expect(state(page)).toHaveText("In progress");
    await fact(page, "Priority").click();
    await press(right(page), "Urgent");
    await expect(page.getByText("You set its priority to urgent")).toBeVisible();
    await expect(centre(page).locator(".tag", { hasText: "Urgent" })).toBeVisible();
    expect(await isSame(page)).toBe(true);

    await state(page).click();
    await press(centre(page), "Done");
    await press(said(page), "Undo");
    await expect(said(page)).toHaveText(/Undone/);
    await expect(state(page)).toHaveText("In progress");
    // The way back leads to where one came from, and not through all that was changed.
    await page.goto("/p/Harbor/issues?issues.state=in_progress");
    await expect(page.locator("main .is-list .row")).toContainText("Mend the sail");
  });

  it("has the line that says what was done above the field in which one writes then", async () => {
    const key = await issue("Mend the sail", { project: "Harbor", key: "HAR", body: "It is torn.\n\n".repeat(30) });
    const page = await open(`/issues/${key}`, mika, PHONE);
    await state(page).click();
    await press(centre(page), "In progress");
    await expect(said(page)).toHaveText(/ is now in “In progress”/);
    await page.getByRole("navigation").last().getByRole("link", { name: "Comment" }).click();
    await expect(comment(page)).toBeFocused();
    const between = () =>
      page.evaluate(() => {
        const [line, field] = [".toast", ".writer"].map((one) => document.querySelector(one)!.getBoundingClientRect());
        return Math.round(field!.top - line!.bottom);
      });
    await expect.poll(between, { timeout: 5000 }).toBe(12); // The line goes by itself soon after.
    // It stays where it is while a finger is on it, although that takes the focus from the field.
    await said(page).getByRole("button", { name: "Undo" }).click({ delay: 200 });
    await expect(state(page)).toHaveText("Not begun");
  });

  it("is talked about: a comment is written, answered, corrected and deleted", async () => {
    const page = await see("Name the boat");
    await mark(page);
    await comment(page).fill("What about Lantern?");
    await press(page, "Comment");
    const first = article(page, "What about Lantern?").first();
    await expect(first).toBeVisible();
    await expect(first.getByRole("time")).not.toHaveAttribute("title", /UTC$/); // but the reader's own time
    await expect(comment(page)).toHaveValue("");

    await first.getByText("Reply").first().click();
    await first.getByRole("textbox", { name: /^Reply to/ }).fill("Or Anchor.");
    await press(first, "Reply");
    const answer = first.getByRole("article");
    await expect(answer.getByRole("paragraph")).toHaveText("Or Anchor.");
    await expect(first.getByRole("textbox", { name: /^Reply to/ })).toBeHidden();

    const ways = answer.getByLabel("What can be done with the comment of You");
    await ways.click();
    await follow(answer, "Edit");
    const field = answer.getByRole("textbox", { name: "Comment" });
    await expect(field).toBeFocused();
    await field.fill("Or Lighthouse.");
    await press(answer, "Save");
    await expect(answer.getByRole("paragraph")).toHaveText("Or Lighthouse.");
    await expect(answer.getByText("edited")).toBeVisible();
    await ways.click();
    await answer.getByText("Delete").first().click();
    await press(answer, "Delete");
    await expect(answer).toHaveCount(0);
    await expect(first).toBeVisible();
    expect(await isSame(page), "all of it on the same page").toBe(true);
  });

  it("has the caret in the field for an answer as soon as that opens, and at its word again when one gives up", async () => {
    const key = await issue("Paint the hull");
    await signedJson(await agent(), "POST", `/api/v1/issues/${key}/comments`, { body: "Red or blue?" });
    const page = await open(`/issues/${key}`, mika);
    const first = article(page, "Red or blue?").first();
    const reply = first.locator("summary").filter({ hasText: "Reply" });
    const words = first.getByRole("textbox", { name: /^Reply to/ });
    await reply.click();
    await page.keyboard.type("Yes and no");
    await expect(words).toHaveValue("Yes and no");
    await press(first, "Cancel");
    await expect(words).toBeHidden();
    await expect(reply).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(words).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(words).toBeHidden();
    await expect(reply).toBeFocused();
  });

  it("has the caret at the end of a comment that one corrects, and Escape leaves it as it was", async () => {
    const page = await see("Name the ferry");
    await comment(page).fill("What about Lantern?\n\nOr Anchor.");
    await press(page, "Comment");
    const mine = article(page, "What about Lantern?").first();
    const ways = mine.getByLabel("What can be done with the comment of You");
    const edit = async () => {
      await ways.click();
      await follow(mine, "Edit");
      await expect(field).toBeFocused();
    };
    const field = mine.getByRole("textbox", { name: "Comment" });
    const caret = () => field.evaluate((one: HTMLTextAreaElement) => [one.selectionStart, one.selectionEnd]);
    await edit();
    // One mostly adds to it, or mends its last words.
    expect(await caret()).toEqual([31, 31]);
    await page.keyboard.type(" Or Buoy.");
    await expect(field).toHaveValue("What about Lantern?\n\nOr Anchor. Or Buoy.");
    // Something is written: Escape throws nothing away.
    await page.keyboard.press("Escape");
    await expect(field).toBeVisible();
    await follow(mine, "Cancel");
    await expect(field).toBeHidden();
    await expect(ways).toBeFocused();

    // Nothing is changed: Escape is Cancel, and the keys are where they came from.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(field).toBeFocused();
    expect(await caret()).toEqual([31, 31]);
    await page.keyboard.press("Escape");
    await expect(field).toBeHidden();
    await expect(mine.getByRole("paragraph").first()).toHaveText("What about Lantern?");
    await expect(ways).toBeFocused();
    // The page was loaded with the field in it: the caret is at the end there too.
    await page.goto(`${new URL(page.url()).pathname}?edit=${(await mine.getAttribute("id"))!.slice(2)}`);
    await expect(field).toBeFocused();
    expect(await caret()).toEqual([31, 31]);
  });

  it("keeps the keys among its comments when one of them is deleted with the keyboard", async () => {
    const key = await issue("Paint the mast");
    const api = `/api/v1/issues/${key}/comments`;
    const first = (await (await signedJson(await agent(), "POST", api, { body: "Red or blue?" })).json()) as {
      id: string;
    };
    for (const body of ["Red.", "Blue."]) await signedJson(await agent(), "POST", api, { body, reply_to: first.id });
    const page = await open(`/issues/${key}`, mika);
    const menu = (words: string) =>
      article(page, words).last().getByLabel("What can be done with the comment of laptop").last();
    const remove = async (words: string) => {
      await menu(words).focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await expect(article(page, words).last().getByRole("button", { name: "Delete" })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(article(page, words)).toHaveCount(0);
    };
    // The next answer; then, with the last one gone, what it answered.
    await remove("Red.");
    await expect(menu("Blue.")).toBeFocused();
    await remove("Blue.");
    await expect(menu("Red or blue?")).toBeFocused();
  });

  it("gets labels, known ones and new ones, and loses them", async () => {
    await issue("Paint the boat", { labels: ["outside"] });
    const page = await see("Mend the sail");
    const labels = fact(page, "Labels");
    await labels.click();
    await right(page).getByRole("checkbox", { name: "outside" }).check();
    await right(page).getByRole("textbox", { name: "A new label" }).fill("sails");
    await press(right(page), "Save");
    await expect(labels).toHaveText("outside, sails");
    await labels.click();
    await right(page).getByRole("checkbox", { name: "outside" }).uncheck();
    await press(right(page), "Save");
    await expect(labels).toHaveText("sails");
  });

  it("has the labels, too, that are ticked while those of the same menu are on their way, but for those given up", async () => {
    await issue("Paint the boat", { labels: ["outside", "paint", "sails"] });
    const page = await see("Mend the sail");
    const labels = fact(page, "Labels");
    const tick = (name: string) => right(page).getByRole("checkbox", { name });
    const beside = () => centre(page).getByRole("heading", { name: "Mend the sail" }).click();
    await labels.click();
    await tick("outside").check();
    let goOn = await hold(page, /\/issues\/HAR-\d+$/);
    await beside();
    await expect(tick("outside")).toBeHidden();
    await labels.click();
    await tick("paint").check();
    await beside();
    await expect(tick("paint")).toBeHidden();
    goOn();
    await expect(labels).toHaveText("outside, paint");
    await page.reload();
    await expect(labels).toHaveText("outside, paint");

    await labels.click();
    await tick("paint").uncheck();
    goOn = await hold(page, /\/issues\/HAR-\d+$/);
    await beside();
    await expect(tick("paint")).toBeHidden();
    await labels.click();
    await tick("sails").check();
    await page.keyboard.press("Escape");
    await expect(tick("sails")).toBeHidden();
    goOn();
    await expect(labels).toHaveText("outside");
    await labels.click();
    await expect(tick("sails"), "what was given up is not shown").not.toBeChecked();
    await expect(tick("paint")).not.toBeChecked();
    await expect(tick("outside")).toBeChecked();
  });

  it("has the labels that are ticked when their menu closes, and those from before when one gives up", async () => {
    await issue("Paint the boat", { labels: ["outside", "paint"] });
    const page = await see("Mend the sail");
    const labels = fact(page, "Labels");
    const tick = (name: string) => right(page).getByRole("checkbox", { name });
    const beside = () => centre(page).getByRole("heading", { name: "Mend the sail" }).click();
    await labels.click();
    await tick("outside").check();
    await beside();
    await expect(labels, "a press beside it closes it, as it does a menu that one picks from").toHaveText("outside");
    await page.reload();
    await expect(labels).toHaveText("outside");

    await labels.click();
    await tick("paint").check();
    await tick("outside").uncheck();
    await page.keyboard.press("Escape");
    await expect(tick("paint")).toBeHidden();
    await expect(labels).toBeFocused();
    await labels.click();
    await expect(tick("paint"), "what is not so is not shown").not.toBeChecked();
    await expect(tick("outside")).toBeChecked();
    await expect(labels).toHaveText("outside");

    await right(page).getByRole("textbox", { name: "A new label" }).fill("sails");
    await labels.click(); // on what has opened it
    await expect(labels).toHaveText("outside, sails");

    // What does not arrive is in sight again, and is said.
    mayLog(/Failed to load resource|ERR_FAILED/);
    await page.route(/\/issues\/HAR-\d+$/, (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await labels.click();
    await tick("paint").check();
    await beside();
    await expect(said(page)).toContainText("No answer from the site");
    await expect(tick("paint")).toBeVisible();
    await expect(tick("paint")).toBeChecked();
    await expect(labels).toHaveText("outside, sails");
  });

  it("hands over the name of its branch", async () => {
    const page = await see("Mend the sail", { branch: "mend-the-sail" });
    await press(right(page), "Copy");
    await expect(right(page).getByRole("button", { name: "Copied" })).toBeVisible();
    await comment(page).focus();
    await page.keyboard.press("ControlOrMeta+V");
    await expect(comment(page)).toHaveValue("mend-the-sail");
  });

  it("waits for a decision when the owner says so", async () => {
    const page = await see("Choose a colour", { body: "Red or blue." });
    await press(right(page), "Put on my list");
    await page.getByRole("textbox", { name: "Write your answer" }).fill("Blue.");
    await press(page, "Answer");
    await expect(said(page)).toHaveText(/is answered/);
    await expect(article(page, "Blue.")).toBeVisible();
    await expect(right(page).getByRole("button", { name: "Put on my list" })).toBeVisible();
    await press(said(page), "Undo");
    await expect(article(page, "Blue.")).toHaveCount(0);
  });

  it("can say again what it said before somebody rewrote it", async () => {
    const key = await issue("Plan the trip", { body: "Sail on Monday." });
    await changed(key, { body: "Sail on Friday." });
    const page = await open(`/issues/${key}`, mika);
    await follow(page, "What it said before");
    await expect(page.locator("ins")).toHaveText("Sail on Friday.");
    await expect(page.locator("del")).toHaveText("Sail on Monday.");
    await press(page, "Put this back");
    await expect(page.getByRole("paragraph").filter({ hasText: "Sail on Monday." })).toBeVisible();
  });

  it("leaves open what the person has opened when an agent changes something there", async () => {
    const [rope, key] = [await issue("Buy a rope"), await issue("Get ready")];
    const page = await open(`/issues/${key}`, mika);
    await comment(page).fill("I am still writing");
    await comment(page).blur();
    await changed(key, { blocked_by: [rope], state: "in_review" });
    await comeBack(page);
    await expect(right(page).getByRole("link", { name: /Buy a rope/ })).toBeVisible();
    await expect(state(page)).toHaveText("In review");
    await expect(comment(page)).toHaveValue("I am still writing");
  });

  it("shows the question as it is now, when an agent has changed it before the owner decides", async () => {
    mayLog(/409/);
    const key = await issue("Buy paint", { decision: "Red or blue?", choices: ["Red", "Blue"] });
    const page = await open(`/issues/${key}`, mika);
    await reworded(key, "Green or blue?");
    await choose(centre(page), "Blue");
    await expect(said(page)).toHaveText(/changed/);
    await expect(centre(page).getByText("Green or blue?").first()).toBeVisible();
    await choose(centre(page), "Blue");
    await expect(said(page)).toHaveText(/is answered/);
    await expect(centre(page).getByText("Waits for your decision")).toHaveCount(0);
  });

  it("loses a question that was decided elsewhere, while the person writes an answer to another one", async () => {
    const key = await issue("Buy paint", { decision: "Red or blue?", choices: ["Red", "Blue"] });
    await signedJson(await agent(), "POST", `/api/v1/issues/${key}/comments`, { body: "How much?", ask: true });
    const page = await open(`/issues/${key}`, mika);
    const answer = page.getByRole("textbox", { name: "Write your answer" });
    await answer.fill("Three");
    const phone = await open(`/issues/${key}`, await elsewhere(mika), PHONE);
    await choose(centre(phone), "Blue");
    await expect(centre(phone).getByRole("button", { name: /Blue/ })).toHaveCount(0);
    // They are in the middle of a word: nothing changes then, and the site takes the answer all the same.
    await comeBack(page);
    await expect(answer).toBeFocused();
    await page.keyboard.type(" cans.");
    await expect(answer).toHaveValue("Three cans.");
    await page.getByRole("button", { name: "Answer", exact: true }).last().click();
    await expect(article(page, "Three cans.").first()).toBeVisible();
    await expect(centre(page).getByText("Waits for your decision")).toHaveCount(0);
  });

  it("has parts and links, and may wait for another issue", async () => {
    const [rope, key] = [await issue("Buy a rope"), await issue("Get ready")];
    const page = await open(`/issues/${key}`, mika);
    await follow(page, "Add a part");
    await page.getByRole("textbox", { name: "Title" }).fill("Fill the tank");
    await press(page, "Create");
    await expect(page.getByRole("heading", { name: "Fill the tank" })).toBeVisible();
    await right(page)
      .getByRole("link", { name: /Get ready/ })
      .click();
    await expect(centre(page).getByRole("link", { name: /Fill the tank/ })).toBeVisible();

    await right(page).getByText("Add a link").click();
    await page.getByRole("textbox", { name: "Address" }).fill("https://example.com/tides");
    await page.getByRole("textbox", { name: "What it is called" }).fill("Tides");
    await press(right(page), "Add");
    const link = right(page).getByRole("link", { name: /Tides/ });
    await expect(link).toHaveAttribute("href", "https://example.com/tides");

    await right(page).getByText("Link an issue").click();
    await page.getByRole("combobox", { name: "How they belong together" }).selectOption("Blocked by");
    const other = page.getByRole("combobox", { name: "Issue", exact: true });
    const suggested = () => other.evaluate((field: HTMLInputElement) => [...field.list!.options].map((o) => o.value));
    mayLog(/Failed to load resource/);
    await page.route(/\/issues\/options\?/, (route) => route.abort(), { times: 1 });
    await other.focus();
    await other.blur();
    expect(await suggested()).toEqual([]); // They did not come, so they are asked for the next time.
    await other.fill(rope);
    await expect.poll(suggested).toContain(`${rope} Buy a rope`);
    expect(await suggested()).not.toContain(`${key} Get ready`);
    await press(right(page), "Add");
    await expect(right(page).getByRole("link", { name: /Buy a rope/ })).toBeVisible();
    await press(right(page), `Take off: ${rope}`);
    await expect(said(page)).toHaveText(new RegExp(`^${rope} is not linked any more`));
    await press(said(page), "Undo");
    await expect(right(page).getByRole("link", { name: /Buy a rope/ })).toBeVisible();
    await press(right(page), "Take off: https://example.com/tides");
    await expect(link).toHaveCount(0);
  });

  it("is linked with another one from the keyboard, in the way that changes least, and a wrong key is corrected in its field", async () => {
    mayLog(/Failed to load resource/); // the 404 of an issue that there is not
    const [rope, key] = [await issue("Splice a rope"), await issue("Rig the mast")];
    const page = await open(`/issues/${key}`, mika);
    const opener = right(page).getByText("Link an issue");
    await opener.focus();
    await page.keyboard.press("Enter");
    const how = page.getByRole("combobox", { name: "How they belong together" });
    await expect(how, "what says least of the two comes first").toHaveValue("related");
    const other = page.getByRole("combobox", { name: "Issue", exact: true });
    // Playwright's WebKit gives the Enter in a field that suggests something to its suggestions, and sends nothing.
    const add = () => (BROWSER === "webkit" ? press(right(page), "Add") : page.keyboard.press("Enter"));
    await other.focus();
    await page.keyboard.type("HAR-99999");
    await add();
    await expect(said(page)).toContainText("There is no issue HAR-99999.");
    await expect(other, "which has to be corrected").toBeFocused();
    await expect(other).toHaveValue("HAR-99999");
    await other.fill(rope);
    await add();
    const together = right(page).getByRole("region", { name: "What belongs to it" });
    await expect(together.getByRole("link", { name: /Splice a rope/ })).toBeVisible();
    await expect(together.getByRole("heading", { name: "Related to" })).toBeVisible();
    await expect(together.getByRole("heading", { name: "Blocked by" })).toHaveCount(0);
    await expect(opener, "the keys go on where they were").toBeFocused();
  });

  it("is deleted without a question, and brought back from the same line", async () => {
    const page = await see("Sell the boat");
    await press(right(page), "Delete the issue");
    await expect(page.getByRole("heading", { name: "Issues", exact: true })).toBeVisible();
    const row = page.locator("main .is-list .row", { hasText: "Sell the boat" });
    await expect(row).toHaveCount(0);
    await press(said(page), "Undo");
    await expect(row).toBeVisible();
  });

  it("stays on the screen when somebody else deletes it, with what is being written", async () => {
    mayLog(/404/);
    const page = await see("Sell the boat");
    await comment(page).fill("Not yet!");
    const theirs = await open(page.url(), noa);
    await press(right(theirs), "Delete the issue");
    await expect(theirs.getByRole("heading", { name: "Issues", exact: true })).toBeVisible();
    await comeBack(page);
    await press(page, "Comment");
    await expect(said(page)).toHaveText("There is no such issue (any more).");
    await expect(comment(page)).toHaveValue("Not yet!");
  });

  it("has on a phone in one column all that stands beside it elsewhere, and what one does at the lower edge", async () => {
    const key = await issue("Mend the sail", { body: "It is **torn**.", milestone: undefined, branch: "sail" });
    await issue("Buy cloth", { parent: key });
    const page = await open(`/issues/${key}`, mika, PHONE);
    const order = ["Mend the sail", "It is torn.", "Buy cloth", "Priority", "Link an issue", "Delete the issue"];
    const tops = [];
    for (const words of order) tops.push((await centre(page).getByText(words).first().boundingBox())!.y);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    const dock = page.getByRole("navigation").last();
    await dock.getByRole("link", { name: "Comment" }).click();
    await expect(comment(page)).toBeInViewport();
    await expect(comment(page)).toBeFocused();
    await dock.getByRole("link", { name: "Edit" }).click();
    await expect(page.getByRole("textbox", { name: "Description" })).toBeFocused();
    await follow(page, "Cancel");
    await expect(page.getByRole("heading", { name: "Mend the sail" })).toBeVisible();
  });

  it("works in a browser without scripts", async () => {
    const page = await open(`/issues/${await issue("Mend the sail", { body: "- [ ] cloth" })}`, mika, {
      javaScriptEnabled: false,
    });
    await state(page).click();
    await press(centre(page), "In progress");
    await expect(said(page)).toHaveText(/ is now in “In progress”/);
    await comment(page).fill("Without a script");
    await press(page, "Comment");
    await expect(article(page, "Without a script")).toBeVisible();
    // What would do nothing without one is not offered.
    await expect(page.getByRole("button", { name: "Preview" })).toHaveCount(0);
    await follow(page, "Edit");
    await page.getByRole("textbox", { name: "Description" }).fill("- [x] cloth");
    await press(page, "Save");
    await expect(page.getByRole("checkbox")).toBeChecked();
  });
});
