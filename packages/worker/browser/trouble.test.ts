/** A line that is slow, or fails: what waits says so and can be given up, and what was not sent is made once. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Page, Route } from "playwright";
import { signedFetch, signedJson } from "../test/support/helpers.ts";
import { BROWSER, comeBack, expect, inside, mayLog, open, PHONE, signIn as signInAs } from "./browser.ts";
import { openBeside } from "./page.ts";
import { centre, left, press } from "./project.ts";
import { agent, elsewhere, issue, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const card = (page: Page) => page.getByRole("dialog", { name: "Comments on these words" });
const comment = (page: Page) => page.getByRole("textbox", { name: "Comment" });
/** The line at the lower edge, and the one at a form. */
const toast = (page: Page) => page.locator(".toast");
const lineAt = (page: Page) => page.locator("form > .trouble");

const api = async (path: string) => (await signedFetch(await agent(), "GET", `/api/v1${path}`)).json() as Promise<any>;
/** An agent says something about a passage of a page. Returns the id of the comment. */
async function say(address: string, body: string, quote: string): Promise<string> {
  const path = `/api/v1/artifacts/${address.slice("/a/".length)}/comments`;
  return ((await (await signedJson(await agent(), "POST", path, { body, quote })).json()) as { id: string }).id;
}
const commentsOn = async (address: string): Promise<string[]> =>
  (await api(`/artifacts/${address.slice("/a/".length)}/comments`)).comments.map(({ body }: { body: string }) => body);

const isPost = (route: Route) => route.request().method() === "POST";
/** The site gets what is sent, and does it. Its answer is lost on the way. Returns what ends that. */
async function loseAnswers(page: Page, address: RegExp): Promise<() => Promise<void>> {
  const lose = async (route: Route) => {
    if (!isPost(route)) return route.fallback();
    await route.fetch();
    await route.abort("connectionreset");
  };
  await page.route(address, lose);
  return () => page.unroute(address, lose);
}
/** The site never answers what is sent or asked for there. Returns what lets the line be dead: the requests fail. */
async function neverAnswer(page: Page, address: RegExp, only: (route: Route) => boolean = () => true) {
  const held: Route[] = [];
  const hold = (route: Route) => (only(route) ? void held.push(route) : route.fallback());
  await page.route(address, hold);
  return { held, end: () => page.unroute(address, hold) };
}

describe("a form whose answer is lost on the way", () => {
  it("leaves the words with a line at the form, and is made once when it is tried again: a reply in a card", async () => {
    mayLog(/Failed to load resource|ERR_/);
    const tides = await published("Tides", "# Tides\n\nHigh water is at noon.");
    const thread = await say(tides, "Which noon?", "noon");
    const page = await open(`${tides}?thread=${thread}`, mika);
    const field = card(page).getByRole("textbox");
    await field.fill("Noon by the clock.");
    const end = await loseAnswers(page, /\/comments$/);
    await field.press("Control+Enter");
    await expect(lineAt(page)).toHaveText(/No answer from the site: this may not have arrived\./);
    await expect(toast(page)).toHaveCount(0);
    await expect(field).toHaveValue("Noon by the clock.");
    await expect(field).toBeFocused();
    expect(await commentsOn(tides)).toEqual(["Which noon?", "Noon by the clock."]);
    // The screen follows what is new, and the line is still at its form.
    // The screen follows what is new, once nobody is in the middle of a word: the line is still at its form.
    await lineAt(page).getByRole("button", { name: "Try again" }).focus();
    await comeBack(page);
    await expect(card(page)).toContainText("2 comments");
    await expect(lineAt(page).getByRole("button", { name: "Try again" })).toBeFocused();
    await end();
    await page.keyboard.press("Enter");
    await expect(lineAt(page)).toHaveCount(0);
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
    expect(await commentsOn(tides)).toEqual(["Which noon?", "Noon by the clock."]);
    // The next one is another one, with the same words too.
    await field.fill("Noon by the clock.");
    await field.press("Control+Enter");
    await expect(card(page)).toContainText("3 comments");
    expect(await commentsOn(tides)).toHaveLength(3);
  });

  it("is made once: a comment on an issue, also after the page was loaded anew, and a new issue", async () => {
    mayLog(/Failed to load resource|ERR_/);
    const crane = await issue("Repair the crane");
    const page = await open(`/issues/${crane}`, mika);
    await comment(page).fill("Oil it first.");
    const end = await loseAnswers(page, /\/comments$/);
    await press(page, "Comment");
    await expect(lineAt(page)).toContainText("No answer from the site");
    await end();
    // Whoever loads the page anew finds the words in the field, and the comment above it: the key is still theirs.
    await page.reload();
    await expect(comment(page)).toHaveValue("Oil it first.");
    await expect(page.getByRole("article").filter({ hasText: "Oil it first." })).toHaveCount(1);
    await press(page, "Comment");
    await expect(comment(page)).toHaveValue("");
    const said = JSON.stringify(await api(`/issues/${crane}`)).match(/Oil it first\./g);
    expect(said).toHaveLength(1);

    await page.goto("/issues/new?project=Harbor");
    await page.getByRole("textbox", { name: "Title" }).fill("Count the buoys");
    const endNew = await loseAnswers(page, /\/issues\/new$/);
    await page.keyboard.press("Control+Enter");
    await expect(lineAt(page)).toContainText("No answer from the site");
    await endNew();
    await press(lineAt(page), "Try again");
    await expect(page).toHaveURL(/\/issues\/HAR-\d+$/);
    const { issues } = await api("/issues?project=Harbor");
    expect(issues.filter(({ title }: { title: string }) => title === "Count the buoys")).toHaveLength(1);
  });

  it("says where the words are, when their form is not on the screen any more", async () => {
    mayLog(/Failed to load resource|ERR_/);
    const tides = await published("Ebb", "# Ebb\n\nThe ebb begins after the bell.");
    const thread = await say(tides, "Which bell?", "bell");
    const page = await open(`${tides}?thread=${thread}`, mika);
    const field = card(page).getByRole("textbox");
    await field.fill("The one at the pier.");
    const line = await neverAnswer(page, /\/comments$/, isPost);
    await field.press("Control+Enter");
    await expect.poll(() => line.held.length).toBe(1);
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    await line.held[0]!.abort("connectionreset");
    await line.end();
    await expect(toast(page)).toHaveText(/what you wrote may not have arrived\./);
    await toast(page).getByRole("link", { name: "Show it" }).click();
    await expect(card(page).getByRole("textbox")).toHaveValue("The one at the pier.");
  });
});

describe("a press that waits", () => {
  /** The clock of the page goes on by so much, in steps: what waits for an answer meanwhile gets it. */
  async function later(page: Page, ms: number): Promise<void> {
    for (let gone = 0; gone < ms; gone += 1000) await page.clock.fastForward(1000);
  }

  it("says so after a moment, and can be given up: a link", async () => {
    mayLog(/Failed to load resource|ERR_/);
    const boat = await published("Boat", "# Boat\n\nIt has a red sail.", { project: "Harbor" });
    await published("Quay", "# Quay\n\nIt is long.", { project: "Harbor" });
    const page = await open(boat, mika);
    await page.clock.install();
    const line = await neverAnswer(page, /\/a\/\w+$/, (route) => route.request().resourceType() !== "document");
    const row = left(page).getByRole("link", { name: "Quay", exact: true });
    await row.click();
    await expect(row).toHaveAttribute("aria-busy", "true");
    await later(page, 4000);
    await expect(toast(page)).toHaveCount(0);
    await later(page, 1500);
    await expect(toast(page)).toHaveText(/This is taking long\. Still trying…/);
    // It stays for as long as the waiting does.
    await later(page, 9000);
    await expect(toast(page)).toHaveText(/Still trying…/);
    await press(toast(page), "Give up");
    await expect(toast(page)).toHaveCount(0);
    await expect(row).not.toHaveAttribute("aria-busy", "true");
    await expect(page.locator("html")).not.toHaveClass(/turning/);
    await expect(page).toHaveURL(boat);
    // Without a press it ends by itself, and says that the site does not answer.
    await row.click();
    await later(page, 21_000);
    await expect(toast(page)).toHaveText("The site cannot be reached. Check your connection.");
    await expect(row).not.toHaveAttribute("aria-busy", "true");
    await line.end();
  });

  it("can be given up, and ends by itself: a comment that is sent, with its words left at the form", async () => {
    mayLog(/Failed to load resource|ERR_/);
    const pier = await issue("Paint the pier");
    const page = await open(`/issues/${pier}`, mika);
    await page.clock.install();
    await comment(page).fill("Green, please.");
    const line = await neverAnswer(page, /\/comments$/, isPost);
    await press(page, "Comment");
    await later(page, 5500);
    await expect(toast(page)).toHaveText(/Still trying…/);
    await press(toast(page), "Give up");
    await expect(toast(page)).toHaveCount(0);
    await expect(lineAt(page)).toContainText("No answer from the site");
    await expect(page.locator("form[aria-busy=true]")).toHaveCount(0);
    await expect(comment(page)).toHaveValue("Green, please.");
    // Tried again, it ends by itself after a while.
    await press(lineAt(page), "Try again");
    await expect(lineAt(page)).toHaveCount(0);
    await expect(comment(page)).toBeFocused();
    await later(page, 21_000);
    await expect(lineAt(page)).toContainText("No answer from the site");
    await expect(toast(page)).toHaveCount(0);
    await line.end();
    await press(lineAt(page), "Try again");
    await expect(comment(page)).toHaveValue("");
    await expect(page.getByRole("article").filter({ hasText: "Green, please." })).toHaveCount(1);
  });

  it("does not keep the screen from following what is new, when the site never says whether anything is", async () => {
    mayLog(/Failed to load resource|ERR_/);
    const buoy = await issue("Count the buoys again");
    const page = await open(`/issues/${buoy}`, mika);
    await page.clock.install();
    // The first time: the others are answered.
    const line = await neverAnswer(page, /\/pulse/, () => line.held.length === 0);
    await comeBack(page);
    await expect.poll(() => line.held.length).toBe(1);
    await later(page, 21_000);
    await signedJson(await agent(), "POST", `/api/v1/issues/${buoy}/comments`, { body: "Seven." });
    await comeBack(page);
    await expect(centre(page)).toContainText("Seven.");
  });
});

describe("a form of the settings that is sent after the session has run out", () => {
  it("promises nothing that it does not keep: the words stay in the form, and one signs in beside it", async () => {
    mayLog(/Failed to load resource|ERR_|status of 403/);
    await issue("Mend the nets");
    const page = await open("/projects/Harbor", mika);
    const about = page.getByRole("textbox", { name: "What it is about" });
    await about.fill("Where the work of the harbour is kept.");
    await page.context().clearCookies();
    await about.press("Control+Enter");
    await expect(lineAt(page)).toContainText("Not sent: you are signed out. Sign in in another tab, then try again.");
    await expect(lineAt(page)).not.toContainText("kept on this device");
    await expect(toast(page)).toHaveCount(0);
    const signIn = lineAt(page).getByRole("link", { name: "Sign in" });
    await expect(signIn).toHaveAttribute("target", "_blank");
    await expect(signIn).toHaveAttribute("href", "/auth/login?next=%2Fprojects%2FHarbor");
    await expect(about).toHaveValue("Where the work of the harbour is kept.");
    // They have signed in, in another tab.
    await signInAs(page.context(), await elsewhere(mika));
    await press(lineAt(page), "Try again");
    await expect(lineAt(page)).toHaveCount(0);
    await expect(page.locator("form[aria-busy=true]")).toHaveCount(0);
    await expect(toast(page)).toHaveText(/Saved/);
    await page.reload();
    await expect(about).toHaveValue("Where the work of the harbour is kept.");
  });
});

describe("on a phone", () => {
  it("has the line of what was not sent in the sheet of the card, above the keyboard's place", async () => {
    if (BROWSER === "webkit") mayLog(/./);
    mayLog(/Failed to load resource|ERR_/);
    const tides = await published("Flood", "# Flood\n\nThe flood fills the basin.");
    const thread = await say(tides, "How fast?", "basin");
    const page = await open(`${tides}?thread=${thread}`, mika, PHONE);
    const field = card(page).getByRole("textbox");
    await field.fill("In six hours.");
    const end = await loseAnswers(page, /\/comments$/);
    await press(card(page), "Send");
    await expect(lineAt(page)).toBeVisible();
    await expect(lineAt(page)).toBeInViewport({ ratio: 1 });
    await end();
    await press(lineAt(page), "Try again");
    await expect(lineAt(page)).toHaveCount(0);
    expect(await commentsOn(tides)).toEqual(["How fast?", "In six hours."]);
  });
});

describe("a page whose own script keeps the screen busy", () => {
  const busyFor = (ms: number, title: string) =>
    `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1><script>setTimeout(() => { const t = Date.now(); while (Date.now() - t < ${ms}); }, 200)</script></body></html>`;
  const heldBack = (page: Page) => page.locator(".stage .unrun");

  /** Opens the page, and closes its window while nothing on the screen answers: two times, as somebody who tries again. */
  async function closedBusy(address: string): Promise<Page> {
    let page = await open(address, mika);
    for (const _ of [1, 2]) {
      await page.waitForTimeout(600);
      await page.close();
      page = await page.context().newPage();
      await page.goto(address);
    }
    return page;
  }

  it("is not run once it has done so two times in a row, so that it can be moved to the trash", async () => {
    mayLog(/./);
    await published("Quay", "The quay is open from six to ten.", { project: "Harbor" });
    const table = await published("Tide table", busyFor(9000, "Tide table"), { project: "Harbor" });
    const page = await closedBusy(table);
    await expect(heldBack(page)).toHaveText(
      "This page kept the screen busy the last two times it was opened here, so it is not run now. You can move it to the trash under Details, or go back to an older version under Versions.Run it anyway",
    );
    await expect(page.locator(".stage iframe")).toHaveCount(0);
    // The screen around it is at hand: also after a step beside the page.
    await press(await openBeside(page, "Details"), "Move to the trash");
    await expect(page).toHaveURL(/\/p\/Harbor\/pages/);
    await expect(toast(page).getByRole("button", { name: "Undo" })).toBeVisible();
  });

  it("is run again when the reader says so, and is held back no more once the screen has gone on for a while", async () => {
    mayLog(/./);
    const table = await published("Slow table", busyFor(6000, "Slow table"), { project: "Harbor" });
    const page = await closedBusy(table);
    await heldBack(page).getByRole("button", { name: "Run it anyway" }).click();
    await expect(inside(page, "Slow table").getByRole("heading", { name: "Slow table" })).toBeVisible();
    await expect(heldBack(page)).toHaveCount(0);
    const marks = () => page.evaluate(() => Object.keys(localStorage).filter((name) => name.startsWith("busy:")));
    await expect.poll(marks, { timeout: 15_000 }).toEqual([]);
    await page.reload();
    await expect(inside(page, "Slow table").getByRole("heading", { name: "Slow table" })).toBeVisible();
    await expect(heldBack(page)).toHaveCount(0);
  });

  it("holds back no page that somebody leaves or loads anew before it has had its time, however often", async () => {
    const quay = await published("Quay rules", "<h1>Quay rules</h1><p>No fires on the quay.</p>", {
      project: "Harbor",
    });
    let page = await open(quay, mika);
    const rules = (page: Page) => inside(page, "Quay rules").getByRole("heading");
    for (const _ of [1, 2, 3]) {
      await expect(rules(page)).toBeVisible();
      await page.reload();
      await expect(rules(page)).toBeVisible();
      await page.goto("/activity");
      await page.goto(quay);
    }
    for (const _ of [1, 2, 3]) {
      await expect(rules(page)).toBeVisible();
      await page.close();
      page = await page.context().newPage();
      await page.goto(quay);
    }
    await expect(rules(page)).toBeVisible();
    await expect(heldBack(page)).toHaveCount(0);
  });
});
