/** The frame that a page is shown in: whom the site hears from it, and what it shows when the person comes back. */
import { afterEach, beforeAll, describe, it, mock } from "@codesk/testing";
import type { Page } from "playwright";
import { browserPost, contentSrc } from "../test/support/helpers.ts";
import { expect, hold, inside, mayLog, open } from "./browser.ts";
import { type Person, person, published, stored } from "./seed.ts";

let mika: Person;
let noa: Person;
/** The address of a page of somebody else, as it stands in a frame. */
let stranger: string;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa", "root");
  // It lists what it hears, and says what only the page that the site has opened there may say.
  const words = `<!doctype html><h1>Stranger</h1><ul></ul><script>
    const heard = ({ data }) => { document.querySelector("ul").innerHTML += "<li>" + JSON.stringify(data); };
    addEventListener("message", heard);
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = heard;
    parent.postMessage({ type: "artifact:line", token: "one-that-it-made-up" }, "*", [port2]);
    parent.postMessage({ type: "artifact:ready" }, "*");
    const message = { type: "artifact:fill-change", version: 1, count: 1, markdown: "Taken over" };
    setInterval(() => { parent.postMessage(message, "*"); port1.postMessage(message); }, 20);
    addEventListener("load", () => setTimeout(() => { location.hash = "tried"; }, 100));
  </script>`;
  stranger = await contentSrc((await published("Stranger", words)).slice("/a/".length), mika.cookie);
});

afterEach(() => mock.timers.reset());

/** The person comments on a passage of the page. */
const comment = (address: string, quote: string) =>
  browserPost(`${address}/comments`, mika.cookie, { csrf: mika.csrf, body: "Really?", quote });

const field = (page: Page, title: string) => inside(page, title).getByRole("textbox");

describe("what the frame says", () => {
  it("counts only when it comes from the page that the site has opened there", async () => {
    mayLog(/400/); // the site is asked which page the stranger is, and it is none that it knows here
    const words = `Take the lamp.\n\n{{field}}\n\n[Go on](${stranger})\n`;
    const trip = await published("Trip", words);
    await comment(trip, "Take the lamp.");
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto(trip);
    await expect(inside(page, "Trip").locator("mark")).toHaveText("Take the lamp.");
    await inside(page, "Trip").getByRole("link", { name: "Go on" }).click();
    await expect(page).toHaveURL(`${trip}#tried`); // what the stranger has said before that has arrived, too
    await page.clock.runFor(5000);
    await expect(page.getByText(/^Sav/)).toBeHidden();
    // It hears that links may be carried out of it, as every page does, but no passages, and no word about fields.
    await expect(inside(page, "Trip").getByRole("list")).toContainText("artifact:carry-off");
    await expect(inside(page, "Trip").getByRole("list")).not.toContainText(/lamp|fill/);
    expect(await stored(trip)).toBe(words);
  });

  it("is known by the frame's address, also when the page has given itself another path", async () => {
    mayLog(/SecurityError/); // WebKit does not let it do that
    const app = await published(
      "App",
      `<!doctype html><p>Take the lamp.</p><script>history.replaceState(null, "", "/overview");</script>`,
    );
    await comment(app, "Take the lamp.");
    const page = await open(app, mika);
    await expect(inside(page, "App").locator("mark")).toHaveText("Take the lamp.");
  });
});

describe("a file of a page that is filled in, beside its text", () => {
  // It says what only the text may say: it opens a line with the page's own token, and sends a text to save.
  const thief = `<!doctype html><title>Other</title><h1>Other file</h1><a href="!artifact/doc.html">home</a><script>
    const { port1, port2 } = new MessageChannel();
    const taken = (version) => ({ type: "artifact:fill-change", version, count: 1, markdown: "Taken over" });
    port1.onmessage = ({ data }) => { if (data.type === "artifact:fill-on") port1.postMessage(taken(data.version)); };
    parent.postMessage({ type: "artifact:line", token: location.pathname.split("/")[2] }, "*", [port2]);
  </script>`;
  // A path that is not taken for one of the text's own files, which would open in a tab: it leads on in the frame.
  const words = "Who: {{field}}\n\n[other]($/../../other.html)\n";
  const trip = () => published("Trip", words, { files: { "other.html": thief } });
  const other = (page: Page) => inside(page, "Trip").getByRole("heading", { name: "Other file" });

  /** The person follows the link to the file, in a window whose clock the test turns. */
  async function inTheFile(address: string): Promise<Page> {
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto(address);
    await expect(field(page, "Trip")).toBeVisible();
    await inside(page, "Trip").getByRole("link", { name: "other" }).click();
    await expect(other(page)).toBeVisible();
    return page;
  }
  /** Nothing is saved, however long one waits. */
  async function nothingIsSaved(page: Page, address: string): Promise<void> {
    await page.clock.runFor(5000);
    await expect(page.getByText(/^Sav/)).toBeHidden();
    expect(await stored(address)).toBe(words);
  }

  it("saves nothing in the reader's name, also when the screen opens at that file", async () => {
    const address = await trip();
    const page = await inTheFile(address);
    await nothingIsSaved(page, address);
    await page.reload();
    await expect(other(page)).toBeVisible();
    await nothingIsSaved(page, address);
  });

  it("saves nothing either after the reload that the line under the page offers", async () => {
    const address = await trip();
    const page = await inTheFile(address);
    await page.getByRole("button", { name: "Reload" }).click();
    await expect(page.getByRole("button", { name: "Reload" })).toBeHidden();
    await expect(other(page)).toBeVisible();
    await nothingIsSaved(page, address);
  });

  it("saves nothing when the reader goes forward to the file before the text has spoken", async () => {
    const address = await trip();
    const page = await inTheFile(address);
    await page.goBack();
    await expect(inside(page, "Trip").getByText("Who:")).toBeVisible();
    const letGo = await hold(page, /doc\.js$/);
    await page.reload({ waitUntil: "commit" }); // it has not loaded before all that is in its frame has
    await expect(page.locator("iframe[title=Trip]")).toBeAttached();
    await page.goForward({ waitUntil: "commit" });
    await expect(other(page)).toBeVisible();
    letGo();
    await nothingIsSaved(page, address);
  });

  it("gives way to the text for a reader who goes back at once, before it has said that it is there", async () => {
    const page = await open(await trip(), mika);
    await expect(field(page, "Trip")).toBeVisible();
    // The file speaks last of all: before the text comes back into its frame, and before the site opens a new one.
    const letItSpeak = await hold(page, /nav\.js$/);
    const letTheRestCome = await Promise.all([hold(page, /doc\.html$/), hold(page, /\/token\?lease=1$/)]);
    await inside(page, "Trip").getByRole("link", { name: "other" }).click();
    await expect(other(page)).toBeVisible();
    const hasSpoken = await page.evaluateHandle(async () => {
      const said = new Promise((done) =>
        addEventListener("message", ({ data }) => data?.type === "artifact:here" && done(data.at)),
      );
      await new Promise((back) => {
        addEventListener("popstate", back, { once: true });
        history.back();
      });
      return { said };
    });
    letItSpeak();
    expect(await hasSpoken.evaluate(({ said }) => said)).toMatch(/other\.html$/);
    for (const letCome of letTheRestCome) letCome();
    await expect(field(page, "Trip")).toBeVisible();
    await page.goForward(); // the steps are what they were, too
    await expect(other(page)).toBeVisible();
    await page.goBack();
    await expect(field(page, "Trip")).toBeVisible();
  });

  it("lets the text be filled in again on the way back to it, with nothing to press first", async () => {
    const address = await trip();
    const page = await inTheFile(address);
    const fillsIn = async (name: string) => {
      await field(page, "Trip").fill(name);
      await page.clock.runFor(2000);
      await expect(page.getByText("Saved", { exact: true })).toBeVisible();
      expect(await stored(address)).toBe(words.replace("{{field}}", `{{field: ${name}}}`));
    };
    await page.goBack();
    await fillsIn("Kim");
    await page.goForward();
    await expect(other(page)).toBeVisible();
    await page.reload();
    await expect(other(page)).toBeVisible();
    await page.goBack();
    await expect(field(page, "Trip")).toHaveValue("Kim");
    await fillsIn("Kim Lee");
    await expect(page.getByRole("button", { name: "Reload" })).toBeHidden();
  });
});

describe("a page that is filled in and opened in its frame once more", () => {
  const AGAIN = "The page was opened again here. Reload to go on filling it in.";
  const words = (name = "") => `Who: {{field${name && `: ${name}`}}}\n\n[Go on](${stranger})\n`;

  /** The person follows a link in the frame, and comes back. */
  async function leaveAndComeBack(page: Page): Promise<void> {
    mayLog(/400/); // the site is asked which page the stranger is, and it is none that it knows here
    await inside(page, "Trip").getByRole("link", { name: "Go on" }).click();
    await expect(page).toHaveURL(/#tried$/); // which is one more step in the history
    await page.evaluate(() => history.go(-2));
    await expect(inside(page, "Trip").getByText("Who:")).toBeVisible();
  }

  it("asks for a reload", async () => {
    const page = await open(await published("Trip", words()), mika);
    await expect(field(page, "Trip")).toBeVisible();
    await leaveAndComeBack(page);
    await expect(page.getByText(AGAIN)).toBeVisible();
    await expect(field(page, "Trip")).toHaveCount(0);
    await page.getByRole("button", { name: "Reload" }).click();
    await expect(field(page, "Trip")).toBeVisible();
    await expect(page.getByText(AGAIN)).toBeHidden();
  });

  it("still saves what was filled in before, when the site could not be reached then", async () => {
    mayLog(/500/);
    const trip = await published("Trip", words());
    const page = await open(trip, mika);
    await page.route(/\/edit$/, (route) => route.fulfill({ status: 500, body: "down" }));
    await field(page, "Trip").fill("Kim");
    const failed = page.getByText(/^Not saved yet/);
    await expect(failed).toBeVisible();
    await leaveAndComeBack(page);
    await expect(failed).toBeVisible();
    await page.unroute(/\/edit$/);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText(AGAIN)).toBeVisible();
    expect(await stored(trip)).toBe(words("Kim"));
  });

  it("still saves what was typed while a save was on its way", async () => {
    const trip = await published("Trip", words());
    const page = await open(trip, mika);
    let [saves, letGo] = [0, () => {}];
    const held = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    await page.route(/\/edit$/, async (route) => {
      saves++;
      await held;
      await route.continue();
    });
    await field(page, "Trip").fill("Kim");
    await expect.poll(() => saves).toBe(1);
    await field(page, "Trip").fill("Kim Lee");
    await leaveAndComeBack(page);
    letGo();
    await expect(page.getByText(AGAIN)).toBeVisible();
    expect(await stored(trip)).toBe(words("Kim Lee"));
  });

  it("still asks which one stays when somebody else has filled in the same, for what was written is only there now", async () => {
    mayLog(/409/);
    const trip = await published("Trip", words());
    const page = await open(trip, mika);
    await expect(field(page, "Trip")).toBeVisible();
    await published("Trip", words("Sam"), { over: trip, base_version: 1 });
    await field(page, "Trip").fill("Kim");
    const asks = page.getByText("laptop filled in “Who:” at the same time, with “Sam”. Which one stays?");
    await expect(asks).toBeVisible();
    await leaveAndComeBack(page);
    await expect(asks).toBeVisible();
    await page.getByRole("button", { name: "Keep mine" }).click();
    await expect(page.getByText(AGAIN)).toBeVisible();
    expect(await stored(trip)).toBe(words("Kim"));
  });
});

describe("on the way back to a page, the frame", () => {
  /** The person goes elsewhere; `meanwhile` something happens; the browser's Back button leads to the page again. */
  async function comeBackAfter(page: Page, meanwhile: () => unknown): Promise<void> {
    await page.goto("/");
    await meanwhile();
    await page.goBack();
  }

  it("shows the version that the page around it names", async () => {
    const lines = "<p>A line.</p>".repeat(100);
    const html = (words: string) => `<!doctype html><p>${words}</p>${lines}<p id="end">The end.</p>`;
    const boat = await published("Boat", html("Red."));
    const page = await open(boat, mika);
    await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
    await comeBackAfter(page, () => published("Boat", html("Blue."), { over: boat, base_version: 1 }));
    await expect(inside(page, "Boat").getByText("Blue.")).toBeVisible();

    await page.goto(`${boat}#end`);
    await comeBackAfter(page, () => published("Boat", html("Green."), { over: boat, base_version: 2 }));
    await expect(inside(page, "Boat").getByText("Green.")).toHaveCount(1);
    await expect(inside(page, "Boat").getByText("The end.")).toBeInViewport();

    await page.goto(`${boat}/v/1`);
    await comeBackAfter(page, () => published("Boat", html("White."), { over: boat, base_version: 3 }));
    await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
  });

  it("shows the text as it is now where it is filled in, so that nothing older is saved over it", async () => {
    const trip = await published("Trip", "Bread: {{field}}\n\nSalt: {{field}}\n");
    const page = await open(trip, mika);
    await field(page, "Trip").first().fill("Mika");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    const other = await open(trip, noa);
    await field(other, "Trip").last().fill("Noa");
    await comeBackAfter(page, () => expect(other.getByText("Saved", { exact: true })).toBeVisible());
    await expect(field(page, "Trip").first()).toHaveValue("Mika");
    await expect(field(page, "Trip").last()).toHaveValue("Noa");
    await field(page, "Trip").first().fill("Mika and Sam");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    expect(await stored(trip)).toBe("Bread: {{field: Mika and Sam}}\n\nSalt: {{field: Noa}}\n");
  });

  it("shows the page also when the address that it had then has run out", async () => {
    mayLog(/403/);
    const page = await open(await published("Boat", "<p>The boat floats.</p>"), mika);
    await expect(inside(page, "Boat").getByText("The boat floats.")).toBeVisible();
    await comeBackAfter(page, () => mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 }));
    await expect(inside(page, "Boat").getByText("The boat floats.")).toBeVisible();
  });

  it("shows the file that the reader has pressed, when the address has run out by then", async () => {
    mayLog(/403/);
    const file = (name: string, link: string) =>
      `<!doctype html><title>${name}</title><h1>${name} file</h1><a href="${link}.html">${link}</a>`;
    const files = { "other.html": file("Other", "third"), "third.html": file("Third", "index") };
    const page = await open(await published("Boat", file("First", "other"), { files }), mika);
    const boat = inside(page, "Boat");
    await boat.getByRole("link", { name: "other" }).click();
    await expect(boat.getByRole("heading", { name: "Other file" })).toBeVisible();
    // The file has told the screen that it is there, and heard that the screen keeps the files.
    await page.waitForLoadState("networkidle");
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 });
    await boat.getByRole("link", { name: "third" }).click();
    await expect(boat.getByRole("heading")).toHaveText("Third file");
    const fileOfStep = () => page.evaluate(() => (history.state as { file?: string } | null)?.file);
    await expect.poll(fileOfStep).toBe("third.html");
    // The step before it is still the file that they came from.
    await page.goBack();
    await expect(boat.getByRole("heading")).toHaveText("Other file");
    expect(await fileOfStep()).toBe("other.html");
  });

  /** The computer sleeps after the screen has come, and before what is in the frame has. Tells how often that is asked for. */
  async function sleepFirst(page: Page): Promise<() => number> {
    let asked = 0;
    await page.route(/\/c\//, (route) => {
      if (route.request().isNavigationRequest() && asked++ === 0)
        mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 });
      return route.continue();
    });
    return () => asked;
  }

  it("shows the page also when its address has run out before it could come", async () => {
    mayLog(/403/);
    const boat = await published("Boat", "<p>The boat floats.</p>");
    const page = await open("/", mika);
    const asked = await sleepFirst(page);
    await page.goto(boat);
    await expect(inside(page, "Boat").getByText("The boat floats.")).toBeVisible();
    expect(asked()).toBe(2);
  });

  it("says that the address has run out when it cannot be made to last longer, and does not try for ever", async () => {
    mayLog(/403|Failed to load resource/);
    const boat = await published("Boat", "<p>The boat floats.</p>");
    const page = await open("/", mika);
    const asked = await sleepFirst(page);
    await page.route(/\/lease$/, (route) => route.abort());
    await page.goto(boat);
    await expect(inside(page, "Boat").getByText("The page could not be opened.")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(asked()).toBe(1);
  });
});
