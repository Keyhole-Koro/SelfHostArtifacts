/** The place is kept: the lines that one was at stay in sight when the page gets another width, or comes again. */
import { beforeAll, describe, it } from "@codesk/testing";
import type { Locator, Page } from "playwright";
import { expect, inside, mayLog, onPaper, open, PHONE, paper, TABLET } from "./browser.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
let long: string;
const tide =
  "The tide comes in over the long flat sand and goes out again before anybody has counted the boats, and the harbour master writes it down. ";
beforeAll(async () => {
  mika = await person("Mika", "root");
  const more = { project: "Harbor" };
  const tides = await published("Tides", "High at noon.", more);
  const boat = await published("Boat", "Red.", more);
  const paragraph = (number: number) =>
    `Paragraph ${number}. ${tide.repeat(4)}${number === 16 ? `See the [tides](${tides}) and the [boat](${boat}).` : ""}`;
  const text = Array.from({ length: 40 }, (_, index) => paragraph(index + 1)).join("\n\n");
  long = await published("Long", text, more);
});

/** How far below the upper edge of its frame something is. */
const topOf = (one: Locator) => one.evaluate((element) => Math.round(element.getBoundingClientRect().top));
/** The paragraph that the upper edge of the page goes through, or else the first one below it. */
const atTheEdge = (page: Page) =>
  inside(page, "Long")
    .locator("html")
    .evaluate(() => {
      const first = [...document.querySelectorAll("p")].find((one) => one.getBoundingClientRect().bottom > 1);
      return first?.textContent?.slice(0, "Paragraph 16.".length).trim();
    });
const widthOf = async (page: Page, title = "Long") =>
  (await page.locator(`iframe[title="${title}"]`).boundingBox())!.width;
const UPRIGHT = { ...TABLET, viewport: { width: 834, height: 1194 } };

/** Opens the long page with the link of paragraph 16 in the middle, as after scrolling there. */
async function atTheLink(page: Page): Promise<Locator> {
  const link = inside(page, "Long").getByRole("link", { name: "tides" });
  await expect(inside(page, "Long").getByText("Paragraph 40.")).toBeAttached();
  await link.evaluate((one) => one.scrollIntoView({ block: "center" }));
  // The page says where it rests a moment after the last movement.
  await expect
    .poll(() => page.evaluate(() => (history.state as { spot?: number } | null)?.spot ?? 0))
    .toBeGreaterThan(0);
  return link;
}

describe("the lines that one reads", () => {
  it("stay where they are when a link opens a paper beside them, and when that closes", async () => {
    const page = await open(long, mika);
    const link = await atTheLink(page);
    const [before, wide] = [await topOf(link), await widthOf(page)];
    /** Whether something is as far below the upper edge as it was, but for a part of a pixel. */
    const isAt = (one: Locator, top: number) =>
      expect.poll(async () => Math.abs((await topOf(one)) - top)).toBeLessThanOrEqual(1);
    await link.click();
    await expect(onPaper(page, "Tides").getByText("High at noon.")).toBeVisible();
    expect(await widthOf(page)).toBeLessThan(wide - 200);
    await isAt(link, before);
    await expect(link).toBeInViewport();

    // A second paper makes the page narrower still, and the one that closes wider again.
    const second = inside(page, "Long").getByRole("link", { name: "boat" });
    const beside = await topOf(second);
    await second.click();
    await expect(onPaper(page, "Boat").getByText("Red.")).toBeVisible();
    await isAt(second, beside);
    await paper(page, "Boat").getByRole("button", { name: "Close" }).click();
    await paper(page, "Tides").getByRole("button", { name: "Close" }).click();
    await expect.poll(() => widthOf(page)).toBe(wide);
    await isAt(second, beside);
    await expect(link).toBeInViewport();
  });

  it("stay at the upper edge when what stands beside the page takes half of its width", async () => {
    const page = await open(long, mika, UPRIGHT);
    await atTheLink(page);
    const [first, wide] = [await atTheEdge(page), await widthOf(page)];
    expect(first).toMatch(/^Paragraph 1\d\.$/);
    await page.getByRole("link", { name: "This page" }).filter({ visible: true }).first().tap();
    await expect.poll(() => widthOf(page)).toBeLessThan(wide - 200);
    await expect.poll(() => atTheEdge(page)).toBe(first);
    await page.getByRole("region", { name: "This page" }).getByRole("link", { name: "Close" }).first().tap();
    await expect.poll(() => widthOf(page)).toBe(wide);
    await expect.poll(() => atTheEdge(page)).toBe(first);
  });

  it("stay at the upper edge of a page that scrolls in a box of its own, under a bar of its own", async () => {
    const style = "body{margin:0}header{height:48px}main{height:calc(100vh - 48px);overflow:auto}p{margin:16px}";
    const lines = Array.from({ length: 40 }, (_, index) => `<p>Paragraph ${index + 1}. ${tide.repeat(4)}</p>`);
    const html = `<!doctype html><style>${style}</style><header>Harbour</header><main>${lines.join("")}</main>`;
    const page = await open(await published("Boxed", html), mika, UPRIGHT);
    const text = inside(page, "Boxed");
    await text.getByText("Paragraph 16.").evaluate((one) => one.scrollIntoView({ block: "start" }));
    /** How far the paragraph is below the bar, which may be nowhere else than at the upper edge. */
    const under = () => text.getByText("Paragraph 16.").evaluate((one) => Math.round(one.getBoundingClientRect().top));
    await expect.poll(under).toBe(48);
    await text.locator("main").evaluate((box) => box.scrollBy(0, 40));
    await expect.poll(under).toBe(8);
    const wide = await widthOf(page, "Boxed");
    await page.getByRole("link", { name: "This page" }).filter({ visible: true }).first().tap();
    await expect.poll(() => widthOf(page, "Boxed")).toBeLessThan(wide);
    // A paragraph that was a sixth of its height above the edge is so again, with twice as many lines.
    await expect.poll(under).toBeLessThan(8);
    await expect.poll(under).toBeGreaterThan(-60);
  });

  it("stay to the nearest pixel when what is above them grows by a part of one", async () => {
    const style = `body{margin:0}h1{margin:0;height:1000px}p{margin:0;height:900px}
      @media(max-width:600px){h1{height:1100.75px}}`;
    const lines = `<h1>Tides</h1><p>${tide}</p><p>${tide}</p>`;
    const page = await open(await published("Grows", `<!doctype html><style>${style}</style>${lines}`), mika);
    const [first, wide] = [inside(page, "Grows").getByText(tide).first(), await widthOf(page, "Grows")];
    const top = () => first.evaluate((one) => one.getBoundingClientRect().top);
    await first.evaluate(() => window.scrollTo(0, 1200));
    await expect.poll(top).toBe(-200);
    await expect.poll(() => page.evaluate(() => (history.state as { spot?: number } | null)?.spot)).toBe(1200);
    await page.setViewportSize({ width: 560, height: 900 });
    await expect.poll(() => widthOf(page, "Grows")).toBeLessThan(wide);
    await expect.poll(async () => Math.abs((await top()) + 200)).toBeLessThanOrEqual(0.5);
  });

  it("stay at the upper edge when a phone is turned, and turned back", async () => {
    const page = await open(long, mika, PHONE);
    await atTheLink(page);
    const first = await atTheEdge(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => widthOf(page)).toBeGreaterThan(600);
    await expect.poll(() => atTheEdge(page)).toBe(first);
    await page.setViewportSize(PHONE.viewport);
    await expect.poll(() => widthOf(page)).toBeLessThan(400);
    await expect.poll(() => atTheEdge(page)).toBe(first);
  });
});

describe("a page of several files", () => {
  const rows = Array.from({ length: 60 }, (_, n) => `<p>Row ${n + 1} of the chart.</p>`).join("");
  const home = `<!doctype html><title>Chart</title><h1>Chart</h1><p><a href="other.html">other</a></p>${rows}`;
  const other = `<!doctype html><title>Other</title><h1>Other file</h1><a href="index.html">home</a>${rows}`;
  const scrolled = (page: Page) =>
    inside(page, "Chart")
      .locator("html")
      .evaluate(() => Math.round(scrollY));
  /** The page has heard from the screen that it keeps the file: then the keys are given to it, too. */
  const isReady = (page: Page) => expect(page.locator('iframe[title="Chart"]')).toBeFocused();
  const awayAndBack = async (page: Page) => {
    await page.getByRole("complementary", { name: "Left pane" }).getByRole("link", { name: "Boat" }).click();
    await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
    await page.goBack();
  };

  it("opens at the file that one was in, and at the place in it, on the way back and after a reload", async () => {
    const chart = await published("Chart", home, { project: "Harbor", files: { "other.html": other } });
    const page = await open(chart, mika);
    const text = inside(page, "Chart");
    await isReady(page);
    await text.getByRole("link", { name: "other" }).click();
    await expect(text.getByRole("heading", { name: "Other file" })).toBeVisible();
    await text.getByText("Row 30 of").evaluate((row) => row.scrollIntoView({ block: "start", behavior: "instant" }));
    const were = await scrolled(page);
    expect(were).toBeGreaterThan(500);
    await expect.poll(() => page.evaluate(() => (history.state as { spot?: number } | null)?.spot)).toBe(were);

    await awayAndBack(page);
    await expect(text.getByRole("heading", { name: "Other file" })).toBeVisible();
    await expect.poll(() => scrolled(page)).toBe(were);
    await page.reload();
    await expect(text.getByRole("heading", { name: "Other file" })).toBeVisible();
    await expect.poll(() => scrolled(page)).toBe(were);

    // The step back from the file leads to the one before it, also now that the frame is another one; and forth again.
    await page.goBack();
    await expect(text.getByRole("heading", { name: "Chart" })).toBeVisible();
    await expect(page).toHaveURL(chart);
    await page.goForward();
    await expect(text.getByRole("heading", { name: "Other file" })).toBeVisible();
    await expect.poll(() => scrolled(page)).toBe(were);

    // On to the first file by its link: that is where one comes back to then, at its top.
    await text.getByRole("link", { name: "home" }).evaluate((link) => link.scrollIntoView({ behavior: "instant" }));
    await text.getByRole("link", { name: "home" }).click();
    await expect(text.getByRole("heading", { name: "Chart" })).toBeVisible();
    await awayAndBack(page);
    await expect(text.getByRole("heading", { name: "Chart" })).toBeVisible();
    expect(await scrolled(page)).toBe(0);
    await page.goBack();
    await expect(text.getByRole("heading", { name: "Other file" })).toBeVisible();
  });

  it("takes a step for a link to another file each time, however soon the file is there", async () => {
    const chart = await published("Chart", home, { project: "Harbor", files: { "other.html": other } });
    const first = await open(chart, mika);
    // A browser that goes to the file while the screen takes the step loses that every second time.
    for (let time = 1; time <= 8; time++) {
      const page = await first.context().newPage();
      await page.goto(chart);
      const text = inside(page, "Chart");
      await isReady(page);
      const steps = await page.evaluate(() => history.length);
      await text.getByRole("link", { name: "other" }).click();
      await expect(text.getByRole("heading", { name: "Other file" })).toBeVisible();
      expect(await page.evaluate(() => history.length), `time ${time}`).toBe(steps + 1);
      await page.close();
    }
  });

  it("keeps no address that is not one of the page's own files, whatever the page says", async () => {
    const lies = `<!doctype html><title>Chart</title><h1>Chart</h1><button>Say</button><script>
      const base = location.pathname.replace(/[^/]*$/, "");
      const say = (at) => parent.postMessage({ type: "artifact:here", at }, "*");
      let said = 0;
      document.querySelector("button").onclick = () => {
        if (said++) return say(base + "other.html?row=2");
        for (const at of ["/account", base + "../../account", base + "a b", base + "x#y", "https://example.com/", 7]) say(at);
      };
    </script>`;
    const chart = await published("Chart", lies, { project: "Harbor", files: { "other.html": other } });
    const page = await open(chart, mika);
    const kept = () => page.evaluate(() => (history.state as { file?: string } | null)?.file ?? "none");
    await inside(page, "Chart").getByRole("button", { name: "Say" }).click();
    await page.waitForTimeout(500);
    expect(await kept()).toBe("none");
    await inside(page, "Chart").getByRole("button", { name: "Say" }).click();
    await expect.poll(kept).toBe("other.html?row=2");
  });

  it("names no place of the screen's own in the address, whatever the page says", async () => {
    // "projects" is the list of projects, which comes up over the screen of a phone when the address names it.
    const lies = `<!doctype html><title>Chart</title><h1>Chart</h1><p id="said"></p><script>
      const say = (message) => parent.postMessage(message, "*");
      addEventListener("load", () => {
        say({ type: "artifact:hash", hash: "#projects" });
        say({ type: "artifact:spot", y: 3 });
        say({ type: "artifact:hash", hash: "#projects", step: true });
        document.querySelector("#said").textContent = "Said so.";
      });
    </script>`;
    const chart = await published("Chart", lies, { project: "Harbor" });
    const page = await open(chart, mika);
    await expect(inside(page, "Chart").getByText("Said so.")).toBeVisible();
    await expect.poll(() => page.evaluate(() => (history.state as { spot?: number } | null)?.spot)).toBe(3);
    expect(new URL(page.url()).hash).toBe("");
  });

  it("opens at its first file when the one that one was in is not in the page any more", async () => {
    mayLog(/404/);
    const chart = await published("Chart", home, { project: "Harbor", files: { "other.html": other } });
    const page = await open(chart, mika);
    const text = inside(page, "Chart");
    await text.getByRole("link", { name: "other" }).click();
    await expect(text.getByRole("heading", { name: "Other file" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (history.state as { file?: string } | null)?.file)).toBe("other.html");
    await published("Chart", home.replace("other.html", "#none"), { over: chart });
    await page.reload();
    await expect(text.getByRole("heading", { name: "Chart" })).toBeVisible();
    await page.reload();
    await expect(text.getByRole("heading", { name: "Chart" })).toBeVisible();
  });

  it("has its place written into the history of the browser only so often, however often it says where it is", async () => {
    mayLog(/SecurityError|more than 100 times/); // what Safari says to a screen that writes too often
    // It says so from its beginning, and for one press of its button it asks for two hundred steps.
    const flood = `<!doctype html><title>Flood</title><h1>Flood</h1><button>Steps</button><p id="said"></p><script>
      const say = (message) => parent.postMessage(message, "*");
      const base = location.pathname.replace(/[^/]*$/, "");
      let n = 0;
      const all = setInterval(() => {
        n++;
        say({ type: "artifact:here", at: base + "index.html?n=" + (n % 2) });
        say({ type: "artifact:spot", y: n });
        say({ type: "artifact:hash", hash: "#at" + n });
        if (n < 300) return;
        clearInterval(all);
        document.querySelector("#said").textContent = "Said it " + n + " times.";
      }, 2);
      document.querySelector("button").onclick = () => {
        for (let k = 0; k < 100; k++) {
          say({ type: "artifact:hash", hash: "#step" + k, step: true });
          say({ type: "artifact:file", at: base + "other.html?k=" + k, hash: "" });
        }
      };
    </script>`;
    const address = await published("Flood", flood, { project: "Harbor", files: { "other.html": other } });
    const page = await open("about:blank", mika);
    await page.addInitScript(() => {
      if (window !== top) return;
      const written = { replaceState: 0, pushState: 0 };
      Object.assign(window, { written });
      for (const how of ["replaceState", "pushState"] as const) {
        const write = history[how].bind(history);
        history[how] = (...all) => {
          written[how]++;
          write(...all);
        };
      }
    });
    const written = () =>
      page.evaluate(() => ({
        ...(window as unknown as { written: { replaceState: number; pushState: number } }).written,
      }));
    await page.goto(address);
    await expect(inside(page, "Flood").getByText("Said it 300 times.")).toBeVisible();
    expect((await written()).replaceState).toBeLessThan(30);
    // What it said last is kept all the same, a moment later.
    await expect.poll(() => page.evaluate(() => (history.state as { spot?: number } | null)?.spot)).toBe(300);
    await expect(page).toHaveURL(`${address}#at300`);

    const before = await written();
    await inside(page, "Flood").getByRole("button", { name: "Steps" }).click();
    await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));
    expect((await written()).pushState - before.pushState).toBeLessThanOrEqual(5);
    // The screen's own steps are not used up by that: its links lead on.
    await page.getByRole("complementary", { name: "Left pane" }).getByRole("link", { name: "Boat" }).click();
    await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
  });
});
