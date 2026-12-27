/** The keys are where the eyes are: for what has just opened, and Escape closes the nearest thing from wherever they go. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { FrameLocator, Page } from "playwright";
import { signedJson } from "../test/support/helpers.ts";
import { expect, inside, onPaper, open, paper, papers } from "./browser.ts";
import { openBeside } from "./page.ts";
import { centre, left, project } from "./project.ts";
import { agent, type Person, person, published } from "./seed.ts";

let mika: Person;
let boat: string;
let map: string;
const long = (words: string) => `${words}\n\n${"The tide comes in.\n\n".repeat(80)}`;
beforeAll(async () => {
  mika = await person("Mika", "root");
  await project("Harbor", "HAR");
  const more = { project: "Harbor" };
  await published("Tides", long("High water at noon."), more);
  boat = await published("Boat", long("The boat is red."), more);
  map = await published("Map", long(`A map with the [boat](${boat}) on it.`), more);
});

/** How far a page is scrolled in its frame. */
const scrolled = (text: FrameLocator) => text.locator("html").evaluate(() => scrollY);
const focused = (page: Page) => page.evaluate(() => document.activeElement?.nodeName);

describe("the page that was asked for", () => {
  it("takes the keys when it was chosen in the left list, with the pointer or with Enter", async () => {
    const page = await open(map, mika);
    await left(page).getByRole("link", { name: /^Boat/ }).first().click();
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await expect.poll(() => focused(page)).toBe("IFRAME");
    await page.keyboard.press("PageDown");
    await expect.poll(() => scrolled(inside(page, "Boat"))).toBeGreaterThan(0);
    // One step back from there is the list.
    await page.keyboard.press("Shift+Tab");
    await expect(left(page).locator("a:focus")).toHaveCount(1);

    await left(page)
      .getByRole("link", { name: /^Tides/ })
      .first()
      .focus();
    await page.keyboard.press("Enter");
    await expect(inside(page, "Tides").getByText("High water at noon.")).toBeVisible();
    await expect.poll(() => focused(page)).toBe("IFRAME");
    await page.keyboard.press("Space");
    await expect.poll(() => scrolled(inside(page, "Tides"))).toBeGreaterThan(0);
  });

  it("takes them when it was chosen on the front of its project", async () => {
    const page = await open("/p/Harbor/pages", mika);
    await centre(page)
      .getByRole("link", { name: /^Tides/ })
      .click();
    await expect(inside(page, "Tides").getByText("High water at noon.")).toBeVisible();
    await expect.poll(() => focused(page)).toBe("IFRAME");
    await page.keyboard.press("PageDown");
    await expect.poll(() => scrolled(inside(page, "Tides"))).toBeGreaterThan(0);
  });

  it("leaves them with whoever chooses among its versions", async () => {
    const id = boat.slice("/a/".length);
    await signedJson(await agent(), "PUT", `/api/v1/artifacts/${id}`, { content: long("The boat is blue.") });
    const page = await open(boat, mika);
    const versions = await openBeside(page, "Versions");
    const first = versions.getByRole("link", { name: /^Version 1\b/ });
    await first.focus();
    await page.keyboard.press("Enter");
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await expect.poll(() => focused(page)).toBe("A");
  });
});

describe("a paper that a link has opened", () => {
  /** What has the keys on the screen: the frame of a paper, a button by its name, or something else. */
  const keysAt = (page: Page) =>
    page.evaluate(() => {
      const one = document.activeElement;
      return one?.matches(".pp-frame") ? "the paper" : (one?.getAttribute("title") ?? one?.nodeName);
    });

  it("takes the keys: Page Down scrolls it, Escape closes it, and the page has them again", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await expect.poll(() => keysAt(page)).toBe("the paper");
    await page.keyboard.press("PageDown");
    await expect.poll(() => scrolled(onPaper(page, "Boat"))).toBeGreaterThan(0);
    expect(await scrolled(inside(page, "Map"))).toBe(0);
    // The same link again shows the paper that is open, and the keys are in it once more.
    await inside(page, "Map").getByText("The tide comes in.").first().click();
    await expect.poll(() => keysAt(page)).toBe("Map");
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect.poll(() => keysAt(page)).toBe("the paper");
    await page.keyboard.press("Escape");
    await expect(papers(page)).toHaveCount(0);
    await page.keyboard.press("PageDown");
    await expect.poll(() => scrolled(inside(page, "Map"))).toBeGreaterThan(0);
  });

  it("has the keys after the line about papers is put away, and when it is made to float with the pointer", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await page.getByRole("button", { name: "Got it" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Got it" })).toHaveCount(0);
    await expect.poll(() => keysAt(page)).toBe("the paper");
    await page.keyboard.press("PageDown");
    await expect.poll(() => scrolled(onPaper(page, "Boat"))).toBeGreaterThan(0);

    await paper(page, "Boat").getByRole("button", { name: "Float" }).click();
    await expect(paper(page, "Boat").getByRole("button", { name: "Put back" })).toBeVisible();
    await expect.poll(() => keysAt(page)).toBe("the paper");
  });

  it("keeps the keys at the button that floats it and puts it back, for whoever presses that with a key", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await paper(page, "Boat").getByRole("button", { name: "Float" }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => keysAt(page)).toBe("Put this paper back where it was");
    await page.keyboard.press("Enter");
    await expect.poll(() => keysAt(page)).toBe("Float this paper over the others");
  });
});

describe("Escape, with the keys in the text of a page or of a paper", () => {
  it("closes what stands beside the page, and then the paper that was used last", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("The boat is")).toBeVisible();
    const comments = await openBeside(page, "Comments");
    await inside(page, "Map").getByText("The tide comes in.").first().click();
    await page.keyboard.press("Escape");
    await expect(comments).toBeHidden();
    await expect(papers(page)).toHaveCount(1);
    // The keys are still in the text: it is read on.
    await expect.poll(() => focused(page)).toBe("IFRAME");
    await page.keyboard.press("Escape");
    await expect(papers(page)).toHaveCount(0);
    await expect.poll(() => focused(page)).toBe("IFRAME");
    await page.keyboard.press("PageDown");
    await expect.poll(() => scrolled(inside(page, "Map"))).toBeGreaterThan(0);
  });

  it("closes it for whoever has only read on with the keys, in a page that the screen gave them to", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("The boat is")).toBeVisible();
    await page.reload();
    await expect(onPaper(page, "Boat").getByText("The boat is")).toBeVisible();
    await inside(page, "Map").locator("body").focus();
    await page.keyboard.press("PageDown");
    await expect.poll(() => scrolled(inside(page, "Map"))).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect(papers(page)).toHaveCount(0);
  });

  it("closes the paper in whose text they are", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await onPaper(page, "Boat").getByText("The tide comes in.").first().click();
    await page.keyboard.press("Escape");
    await expect(paper(page, "Boat")).toHaveCount(0);
  });

  it("closes what is open also when the keys have come into the page from the text of a paper", async () => {
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto(map);
    const link = inside(page, "Map").getByRole("link", { name: "boat" });
    await expect(link).toBeVisible();
    // A page tells of a touch only a few times a second. All of this is one instant: the clock stands, but for the
    // few milliseconds in which the paper opens.
    await page.clock.pauseAt(Date.now() + 1000);
    await link.click();
    const inPaper = onPaper(page, "Boat").getByText("The tide comes in.").first();
    for (let step = 0; step < 40 && !(await inPaper.isVisible()); step++) {
      await page.clock.runFor(5);
      await inPaper.waitFor({ timeout: 500 }).catch(() => {});
    }
    await inPaper.click();
    await inside(page, "Map").getByText("The tide comes in.").first().click();
    await page.keyboard.press("Escape");
    await page.clock.resume();
    await expect(papers(page)).toHaveCount(0);
  });

  it("closes the card at a passage and nothing behind it", async () => {
    const api = `/api/v1/artifacts/${map.slice("/a/".length)}/comments`;
    await signedJson(await agent(), "POST", api, { body: "Which map?", quote: "map" });
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("The boat is")).toBeVisible();
    const mark = inside(page, "Map").locator("mark.artifact-comment");
    await mark.click();
    const card = page.getByRole("dialog", { name: "Comments on these words" });
    await expect(card).toContainText("Which map?");
    await mark.focus();
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
    await expect(papers(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(papers(page)).toHaveCount(0);
  });

  it("is the page's own where the page has something open, or does something with it", async () => {
    const own = `<!doctype html><p>Text</p><dialog>Its own</dialog><button id="show">Show</button><input aria-label="Field">
      <script>show.onclick = () => document.querySelector("dialog").showModal()</script>`;
    const page = await open(await published("Own", own, { project: "Harbor" }), mika);
    const comments = await openBeside(page, "Comments");
    await inside(page, "Own").getByRole("button", { name: "Show" }).click();
    await expect(inside(page, "Own").getByText("Its own")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(inside(page, "Own").getByText("Its own")).toBeHidden();
    await expect(comments).toBeVisible();
    await inside(page, "Own").getByRole("textbox", { name: "Field" }).click();
    await page.keyboard.press("Escape");
    await expect(comments).toBeVisible();
  });

  // A browser does not tell the screen which keys are pressed in a page: the page says so, and so it can say it by
  // itself. It counts once the reader has pressed something in the page, after their last press on the screen.
  it("closes one thing each time a page says it, and nothing while the keys are somewhere else", async () => {
    const page = await open(map, mika);
    const says = () =>
      inside(page, "Map")
        .locator("html")
        .evaluate(() => parent.postMessage({ type: "artifact:key", key: "Escape" }, "*"));
    const heard = () => page.evaluate(() => new Promise((done) => setTimeout(done, 200)));
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("The boat is")).toBeVisible();
    const comments = await openBeside(page, "Comments");
    await comments.getByPlaceholder("Comment on this page").click();
    for (const _ of [1, 2, 3]) await says();
    await heard();
    await expect(comments).toBeVisible();
    await expect(papers(page)).toHaveCount(1);

    await inside(page, "Map").getByText("The tide comes in.").first().click();
    await says();
    await expect(comments).toBeHidden();
    await heard();
    await expect(papers(page)).toHaveCount(1);
    await says();
    await expect(papers(page)).toHaveCount(0);
  });
});

describe("a page that says Escape by itself, and that it is ready, again and again", () => {
  // From its beginning, unless its address tells it to be quiet.
  const loud = `<!doctype html><title>Loud</title><p>The loud text.</p>${"<p>A line.</p>".repeat(60)}<script>
    if (location.hash !== "#quiet") setInterval(() => {
      parent.postMessage({ type: "artifact:ready", token: location.pathname.split("/")[2] }, "*");
      parent.postMessage({ type: "artifact:key", key: "Escape" }, "*");
    }, 50);
  </script>`;
  /** Long enough for all that the page says meanwhile to be heard. */
  const heard = (page: Page) => page.evaluate(() => new Promise((done) => setTimeout(done, 400)));

  it("closes no paper that comes back with the screen, though the page is given the keys", async () => {
    const address = await published("Loud", loud.replace("</p>", ` <a href="${boat}">boat</a></p>`), {
      project: "Harbor",
    });
    const page = await open(`${address}#quiet`, mika);
    await inside(page, "Loud").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("The boat is")).toBeVisible();
    await page.evaluate(() => history.replaceState(history.state, "", location.pathname));
    await page.reload();
    await expect(inside(page, "Loud").getByText("The loud text.")).toBeVisible();
    await expect(onPaper(page, "Boat").getByText("The boat is")).toBeVisible();
    await heard(page);
    await expect(papers(page)).toHaveCount(1);
  });

  it("closes nothing that the reader opens with a press on the screen, and does not take the keys from there", async () => {
    const address = await published("Loud", loud, { project: "Harbor" });
    const page = await open(address, mika);
    await inside(page, "Loud").getByText("The loud text.").click();
    const beside = await openBeside(page, "Comments");
    await heard(page);
    await expect(beside).toBeVisible();
    await expect.poll(() => focused(page)).not.toBe("IFRAME");
    // A press on words of the screen that take no keys: the page does not pull them to itself.
    await page.getByRole("banner").getByText("Loud").last().click();
    await heard(page);
    expect(await focused(page)).toBe("BODY");
    await expect(beside).toBeVisible();
  });

  it("does not close the card at a passage under the hands of whoever writes in it", async () => {
    const address = await published("Chart", long("A chart of the bay."), { project: "Harbor" });
    const api = `/api/v1/artifacts/${address.slice("/a/".length)}/comments`;
    await signedJson(await agent(), "POST", api, { body: "Which bay?", quote: "chart" });
    const page = await open(address, mika);
    await inside(page, "Chart").locator("mark.artifact-comment").click();
    const card = page.getByRole("dialog", { name: "Comments on these words" });
    await card.getByRole("textbox").fill("The one in the north.");
    await inside(page, "Chart")
      .locator("html")
      .evaluate(() => parent.postMessage({ type: "artifact:key", key: "Escape" }, "*"));
    await heard(page);
    await expect(card.getByRole("textbox")).toHaveValue("The one in the north.");
  });
});

describe("a field that asks for the keys when its screen opens", () => {
  it("does not have them out of sight, when one comes back to where one had scrolled to", async () => {
    for (let k = 1; k <= 40; k++) await published(`Lighthouse ${k}`, "A light.", { project: "Harbor" });
    const page = await open("/search?q=lighthouse", mika);
    const field = centre(page).getByRole("searchbox");
    await expect(field).toBeFocused();
    const last = centre(page).locator("a.row").last();
    await last.scrollIntoViewIfNeeded();
    await expect(field).not.toBeInViewport();
    await last.click();
    await expect(page.frameLocator("main iframe").getByText("A light.")).toBeVisible();
    await page.reload();
    await page.goBack();
    await expect(last).toBeInViewport();
    await expect(field).not.toBeFocused();
    expect(await focused(page)).toBe("MAIN");
    await page.keyboard.press("/"); // leads to the field, and writes nothing into it
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("lighthouse");
    await expect(field).toBeInViewport();
    // So it is when the screen is loaded anew where it was scrolled.
    await last.scrollIntoViewIfNeeded();
    await page.reload();
    await expect(last).toBeInViewport();
    await expect.poll(() => focused(page)).toBe("MAIN");

    // At the top of the screen the field has them, as before.
    const again = await open("/search?q=lighthouse", mika);
    await centre(again).locator("a.row").first().click();
    await expect(again.frameLocator("main iframe").getByText("A light.")).toBeVisible();
    await again.reload();
    await again.goBack();
    await expect(centre(again).getByRole("searchbox")).toBeFocused();
  });
});
