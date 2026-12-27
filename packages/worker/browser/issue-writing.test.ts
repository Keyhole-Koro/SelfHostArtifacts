/** Writing in an issue: what is kept until it is sent, a look beforehand, pictures, and two people at the same text. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { answered, comeBack, expect, hold, mayLog, open, signIn } from "./browser.ts";
import { centre, follow, press, right, said } from "./project.ts";
import { changed, elsewhere, issue, type Person, person, reworded } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa", "root");
});

const see = async (title: string, more = {}) => open(`/issues/${await issue(title, more)}`, mika);
const comment = (page: Page) => page.getByRole("textbox", { name: "Comment" });
const description = (page: Page) => page.getByRole("textbox", { name: "Description" });
/** What somebody else has written into the description meanwhile. */
const theirs = (page: Page) => page.locator("[data-clash] pre");
const paragraph = (page: Page, words: string) => page.getByRole("paragraph").filter({ hasText: words });

const send = (page: Page) => press(page, "Comment");
const save = (page: Page) => press(page, "Save");
async function rewrite(page: Page, words: string): Promise<void> {
  await follow(page, "Edit");
  await description(page).fill(words);
}

/** A picture as a phone or a screenshot tool hands it over, and one of a kind that not every browser shows. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const BITMAP = Buffer.from(
  "Qk06AAAAAAAAADYAAAAoAAAAAQAAAAEAAAABABgAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAyFAoAA==",
  "base64",
);
const picture = (name: string) => ({ name, mimeType: "image/png", buffer: PNG });

/** Pastes a picture, and what the clipboard has beside it. Returns whether that is left to the browser. */
const paste = (page: Page, name: string, text = "") =>
  comment(page).evaluate(
    (area, { name, text, data }) => {
      const files = new DataTransfer();
      files.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: "image/png" }));
      if (text) files.setData("text/plain", text);
      return area.dispatchEvent(new ClipboardEvent("paste", { clipboardData: files, bubbles: true, cancelable: true }));
    },
    { name, text, data: PNG.toString("base64") },
  );

describe("what is written in an issue", () => {
  it("is kept until it is sent", async () => {
    mayLog(/Failed to load resource/);
    const page = await see("Write a song");
    await comment(page).fill("It begins with the sea");
    await page.reload();
    await expect(comment(page)).toHaveValue("It begins with the sea");
    await page.context().setOffline(true);
    await send(page);
    // The words stay where they were written, with a way to try again.
    await expect(said(page)).toHaveText("No answer from the site: this may not have arrived.Try again");
    await expect(page.locator(".toast")).toHaveCount(0);
    await page.context().setOffline(false);
    await page.context().clearCookies();
    await send(page);
    await expect(said(page)).toHaveText(/you are signed out\. What you wrote is kept/);
    const { pathname } = new URL(page.url());
    const signIn = said(page).getByRole("link", { name: "Sign in" });
    await expect(signIn).toHaveAttribute("href", `/auth/login?next=${encodeURIComponent(pathname)}`);
    await expect(comment(page)).toHaveValue("It begins with the sea");
  });

  it("is sent all the same when the person has signed in again meanwhile, whose forms have another token then", async () => {
    mayLog(/403/);
    const page = await see("Write a song");
    await comment(page).fill("It begins with the sea");
    await signIn(page.context(), await elsewhere(mika));
    await send(page);
    await expect(page.getByRole("article")).toHaveText(/It begins with the sea/);
    await expect(comment(page)).toHaveValue("");
  });

  it("is kept with the text that it was made from, when it is a description", async () => {
    const key = await issue("Plan the trip", { body: "Sail on Monday." });
    const page = await open(`/issues/${key}`, mika);
    await rewrite(page, "Sail on Tuesday.");
    // As it has been kept in people's browsers since there are issues.
    const kept = await page.evaluate((name) => localStorage.getItem(name), `issues:draft:body:${key}`);
    expect(JSON.parse(kept!)).toEqual({ text: "Sail on Tuesday.", base: "Sail on Monday." });
    await page.reload();
    await expect(description(page)).toHaveValue("Sail on Tuesday.");
    await save(page);
    await expect(paragraph(page, "Sail on Tuesday.")).toBeVisible();
    await expect(description(page)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Go on editing" })).toHaveCount(0);
  });

  it("is found again by whoever has left it in the middle", async () => {
    const page = await see("Plan the trip", { body: "Sail on Monday." });
    const goOn = page.getByRole("link", { name: "Go on editing" });
    await rewrite(page, "Sail on Tuesday.");
    await page.getByRole("textbox", { name: "Title" }).fill("Plan the long trip");
    await page.goBack();
    await expect(paragraph(page, "Sail on Monday.")).toBeVisible();
    await goOn.click();
    await expect(description(page)).toHaveValue("Sail on Tuesday.");
    await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Plan the long trip");
    await save(page);
    await expect(page.getByRole("heading", { name: "Plan the long trip" })).toBeVisible();
    await expect(goOn).toHaveCount(0);
  });

  it("is kept with the question that it answers, also when that is asked in other words meanwhile", async () => {
    const key = await issue("Buy paint", { decision: "Red or blue?", choices: ["Red", "Blue"] });
    const page = await open(`/issues/${key}`, mika);
    const words = page.getByRole("textbox", { name: "Write your answer" });
    await page.getByText("Write another answer").click();
    await words.fill("Like the sky.");
    await page.reload();
    await expect(words).toHaveValue("Like the sky.");
    await reworded(key, "Green or blue?");
    await page.reload();
    await expect(page.getByText("Green or blue?").first()).toBeVisible();
    await expect(words).toHaveValue("Like the sky.");
  });

  it("is forgotten when it is given up", async () => {
    const page = await see("Plan the trip", { body: "Sail on Monday." });
    await rewrite(page, "Sail on Tuesday.");
    await follow(page, "Cancel");
    await expect(paragraph(page, "Sail on Monday.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Go on editing" })).toHaveCount(0);
    await follow(page, "Edit");
    await expect(description(page)).toHaveValue("Sail on Monday.");
    await follow(page, "Cancel");

    await comment(page).fill("What about Friday?");
    await send(page);
    const said = page.getByRole("article");
    await said.getByText("Reply").first().click();
    const reply = said.getByRole("textbox", { name: /^Reply to/ });
    await reply.fill("Better not");
    await press(said, "Cancel");
    await expect(reply).toBeHidden();
    await page.reload();
    await said.getByText("Reply").first().click();
    await expect(reply).toHaveValue("");
  });

  it("is for the next comment when it was written while the one before was on its way, in the field that stays open", async () => {
    const page = await see("Plan the picnic");
    await comment(page).fill("What about Friday?");
    await send(page);
    const said = page.getByRole("article").first();
    await said.locator("summary").filter({ hasText: "Reply" }).click();
    const reply = said.getByRole("textbox", { name: /^Reply to/ });
    const goOn = await hold(page, /\/comments$/);
    await page.keyboard.type("Yes.");
    await page.keyboard.press("Control+Enter");
    await page.keyboard.type("\nAnd bring bread.");
    goOn();
    await expect(said.getByRole("article").getByRole("paragraph")).toHaveText("Yes.");
    await expect(reply).toHaveValue("And bring bread.");
    await expect(reply).toBeFocused();
    await page.keyboard.press("Control+Enter");
    await expect(said.getByRole("article")).toHaveCount(2);
    await expect(said.getByRole("article").last().getByRole("paragraph")).toHaveText("And bring bread.");
    await expect(reply).toBeHidden();
  });

  it("stays whole when it is a description that was written on in while its save was on its way", async () => {
    const key = await issue("Plan the trip", { body: "Sail on Monday." });
    const page = await open(`/issues/${key}`, mika);
    await rewrite(page, "Sail on Tuesday.");
    const goOn = await hold(page, new RegExp(`/issues/${key}$`));
    await page.keyboard.press("Control+Enter");
    await page.keyboard.type(" At noon.");
    goOn();
    await expect(paragraph(page, "Sail on Tuesday.")).toBeVisible();
    // What is left is a change of what the site has now, and not the end of a sentence alone.
    const kept = await page.evaluate((name) => localStorage.getItem(name), `issues:draft:body:${key}`);
    expect(JSON.parse(kept!)).toEqual({ text: "Sail on Tuesday. At noon.", base: "Sail on Tuesday." });
    await follow(page, "Go on editing");
    await expect(description(page)).toHaveValue("Sail on Tuesday. At noon.");
    await save(page);
    await expect(paragraph(page, "Sail on Tuesday. At noon.")).toBeVisible();
    await expect(description(page)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Go on editing" })).toHaveCount(0);
  });

  it("stays whole when it is one’s own comment that was written on in while its save was on its way", async () => {
    const page = await see("Name the ferry");
    await comment(page).fill("What about Lantern?");
    await send(page);
    const mine = page.getByRole("article").filter({ hasText: "What about Lantern?" }).first();
    const field = mine.getByRole("textbox", { name: "Comment" });
    const edit = async () => {
      await mine.getByLabel("What can be done with the comment of You").click();
      await follow(mine, "Edit");
      await expect(field).toBeFocused();
    };
    await edit();
    await page.keyboard.type(" Or Anchor.");
    const goOn = await hold(page, /\/comments\/[^/]+$/);
    await page.keyboard.press("Control+Enter");
    await page.keyboard.type(" Or Buoy.");
    goOn();
    await expect(mine.getByRole("paragraph")).toHaveText("What about Lantern? Or Anchor.");
    await edit();
    await expect(field).toHaveValue("What about Lantern? Or Anchor. Or Buoy.");
    await press(mine, "Save");
    await expect(mine.getByRole("paragraph")).toHaveText("What about Lantern? Or Anchor. Or Buoy.");
  });

  it("stays where it is when the site does not take it, which says why for some seconds", async () => {
    mayLog(/40\d|502/);
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto(`/issues/${await issue("Get ready")}`);
    await right(page).getByText("Link an issue").click();
    const other = page.getByRole("combobox", { name: "Issue", exact: true });
    await other.fill("HAR-9999");
    await other.press("Enter");
    await expect(said(page)).toHaveText(/HAR-9999|no such issue/);
    await page.clock.runFor(10_000);
    await expect(said(page)).toHaveCount(0);
    await expect(other).toHaveValue("HAR-9999");
    // From something between here and the site.
    const broken = { status: 502, contentType: "text/html", body: "<h1>Bad gateway</h1>" };
    await page.route(page.url(), (route) => route.fulfill(broken));
    await other.press("Enter");
    await expect(said(page)).toHaveText("It did not work (502). Try again.");
  });

  it("can be looked at beforehand", async () => {
    mayLog(/Failed to load resource/);
    const page = await see("Write a song");
    const look = page.getByRole("button", { name: "Preview" });
    await comment(page).fill("It begins with the **sea**.");
    await page.context().setOffline(true);
    await look.click();
    await expect(said(page)).toHaveText("No answer from the site. Check your connection.");
    await expect(comment(page)).toBeVisible();
    await page.context().setOffline(false);
    await look.click();
    await expect(page.getByRole("strong")).toHaveText("sea");
    await expect(comment(page)).toBeHidden();
    await page.getByRole("button", { name: "Write" }).click();
    await expect(comment(page)).toBeFocused();
    await look.click();
    await send(page);
    await expect(page.getByRole("article")).toHaveText(/It begins with the sea\./);
    await expect(comment(page)).toHaveValue("");

    await look.click();
    await expect(comment(page)).toBeHidden();
    await send(page); // but there is nothing to send, and the browser shows where it is missing
    await expect(comment(page)).toBeFocused();
    await page.context().clearCookies();
    await look.click();
    await expect(said(page)).toHaveText(/you are signed out/);
  });

  it("is looked at when the button is clicked twice, too, which then leads back to the text", async () => {
    const page = await see("Write a song");
    await comment(page).fill("It begins with the **sea**.");
    const both = answered(page, /\/issues\/preview$/, 2);
    await page.getByRole("button", { name: "Preview" }).dblclick();
    await both;
    await expect(page.getByRole("strong")).toHaveText("sea");
    await page.getByRole("button", { name: "Write" }).click();
    await expect(comment(page)).toBeFocused();
    await expect(page.getByRole("button", { name: "Preview" })).toBeVisible();
  });

  it("has room to grow where the browser does not see to it by itself", async () => {
    const page = await open("about:blank", mika);
    await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS) as (...asked: string[]) => boolean;
      CSS.supports = (...asked: string[]) => asked[0] !== "field-sizing" && supports(...asked);
    });
    await page.goto(`/issues/${await issue("Write a song", { body: "la\n".repeat(20) })}`);
    const height = (area = comment(page)) => area.evaluate((it) => Number.parseFloat(it.style.height));
    const empty = await height();
    await comment(page).fill("la\n".repeat(10));
    expect(await height()).toBeGreaterThan(empty + 100);
    await comment(page).fill("la\n".repeat(200));
    expect(await height()).toBeCloseTo(0.7 * page.viewportSize()!.height);
    await follow(page, "Edit");
    await expect(description(page)).toBeVisible();
    await expect.poll(() => height(description(page))).toBeGreaterThan(empty + 200);
  });
});

describe("a picture in an issue", () => {
  it("is pasted, dropped or picked", async () => {
    const page = await see("Draw the boat");
    await comment(page).focus();
    await paste(page, "sketch.png");
    await expect(comment(page)).toHaveValue(/^!\[sketch\]\(\/issues\/files\//);
    await comment(page).drop({ files: picture("map.png") });
    await expect(comment(page)).toHaveValue(/!\[map\]\(\/issues\/files\//);
    const picked = page.waitForEvent("filechooser");
    await page.getByTitle("Add a picture").click();
    await (await picked).setFiles(picture("photo.png"));
    await expect(comment(page)).toHaveValue(/!\[photo\]\(\/issues\/files\//);
    await send(page);
    await expect(page.getByRole("img", { name: "sketch" })).toHaveJSProperty("naturalWidth", 1);
    await expect(page.getByRole("img", { name: "photo" })).toBeVisible();
  });

  it("goes where the person is writing, who can go on while it is on its way", async () => {
    const page = await see("Draw the harbor");
    const goOn = await hold(page, /\/issues\/files\?/);
    await comment(page).fill("Before and after");
    await comment(page).evaluate((area: HTMLTextAreaElement) => area.setSelectionRange(6, 10));
    await comment(page).drop({ files: [picture("map.png"), picture("[old] rope.png")] });
    await expect(comment(page)).toHaveValue(
      "Before\n![Uploading map.png (1)…]()\n![Uploading old rope.png (2)…]()\n after",
    );
    await page.keyboard.type("Then");
    goOn();
    const link = String.raw`\(/issues/files/[0-9a-f]{64}\.png\)`;
    await expect(comment(page)).toHaveValue(
      new RegExp(`^Before\n!\\[map\\]${link}\n!\\[old rope\\]${link}\nThen after$`),
    );
    await page.keyboard.type("!");
    await expect(comment(page)).toHaveValue(/\nThen! after$/);
  });

  it("does not move the person who goes on before it", async () => {
    const page = await see("Draw the harbor");
    const goOn = await hold(page, /\/issues\/files\?/);
    await comment(page).focus();
    await comment(page).drop({ files: picture("map.png") });
    await comment(page).evaluate((area: HTMLTextAreaElement) => area.setSelectionRange(0, 0));
    await page.keyboard.type("Look");
    goOn();
    await expect(comment(page)).toHaveValue(/^Look!\[map\]\(\/issues\/files\//);
    await page.keyboard.type(" here: ");
    await expect(comment(page)).toHaveValue(/^Look here: !\[map\]\(\/issues\/files\//);
  });

  it("leaves nothing behind when it does not arrive, and takes nothing along", async () => {
    mayLog(/Failed to load resource/);
    const page = await see("Draw the harbor");
    const goOn = await hold(page, /\/issues\/files\?/);
    await comment(page).fill("Look:");
    await comment(page).drop({ files: picture("map.png") });
    await page.keyboard.press("Backspace"); // the new line behind it
    await page.keyboard.type(" and so on");
    await expect(comment(page)).toHaveValue("Look:\n![Uploading map.png (1)…]() and so on");
    await page.context().setOffline(true);
    goOn();
    await expect(comment(page)).toHaveValue("Look:\n and so on");
    await page.keyboard.type(".");
    await expect(comment(page)).toHaveValue("Look:\n and so on.");
  });

  it("arrives before the comment is sent, once, however fast the person is", async () => {
    const page = await see("Draw the harbor");
    const goOn = await hold(page, /\/issues\/files\?/);
    await comment(page).drop({ files: picture("map.png") });
    await comment(page).press("ControlOrMeta+Enter");
    await comment(page).press("ControlOrMeta+Enter");
    goOn();
    await expect(page.getByRole("img", { name: "map" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("article")).toHaveCount(1);
  });

  it("becomes a JPEG when it is of another kind, and what is none is refused", async () => {
    mayLog(/Failed to load resource/);
    const page = await see("Draw the boat");
    await comment(page).drop({ files: { name: "boat.bmp", mimeType: "image/bmp", buffer: BITMAP } });
    await expect(comment(page)).toHaveValue(/^!\[boat\]\(\/issues\/files\/[0-9a-f]{64}\.jpg\)\n$/);
    const before = await comment(page).inputValue();
    const list = Buffer.from("rope, lamp");
    await comment(page).drop({ files: { name: "list.txt", mimeType: "text/plain", buffer: list } });
    await expect(said(page)).toHaveText("“list.txt” is no picture that can be shown here. Use PNG, JPEG, WebP or GIF.");
    await comment(page).drop({ files: { name: "list.png", mimeType: "image/png", buffer: list } });
    await expect(said(page)).toHaveText(/PNG, JPEG, WebP or GIF/);
    await expect(said(page)).not.toHaveText(/list\.txt/);
    await page.context().setOffline(true);
    await comment(page).drop({ files: picture("map.png") });
    await expect(said(page)).toHaveText("No answer from the site. Check your connection.");
    await expect(comment(page)).toHaveValue(before);
  });

  it("is refused at once and by its name when it is too large, and nothing of it is sent", async () => {
    const page = await see("Take a photo of the quay");
    const sent: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/issues/files")) sent.push(request.url());
    });
    await comment(page).fill("Look:");
    await comment(page).evaluate((area) => {
      const files = new DataTransfer();
      files.items.add(new File([new Uint8Array(15 * 1024 * 1024 + 1)], "quay-photo.png", { type: "image/png" }));
      area.dispatchEvent(new ClipboardEvent("paste", { clipboardData: files, bubbles: true, cancelable: true }));
    });
    await expect(said(page)).toHaveText("“quay-photo.png” is too large. A picture has at most 15 MB.");
    await expect(comment(page)).toHaveValue("Look:\n");
    expect(sent).toEqual([]);
  });

  it("is not taken when it only comes along with text, as from a spreadsheet", async () => {
    const page = await see("Count the money");
    expect(await paste(page, "cells.png", "1\t2")).toBe(true);
    await expect(comment(page)).toHaveValue("");
  });

  it("is shown where it would go, while it is dragged over the page", async () => {
    const page = await see("Draw the boat");
    const dataTransfer = await page.evaluateHandle(() => {
      const files = new DataTransfer();
      files.items.add(new File(["…"], "map.png"));
      return files;
    });
    await comment(page).dispatchEvent("dragover", { dataTransfer });
    await expect(comment(page)).toHaveClass("drop");
    await comment(page).dispatchEvent("dragleave", { dataTransfer });
    await expect(comment(page)).not.toHaveClass("drop");
  });
});

describe("two people who write", () => {
  it("in the same place of a description see what the other one wrote, before it is replaced", async () => {
    mayLog(/409/);
    const page = await see("Plan the trip", { body: "Sail on Monday." });
    const other = await open(page.url(), noa);
    await rewrite(page, "Sail on Tuesday.");
    await rewrite(other, "Sail on Friday.");
    await save(page);
    await expect(paragraph(page, "Sail on Tuesday.")).toBeVisible();
    await save(other);
    await expect(other.getByText(/^Somebody changed the same place while you were writing\. This is/)).toBeInViewport();
    await expect(theirs(other)).toHaveText("Sail on Tuesday.");
    await expect(description(other)).toHaveValue("Sail on Friday.");
    await save(other);
    await expect(paragraph(other, "Sail on Friday.")).toBeVisible();
  });

  it("see it each time, until one of them gives up", async () => {
    mayLog(/409/);
    const key = await issue("Plan the trip", { body: "Sail on Monday." });
    const page = await open(`/issues/${key}`, mika);
    await rewrite(page, "Sail on Tuesday.");
    for (const text of ["Sail on Friday.", "Sail on Sunday."]) {
      await changed(key, { body: text });
      await save(page);
      await expect(theirs(page)).toHaveText(text);
      await expect(description(page)).toHaveValue("Sail on Tuesday.");
    }
    await follow(page, "Cancel");
    await expect(paragraph(page, "Sail on Sunday.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Go on editing" })).toHaveCount(0);
  });

  it("see it also when the page was closed meanwhile, and it stays there", async () => {
    mayLog(/409/);
    const key = await issue("Plan the trip", { body: "Sail on Monday." });
    const page = await open(`/issues/${key}`, mika);
    await rewrite(page, "Sail on Tuesday.");
    await changed(key, { body: "Sail on Friday." });
    await page.reload();
    await expect(description(page)).toHaveValue("Sail on Tuesday.");
    const upToDate = answered(page, /\/HAR-\d+(\?edit=1)?$/, 2); // the refusal, and what the other one wrote
    await save(page);
    await upToDate;
    await expect(theirs(page)).toHaveText("Sail on Friday.");
    await expect(description(page)).toHaveValue("Sail on Tuesday.");
    await save(page);
    await expect(paragraph(page, "Sail on Tuesday.")).toBeVisible();
  });

  it("are told so when the site cannot say what the other one wrote", async () => {
    mayLog(/Failed to load resource/);
    const key = await issue("Plan the trip", { body: "Sail on Monday." });
    const page = await open(`/issues/${key}`, mika);
    await rewrite(page, "Sail on Tuesday.");
    await changed(key, { body: "Sail on Friday." });
    await page.route(/\/issues\/HAR-/, (route) =>
      route.request().method() === "GET" ? route.abort() : route.continue(),
    );
    await save(page);
    await expect(said(page)).toHaveText(
      "Somebody changed the same place while you were writing, so nothing is saved yet.",
    );
    await expect(description(page)).toHaveValue("Sail on Tuesday.");
    await expect(theirs(page)).toBeHidden();
  });

  it("do not take out what the other one wrote, when the screen has followed that meanwhile", async () => {
    mayLog(/409/);
    const key = await issue("Plan the trip", { body: "Sail on Monday.\n\nWith Sam.\n\nTo the island." });
    const page = await open(`/issues/${key}`, mika);
    await rewrite(page, "Sail on Tuesday.\n\nWith Sam.\n\nTo the island.");
    await description(page).blur();
    await changed(key, { body: "Sail on Monday.\n\nWith Sam.\n\nTo the lighthouse.", state: "in_progress" });
    await comeBack(page);
    await expect(right(page).getByText("In progress")).toHaveCount(0); // The state stands in the centre, which is all fields.
    await expect
      .poll(() => page.locator("textarea[name=base]").evaluate((it) => (it as HTMLTextAreaElement).defaultValue))
      .toMatch(/lighthouse/);
    await save(page);
    for (const words of ["Sail on Tuesday.", "To the lighthouse."]) await expect(paragraph(page, words)).toBeVisible();

    // In the same place it is a question for the person, as always.
    await rewrite(page, "Stay at home.");
    await description(page).blur();
    await changed(key, { body: "Sail at once." });
    await comeBack(page);
    await expect
      .poll(() => page.locator("textarea[name=base]").evaluate((it) => (it as HTMLTextAreaElement).defaultValue))
      .toMatch(/at once/);
    await save(page);
    await expect(theirs(page)).toHaveText("Sail at once.");
    await expect(centre(page).getByRole("textbox", { name: "Description" })).toHaveValue("Stay at home.");
  });
});
