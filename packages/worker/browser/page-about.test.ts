/** What a person does with a page beside it: label it, move it, say who sees it, hand it to others. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { DESK, expect, hold, inside, mayLog, open, PHONE, TABLET } from "./browser.ts";
import { beside, openBeside, openLine, textOf } from "./page.ts";
import { follow, left, press, said, UPRIGHT } from "./project.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa");
});

/** The way that leads down to the page, in the header. */
const trail = (page: Page) => page.getByRole("banner").getByRole("navigation");

describe("what is known of a page", () => {
  it("opens and closes beside it, while the page stays as it is", async () => {
    const boat = await published(
      "Boat",
      `<!doctype html><button onclick="this.textContent = 'Pressed'">Press</button>`,
    );
    const page = await open(boat, mika);
    const opens = page.getByRole("link", { name: "This page" });
    await expect(opens).toHaveAttribute("aria-expanded", "false");
    await inside(page, "Boat").getByRole("button").click();
    await opens.click();
    await expect(opens).toHaveAttribute("aria-expanded", "true");
    await expect(beside(page)).toContainText("laptop");
    await openBeside(page, "Versions");
    await page.keyboard.press("Escape");
    await expect(beside(page)).toBeHidden();
    await expect(page).toHaveURL(boat);
    await openBeside(page, "Comments");
    await follow(beside(page), "Close");
    await expect(beside(page)).toBeHidden();
    await page.goForward(); // Closing it was the step back.
    await expect(beside(page).getByRole("textbox")).toBeVisible();
    await expect(inside(page, "Boat").getByRole("button")).toHaveText("Pressed");
  });

  it("takes the room of the list on a tablet, which comes back when one asks for it", async () => {
    const at = { project: "Quay" };
    await published("Oars", "Two.", at);
    const page = await open(await published("Boat", "Red.", at), mika);
    await openBeside(page, "Comments");
    await expect(left(page)).toContainText("Oars"); // on a desk there is room for both
    for (const { viewport } of [TABLET, UPRIGHT]) {
      await page.setViewportSize(viewport);
      await openBeside(page, "Comments");
      await expect(left(page)).toBeHidden();
      await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
      await press(page, "Left pane");
      await expect(left(page)).toContainText("Oars");
      await expect(beside(page)).toBeHidden();
    }
  });

  it("has menus, which a click into the page closes", async () => {
    const page = await open(await published("Boat", "Red."), mika);
    await openBeside(page, "Details");
    await beside(page)
      .getByLabel(/^Labels/)
      .click();
    const field = page.getByRole("textbox", { name: "New label" });
    await expect(field).toBeVisible();
    await inside(page, "Boat").getByText("Red.").click();
    await expect(field).toBeHidden();
    await expect(beside(page)).toBeVisible();
  });

  it("has labels, which are added and taken off", async () => {
    const page = await open(await published("Garden", "Beans.", { labels: ["summer"] }), mika);
    await openBeside(page, "Details");
    const labels = beside(page).getByLabel(/^Labels/);
    await expect(labels).toHaveText("summer");
    await labels.click();
    await page.getByRole("checkbox", { name: "summer" }).uncheck();
    await page.getByRole("textbox", { name: "New label" }).fill("plants");
    await press(beside(page), "Save");
    await expect(said(page)).toContainText("Labels are saved");
    await expect(labels).toHaveText("plants");
  });

  it("has the labels that are ticked when their menu closes, by a press into the page too", async () => {
    await published("Field", "Peas.", { labels: ["plants"] });
    const page = await open(await published("Garden", "Beans.", { labels: ["summer"] }), mika);
    await openBeside(page, "Details");
    const labels = beside(page).getByLabel(/^Labels/);
    await labels.click();
    await page.getByRole("checkbox", { name: "plants" }).check();
    await inside(page, "Garden").getByText("Beans.").click();
    await expect(said(page)).toContainText("Labels are saved");
    await expect(labels).toHaveText("plants, summer");
    await labels.click();
    await page.getByRole("checkbox", { name: "summer" }).uncheck();
    await page.keyboard.press("Escape");
    await labels.click();
    await expect(page.getByRole("checkbox", { name: "summer" }), "Escape gives up").toBeChecked();
    await expect(labels).toHaveText("plants, summer");
  });

  it("has the labels, too, that are ticked while those of the same menu are still on their way", async () => {
    await published("Field", "Peas.", { labels: ["plants", "beds", "summer"] });
    const garden = await published("Garden", "Beans.", { labels: ["summer"] });
    const page = await open(garden, mika);
    await openBeside(page, "Details");
    const labels = beside(page).getByLabel(/^Labels/);
    const tick = (name: string) => page.getByRole("checkbox", { name });
    // A press beside the menu only closes it. (A page tells of a press in it no more than twice a second.)
    const besideIt = () => page.getByRole("banner").click({ position: { x: 4, y: 4 } });
    await labels.click();
    await tick("plants").check();
    let goOn = await hold(page, /\/labels$/);
    await besideIt();
    await expect(tick("plants")).toBeHidden();
    // On a slow line there is time to open it again, and to go on.
    await labels.click();
    await tick("beds").check();
    await tick("summer").uncheck();
    await besideIt();
    await expect(tick("beds")).toBeHidden();
    goOn();
    await expect(labels).toHaveText("beds, plants");
    await page.reload();
    await expect(labels).toHaveText("beds, plants");

    // The answer may come while the menu is open again: what is ticked there stays, and counts when the menu closes.
    await labels.click();
    await tick("plants").uncheck();
    goOn = await hold(page, /\/labels$/);
    await besideIt();
    await labels.click();
    await tick("summer").check();
    goOn();
    await expect(labels).toHaveText("beds");
    await expect(tick("summer")).toBeChecked();
    await expect(tick("beds")).toBeChecked();
    await expect(tick("plants")).not.toBeChecked();
    await besideIt();
    await expect(labels).toHaveText("beds, summer");

    // The button, pressed while the form is on its way, sends what is ticked by then after it.
    await labels.click();
    await tick("beds").uncheck();
    goOn = await hold(page, /\/labels$/);
    await besideIt();
    await labels.click();
    await tick("plants").check();
    await press(beside(page), "Save");
    goOn();
    await expect(labels).toHaveText("plants, summer");
    await page.reload();
    await expect(labels).toHaveText("plants, summer");
  });

  it("puts a page under another, back again, and into another project", async () => {
    await published("Guide", "Start here.", { project: "Harbor" });
    await published("Hulls", "Three of them.", { project: "Shipyard" });
    const page = await open(await published("Boat", "Red.", { project: "Harbor" }), mika);
    const move = await openLine(page, "Move");
    await page.getByRole("combobox", { name: "Under" }).selectOption("Guide");
    await press(move, "Move there");
    await expect(trail(page).getByRole("link", { name: "Guide" })).toBeVisible();
    await press(said(page), "Undo");
    await expect(trail(page).getByRole("link", { name: "Guide" })).toHaveCount(0);

    await page.getByRole("combobox", { name: "Project" }).selectOption("Shipyard");
    await press(move, "Move to that project");
    await expect(left(page)).toContainText("Hulls");
    await move.getByText("To a new project").click();
    await page.getByRole("textbox", { name: "To a new project" }).fill("Pier");
    await move.getByRole("button", { name: "Move to that project" }).last().click();
    await expect(page).toHaveTitle(/^Boat – Pier/);
    await page.getByRole("combobox", { name: "Project" }).selectOption("None");
    await move.getByRole("button", { name: "Move to that project" }).first().click();
    await expect(page.getByRole("banner")).toContainText("No project");
  });

  it("has a line that opens at its lower edge in sight as a whole, and one that is longer than it from its beginning", async () => {
    await published("Guide", "Start here.", { project: "Dock" });
    const boat = await published("Boat", "Red.", { project: "Dock" });
    const page = await open(boat, mika, { viewport: { width: 1440, height: 760 } });
    const move = await openLine(page, "Move");
    await expect(move.getByRole("button", { name: "Move to that project" })).toBeInViewport({ ratio: 1 });
    await expect(move.locator("summary").first()).toBeInViewport({ ratio: 1 });
    await move.getByText("To a new project").click();
    await expect(move.getByRole("button", { name: "Move to that project" }).last()).toBeInViewport({ ratio: 1 });

    const low = await open(boat, mika, { viewport: { width: 1440, height: 420 } });
    await expect((await openLine(low, "Move")).locator("summary").first()).toBeInViewport({ ratio: 1 });
  });

  it("brings the field for a new project in sight in one calm movement, for whoever has not asked for none", async () => {
    await published("Guide", "Start here.", { project: "Quay" });
    const boat = await published("Boat", "Red.", { project: "Quay" });
    const page = await open(boat, mika, { viewport: { width: 1440, height: 600 }, reducedMotion: "no-preference" });
    const move = await openLine(page, "Move");
    const opens = move.locator("summary", { hasText: "To a new project" });
    await opens.evaluate((line) => {
      line.scrollIntoView({ block: "end", behavior: "instant" });
      const tops = () => {
        const all: number[] = [];
        for (let around = line.parentElement; around; around = around.parentElement) all.push(around.scrollTop);
        return all.join();
      };
      // When the browser tells that it has opened, which is a moment after the press.
      line.parentElement?.addEventListener("toggle", () => Object.assign(window, { topsThen: tops() }));
      Object.assign(window, { tops });
    });
    await opens.click();
    const last = move.getByRole("button", { name: "Move to that project" }).last();
    await expect(last).toBeInViewport({ ratio: 1 });
    const [then, now] = await page.evaluate(async () => {
      const { tops, topsThen } = window as unknown as { tops: () => string; topsThen: string };
      await new Promise((resolve) => setTimeout(resolve, 600));
      return [topsThen, tops()];
    });
    expect(then, "it is on its way there, not there at once").not.toBe(now);
  });

  it("opens the field for a new project in sight, with the keys in it", async () => {
    await published("Guide", "Start here.", { project: "Harbor" });
    const boat = await published("Boat", "Red.", { project: "Harbor" });
    const page = await open(boat, mika, { viewport: { width: 1440, height: 600 } });
    const move = await openLine(page, "Move");
    const opens = move.locator("summary", { hasText: "To a new project" });
    const name = page.getByRole("textbox", { name: "To a new project" });
    // The line is the last that is in sight: what it unfolds would be below the edge.
    await opens.evaluate((line) => line.scrollIntoView({ block: "end" }));
    await opens.click();
    await expect(name).toBeFocused();
    await expect(name).toBeInViewport({ ratio: 1 });
    await expect(move.getByRole("button", { name: "Move to that project" }).last()).toBeInViewport({ ratio: 1 });
    // The line closes it again with the keys, and opens it with them.
    await opens.press("Enter");
    await expect(name).toBeHidden();
    await expect(opens).toBeFocused();
    await opens.press("Enter");
    await expect(name).toBeFocused();
    await page.keyboard.type("Pier");
    await page.keyboard.press("Enter");
    await expect(page).toHaveTitle(/^Boat – Pier/);
  });

  it("changes the order of the pages in a project", async () => {
    await published("Bow", "The front.", { project: "Ship" });
    const page = await open(await published("Stern", "The back.", { project: "Ship" }), mika);
    const list = left(page).locator(".row");
    await expect(list).toHaveText([/Bow/, /Stern/]);
    const move = await openLine(page, "Move");
    await press(move, "Up");
    await expect(list).toHaveText([/Stern/, /Bow/]);
    await expect(move.getByRole("button", { name: "Up" })).toBeDisabled();
    await press(move, "Down");
    await expect(list).toHaveText([/Bow/, /Stern/]);
  });

  it("says who may see a page", async () => {
    mayLog(/404/);
    const diary = await published("Diary", "Not for everybody.");
    const page = await open(diary, mika);
    const access = await openLine(page, "Who sees it");
    await page.getByRole("radio", { name: /^Limit who sees it/ }).check();
    await press(access, "Save");
    await expect(page.getByRole("combobox", { name: "Person" })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("link", { name: "Limited" })).toBeVisible();
    const hers = await open("/", noa);
    await expect(hers.getByRole("main")).not.toContainText("Diary");
    await page.getByRole("combobox", { name: "Person" }).selectOption("Noa");
    await press(access, "Add");
    await expect(access.getByRole("button", { name: "Take Noa off" })).toBeVisible();
    await hers.goto(diary);
    await expect(inside(hers, "Diary").getByText("Not for everybody.")).toBeVisible();
    await press(access, "Take Noa off");
    await expect(access.getByRole("button", { name: "Take Noa off" })).toHaveCount(0);
    expect((await hers.reload())!.status()).toBe(404);
  });

  it("lets one person after the other in, the keys in the list of people each time", async () => {
    await Promise.all([person("Rin"), person("Mio")]);
    const page = await open(await published("Diary", "Not for everybody."), mika);
    const access = await openLine(page, "Who sees it");
    await page.getByRole("radio", { name: /^Limit who sees it/ }).check();
    await press(access, "Save");
    const who = page.getByRole("combobox", { name: "Person" });
    await who.selectOption("Rin");
    await press(access, "Add");
    await expect(access.getByRole("button", { name: "Take Rin off" })).toBeVisible();
    await expect(who).toBeFocused();
    for (const key of ["Tab", "Enter"]) await page.keyboard.press(key);
    await expect(access.getByRole("button", { name: /^Take \w+ off$/ })).toHaveCount(2);
    await expect(who).toBeFocused();
  });

  it("makes a public link, which works without signing in", async () => {
    const words = `Saturday at six.\n\n${"Bring a cake.\n\n".repeat(60)}## Where\n\nOn the pier.`;
    const page = await open(await published("Party", words), mika, TABLET);
    const share = await openLine(page, "Public link");
    await share.getByRole("button", { name: "Make the link" }).tap();
    const link = await share.getByRole("code").textContent();
    await share.getByRole("button", { name: "Copy" }).tap();
    await expect(share.getByRole("button", { name: "Copied" })).toBeVisible();

    const guest = await open("about:blank");
    await guest.clock.install();
    await guest.goto(link!);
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

  it("makes another public link, or turns it off, after which it leads nowhere", async () => {
    mayLog(/404/);
    const page = await open(await published("Party", "Saturday at six."), mika);
    const share = await openLine(page, "Public link");
    await press(share, "Make the link");
    const link = share.getByRole("code");
    const first = (await link.textContent())!;
    await share.getByText("New link").first().click();
    await press(share, "New link");
    await expect(link).not.toHaveText(first);
    const guest = await open(first);
    await expect(guest.getByText("This link has expired or was turned off.")).toBeVisible();
    // The header says that it is there, and leads to it, whatever stands beside the page.
    await openBeside(page, "Comments");
    await follow(page.getByRole("banner"), "On the web");
    await expect(link).toBeInViewport();
    await guest.goto((await link.textContent())!);
    await expect(inside(guest, "Party").getByText("Saturday at six.")).toBeVisible();
    await share.getByText("Turn off").first().click();
    await press(share, "Turn off");
    await expect(share.getByRole("button", { name: "Make the link" })).toBeVisible();
    await guest.reload();
    await expect(guest.getByText("This link has expired or was turned off.")).toBeVisible();
  });

  it("has the keys on Copy when a public link is made, and the line open when the screen is loaded anew", async () => {
    const page = await open(await published("Regatta", "Sunday at nine."), mika);
    const share = await openLine(page, "Public link");
    const [link, copy] = [share.getByRole("code"), share.getByRole("button", { name: "Copy" })];
    await press(share, "Make the link");
    await expect(copy).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(share.getByRole("button", { name: "Copied" })).toBeFocused();
    // Each new link is one that nobody has copied yet.
    for (let times = 0; times < 2; times++) {
      const before = (await link.textContent())!;
      await share.getByText("New link").first().click();
      await press(share, "New link");
      await expect(link).not.toHaveText(before);
      await expect(copy).toBeFocused();
    }
    const made = (await link.textContent())!;
    await page.reload();
    await expect(link).toHaveText(made);
    await expect(copy).not.toBeFocused();
    // What does not make a link leaves the keys where they are.
    await press(share, "30 more days");
    await expect(said(page)).toHaveText("The link is open for longer");
    await expect(copy).not.toBeFocused();
    await page.reload();
    await expect(link).toHaveText(made);
  });

  it("copies the link to the page", async () => {
    const boat = await published("Boat", "Red.");
    const page = await open(boat, mika);
    await openBeside(page, "Details");
    await press(beside(page), "Copy the link");
    await expect(beside(page).getByRole("button", { name: "Copied" })).toBeVisible();
    await openBeside(page, "Comments");
    const field = beside(page).getByRole("textbox");
    await field.focus();
    await page.keyboard.press("ControlOrMeta+V");
    await expect(field).toHaveValue(new URL(boat, page.url()).href);
  });

  it("shows the link to the page when it cannot be copied", async () => {
    const boat = await published("Boat", "Red.");
    const page = await open(boat, mika);
    await page.evaluate(() => (navigator.clipboard.writeText = () => Promise.reject(new Error("Not allowed."))));
    await openBeside(page, "Details");
    let shown = "";
    page.once("dialog", (window) => {
      shown = window.defaultValue();
      return window.dismiss();
    });
    await press(beside(page), "Copy the link");
    await expect.poll(() => shown).toBe(new URL(boat, page.url()).href);
  });

  it("says until when a public link is open, by the reader's own clock", async () => {
    const page = await open(await published("Party", "Saturday at six."), mika, { ...DESK, timezoneId: "Asia/Tokyo" });
    const share = await openLine(page, "Public link");
    await press(share, "Make the link");
    const until = share.getByRole("paragraph").filter({ hasText: "Open until" }).getByRole("time");
    const clock = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "Asia/Tokyo" });
    await expect(until).toContainText(clock.format(new Date((await until.getAttribute("datetime"))!)));
  });

  it("opens the page alone in a new tab, at the place where the reader is", async () => {
    const boat = await published(
      "Boat",
      `# Boat\n\n[To the end](#end)\n\n${"It floats.\n\n".repeat(60)}## End\n\nRed.`,
    );
    const page = await open(boat, mika);
    await inside(page, "Boat").getByRole("link", { name: "To the end" }).click();
    await expect(page).toHaveURL(`${boat}#end`);
    await openBeside(page, "Details");
    const alone = page.waitForEvent("popup");
    await follow(beside(page), "Open in a new tab");
    await expect((await alone).getByText("Red.")).toBeInViewport();
  });

  it("begins a page under this one", async () => {
    const page = await open(await published("Guide", "Start here.", { project: "Harbor" }), mika);
    await openBeside(page, "Details");
    await follow(beside(page), "New page under this one");
    await page.getByRole("textbox", { name: "Title" }).fill("Tides");
    await page.getByRole("main").getByRole("button").last().click();
    await textOf(page).fill("High at noon.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(inside(page, "Tides").getByText("High at noon.")).toBeVisible();
    await expect(trail(page).getByRole("link", { name: "Guide" })).toBeVisible();
  });

  it("has a switch for being told what others do to the page", async () => {
    const boat = await published("Boat", "Red.");
    const page = await open(boat, noa);
    await openBeside(page, "Details");
    const told = beside(page).getByRole("switch");
    await expect(told).not.toBeChecked();
    await told.click();
    await expect(told).toBeChecked();
    await published("Boat", "Blue.", { over: boat, base_version: 1 });
    await page.goto("/notifications");
    await expect(page.locator("main .row.news")).toContainText("Boat");
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(page.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
  });

  it("moves the page to the bin, from which it comes back at once", async () => {
    await published("Bow", "The front.", { project: "Raft" });
    const page = await open(await published("Stern", "The back.", { project: "Raft" }), mika);
    await openBeside(page, "Details");
    await press(beside(page), "Move to the trash");
    await expect(page).toHaveURL(/\/p\/Raft\/pages/);
    const list = page.getByRole("main").locator("[data-block=all]");
    await expect(list).not.toContainText("Stern");
    await press(said(page), "Undo");
    await expect(list).toContainText("Stern");
  });

  it("brings the page back from the bin with the pages that stood under it", async () => {
    const stern = await published("Stern", "The back.", { project: "Raft" });
    const rudder = await published("Rudder", "It steers.", { project: "Raft", parent: stern.slice("/a/".length) });
    const page = await open(stern, mika);
    await openBeside(page, "Details");
    await press(beside(page), "Move to the trash");
    await expect(page).toHaveURL(/\/p\/Raft\/pages/);
    await press(said(page), "Undo");
    await expect(said(page)).toHaveText("Undone");
    await page.goto(rudder);
    await expect(trail(page).getByRole("link", { name: "Stern" })).toBeVisible();
  });

  it("has a sheet of its own on a phone", async () => {
    const page = await open(await published("Garden", "Beans.", { labels: ["summer"] }), mika, PHONE);
    await page.getByRole("link", { name: "This page" }).filter({ visible: true }).tap();
    await expect(beside(page)).toContainText("summer");
    await page.locator(".shade").tap({ position: { x: 100, y: 40 } });
    await expect(beside(page)).toBeHidden();
    await expect(inside(page, "Garden").getByText("Beans.")).toBeInViewport();
  });
});
