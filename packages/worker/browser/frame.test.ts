/** The frame that a page is shown in: whom the site hears from it, and what it shows when the person comes back. */
import { afterEach, beforeAll, describe, it, mock } from "@artifact/testing";
import type { Page } from "playwright";
import { browserPost, contentSrc } from "../test/support/helpers.ts";
import { expect, inside, mayLog, open } from "./browser.ts";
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
    for (const message of [
      { type: "artifact:fill-change", version: 1, count: 1, markdown: "Taken over" },
      { type: "artifact:markdown", markdown: "Taken over" },
      { type: "artifact:files", files: { "index.html": "Taken over" } },
    ]) {
      setInterval(() => { parent.postMessage(message, "*"); port1.postMessage(message); }, 20);
    }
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

  it("counts for the text of an editor only when it comes from that editor", async () => {
    mayLog(/focus-without-user-activation/); // when the editor asks for the focus before the first click into it
    for (const [words, file, title] of [
      ["Take the lamp.\n", "index.md", "Editor"],
      ["<p>Take the lamp.</p>\n", "index.html", "Source"],
    ] as const) {
      const trip = await published("Trip", words);
      const page = await open("about:blank", mika);
      await page.clock.install();
      await page.goto(`${trip}/edit`);
      await expect(inside(page, title).getByText("Take the lamp.").filter({ visible: true }).first()).toBeVisible();
      await page.frame({ url: /!artifact/ })!.goto(stranger);
      await expect(inside(page, title).getByRole("heading", { name: "Stranger" })).toBeVisible();
      await page.getByRole("button", { name: "Save" }).click();
      await page.clock.runFor(6000);
      await expect(page.getByText("The editor did not answer.")).toBeVisible();
      await expect(inside(page, title).getByRole("listitem")).toHaveCount(0);
      expect(await stored(trip, file)).toBe(words);
    }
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

  it("still says that somebody else was faster, for the text that is not saved would be lost with a reload", async () => {
    mayLog(/409/);
    const trip = await published("Trip", words());
    const page = await open(trip, mika);
    await expect(field(page, "Trip")).toBeVisible();
    await published("Trip", words("Sam"), { over: trip, base_version: 1 });
    await field(page, "Trip").fill("Kim");
    const conflict = page.getByText("Not saved: laptop changed the same lines in version 2.");
    await expect(conflict).toBeVisible();
    await leaveAndComeBack(page);
    await expect(conflict).toBeVisible();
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

  it("of an editor is told again what to show wherever the browser could have kept something older for it", async () => {
    mayLog(/focus-without-user-activation/); // when the editor asks for the focus before the first click into it
    const boat = await published("Boat", "<p>The boat floats.</p>");
    const trip = await published("Trip", "Who: {{field}}\n");
    /** Whether the screen tells its frame the address once more: at first, after a reload, and with the Back button. */
    async function told(address: string): Promise<boolean[]> {
      const page = await open("/", mika);
      await page.addInitScript(() => {
        const isTold = () => document.documentElement.setAttribute("data-told", "");
        new MutationObserver(isTold).observe(document, { subtree: true, attributeFilter: ["src"] });
      });
      const isTold = () => page.evaluate(() => document.documentElement.hasAttribute("data-told"));
      const ways = [() => page.goto(address), () => page.reload(), () => comeBackAfter(page, () => {})];
      const all: boolean[] = [];
      for (const go of ways) {
        await go();
        all.push(await isTold());
      }
      return all;
    }
    expect(await told(`${trip}/edit`)).toEqual([false, true, true]);
    expect(await told(`${boat}/edit`)).toEqual([false, true, true]);
  });
});
