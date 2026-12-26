/** Going from one screen of a project to the next: links, the way back, and what is asked for last. */
import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, it } from "@artifact/testing";
import type { Locator, Page } from "playwright";
import { answered, DESK, expect, hold, holdAnswer, mayLog, open, PHONE, TABLET } from "./browser.ts";
import {
  asked,
  beside,
  centre,
  change,
  choose,
  follow,
  heading,
  panel,
  place,
  places,
  press,
  project,
  pull,
  rail,
  right,
  said,
  search,
  UPRIGHT,
  withLateStyle,
} from "./project.ts";
import { issue, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** How far the pane is scrolled in which something is. */
const spot = (page: Page) => centre(page).evaluate((main) => main.scrollTop);

describe("the way back", () => {
  it("leads to the same spot of a list, and another list begins at its top", async () => {
    for (let k = 1; k <= 45; k++) await issue(`Barrel ${k}`, { project: "Strand", key: "STR", state: "todo" });
    for (let k = 1; k <= 30; k++) await published(`Map ${k}`, "Here.", { project: "Strand" });
    const page = await open("/p/Strand/issues", mika);
    await centre(page).getByRole("link", { name: "Barrel 12" }).scrollIntoViewIfNeeded();
    const spots = [await spot(page)];
    expect(spots[0]).toBeGreaterThan(500);
    await follow(places(page), "Pages");
    await expect(heading(page, "Pages")).toBeInViewport();
    const map = centre(page).getByRole("link", { name: /^Map 3\b/ });
    await map.scrollIntoViewIfNeeded();
    spots.push(await spot(page));

    await page.goto("/auth/login"); // It is no screen in the frame: from there the way back loads the list anew.
    await withLateStyle(page, () => page.goBack());
    await expect(map).toBeInViewport();
    expect(await spot(page)).toBe(spots[1]);
    await page.goBack();
    await expect(heading(page, "Issues")).toBeAttached();
    expect(await spot(page)).toBe(spots[0]);
    await page.goForward();
    await expect(heading(page, "Pages")).toBeAttached();
    expect(await spot(page)).toBe(spots[1]);
    await page.reload();
    expect(await spot(page)).toBe(spots[1]);
    await page.goto("/p/Strand/pages");
    expect(await spot(page)).toBe(0);
  });

  it("is not taken any more by whoever has gone forward again before it was there", async () => {
    await project("Bight", "BIG");
    const page = await open("/p/Bight", mika);
    await follow(places(page), "Issues");
    await expect(heading(page, "Issues")).toBeVisible();
    await page.reload(); // It has not kept the screen before any more.
    const goOn = await hold(page, /\/p\/Bight$/);
    await page.goBack();
    await page.goForward();
    const came = answered(page, /\/p\/Bight$/);
    goOn();
    await came;
    await expect(heading(page, "Issues")).toBeVisible();
    await expect(page).toHaveURL(/\/issues$/);
  });

  it("leaves out the place that one is at already", async () => {
    await project("Quay", "QUA");
    const page = await open("/p/Quay", mika);
    await follow(places(page), "Issues");
    await expect(heading(page, "Issues")).toBeVisible();
    for (const _ of [1, 2]) await Promise.all([answered(page, /\/issues$/), follow(places(page), "Issues")]);
    await page.goBack();
    await expect(heading(page, "Waiting for you")).toBeVisible();
  });
});

describe("a row of a table", () => {
  it("leads as a whole where its title does, in the project and out of it", async () => {
    await project("Isle", "ISL");
    const table = (of: "issues" | "pages"): FrontStep => ({
      put: { id: of, show: "list", of, as: "table", fields: ["title", "updated"] },
      in: "centre",
    });
    await change("Isle", 0, [table("issues"), table("pages")], asked);
    const page = await open("/p/Isle", mika);
    const besideTitle = (title: string) => centre(page).getByRole("row", { name: title }).getByRole("cell").last();
    await besideTitle("Paint the pier").click();
    await expect(beside(page, "ISL-2")).toBeVisible();
    await besideTitle("Map of the harbour").click();
    await expect(page).toHaveURL(/\/a\//);
  });
});

describe("an issue beside the lists", () => {
  it("begins at its top after another one, and leaves the pane as it was", async () => {
    const more = { project: "Delta", key: "DEL", state: "todo", body: "Rowed on.\n\n".repeat(60) };
    for (let k = 1; k <= 40; k++) await issue(`Barrel ${k}`, more);
    const all: FrontStep = { put: { id: "all", show: "list", of: "issues", limit: 40 }, in: "right" };
    await change("Delta", 0, [all], asked);
    const page = await open("/p/Delta", mika);
    const scrolled = (pane: Locator) => pane.evaluate(({ scrollTop }) => scrollTop);

    const row = right(page).getByRole("link", { name: "Barrel 20" });
    await row.scrollIntoViewIfNeeded();
    const spot = await scrolled(right(page));
    expect(spot).toBeGreaterThan(200);
    await row.click();
    const title = (k: number) => beside(page, `DEL-${k}`).getByRole("heading", { name: `Barrel ${k}` });
    await expect(title(20)).toBeInViewport();
    await beside(page, "DEL-20").getByRole("link", { name: "Open the issue" }).scrollIntoViewIfNeeded();
    await expect(title(20)).not.toBeInViewport();
    await follow(centre(page), "Barrel 40");
    await expect(title(40)).toBeInViewport();
    await follow(beside(page, "DEL-40"), "Close");
    await expect(row).toBeInViewport();
    expect(await scrolled(right(page))).toBe(spot);
  });
});

describe("the row of an issue", () => {
  it("stays where it is on the screen when the issue opens beside the list, and when that closes", async () => {
    const at = { project: "Fen", key: "FEN", state: "in_progress" };
    const long = "that takes one line in the whole width of the window, and two of them beside an open issue";
    for (let i = 1; i <= 24; i++) await issue(`Repair crane ${i}, with a title ${long}`, at);
    const page = await open("/p/Fen/issues", mika, UPRIGHT);
    const row = centre(page).getByRole("link", { name: "Repair crane 12," });
    const top = async () => (await row.boundingBox())!.y;
    await centre(page).evaluate((pane) => pane.scrollBy(0, 500));
    const before = await top();
    await row.click();
    await expect(beside(page, "FEN-12")).toBeVisible();
    expect(Math.abs((await top()) - before)).toBeLessThan(2);
    await follow(beside(page, "FEN-12"), "Close");
    await expect(beside(page, "FEN-12")).toHaveCount(0);
    expect(Math.abs((await top()) - before)).toBeLessThan(2);
  });
});

describe("what is asked for last", () => {
  it("is what is shown, however late the panes begin to glide", async () => {
    await project("Reef", "REE");
    const page = await open("/p/Reef", mika, { ...DESK, reducedMotion: "no-preference" });
    // A browser that has much to do takes its time.
    const changes = await page.evaluateHandle(() => {
      const changes: (() => void)[] = [];
      document.startViewTransition = ((change: () => void) => {
        changes.push(change);
        const done = Promise.resolve();
        return { ready: done, updateCallbackDone: done, finished: done };
      }) as unknown as typeof document.startViewTransition;
      return changes;
    });
    await follow(centre(page), "Paint the pier");
    await expect(page).toHaveURL(/open=REE-2$/);
    await Promise.all([answered(page, /\/p\/Reef$/), page.goBack()]);
    await changes.evaluate((changes) => changes.forEach((change) => change()));
    await expect(heading(page, "Waiting for you")).toBeVisible();
    await expect(beside(page, "REE-2")).toHaveCount(0);
  });

  it("is not a search that one has left", async () => {
    await project("Shoal", "SHO");
    const page = await open("/p/Shoal/issues", mika);
    await page.clock.pauseAt(Date.now() + 60_000);
    const searches: string[] = [];
    page.on("request", (request) => /q=/.test(request.url()) && searches.push(request.url()));
    await search(page).pressSequentially("paint");
    await follow(places(page), "Top");
    await expect(heading(page, "Waiting for you")).toBeVisible();
    await page.clock.runFor(1000);
    await follow(places(page), "Pages");
    await expect(heading(page, "Pages")).toBeVisible();
    expect(searches).toEqual([]);
  });

  it("stands in the field and in the list alike", async () => {
    await project("Jetty", "JET");
    const page = await open("/p/Jetty/issues", mika);
    const rows = centre(page).locator("[data-block=all] .row");
    const goOn = await hold(page, /q=paint/);
    await search(page).pressSequentially("paint");
    await page.waitForRequest(/q=paint/);
    await search(page).fill("");
    await page.waitForTimeout(400); // longer than it waits for the next letter
    await goOn();
    await expect(rows).toHaveCount(3);
    await expect(page).toHaveURL(/\/issues$/);

    await search(page).pressSequentially("crane");
    await expect(rows).toHaveCount(1);
    await page.goBack();
    await expect(rows).toHaveCount(3);
    await expect(search(page)).toHaveValue("");
  });

  it("is not where the answer to a form leads that comes late; what it changed shows all the same", async () => {
    await project("Mole", "MOL");
    const page = await open("/p/Mole", mika);
    const goOn = await hold(page, /\/comments$/);
    await choose(centre(page), "Steel");
    await follow(places(page), "Issues");
    await expect(heading(page, "Issues")).toBeVisible();
    const waits = rail(page).getByRole("link", { name: /Mole/ });
    await expect(waits).toContainText("1");
    goOn();
    await expect(waits).not.toContainText("1");
    await expect(heading(page, "Issues")).toBeVisible();

    // Also when the site had made that other screen before.
    await project("Ness", "NES");
    await page.goto("/p/Ness");
    const send = await hold(page, /\/NES-3\/comments$/);
    await choose(centre(page), "Steel");
    const show = await holdAnswer(page, /\/p\/Ness\/issues$/, () => follow(places(page), "Issues"));
    const isSent = answered(page, /\/p\/Ness\?/);
    send();
    await isSent;
    show();
    await expect(heading(page, "Issues")).toBeVisible();
    await expect(rail(page).getByRole("link", { name: /Ness/ })).not.toContainText("1");
  });
});

describe("a press while the panes glide", () => {
  /** Presses a link that has the panes glide, and stops them on their way. */
  async function stopAfter(link: Locator): Promise<void> {
    await link.click();
    await link.page().waitForFunction(() => {
      const glide = document
        .getAnimations()
        .filter(({ effect }) => (effect as KeyframeEffect).pseudoElement?.startsWith("::view-transition"));
      for (const one of glide) one.pause();
      return glide.length > 0;
    });
  }

  it("ends that, and counts once for what lies there", async () => {
    await project("Cape", "CAP");
    for (const [size, screen] of Object.entries({ desk: DESK, tablet: TABLET })) {
      const page = await open("/p/Cape", mika, { ...screen, reducedMotion: "no-preference" });
      const counted: string[] = [];
      page.on("request", (one) => /comments$|open=CAP-2$/.test(one.url()) && counted.push(one.url()));
      await stopAfter(centre(page).getByRole("link", { name: "Repair the crane" }));
      await pull(centre(page).getByRole("button", { name: /Hemp/ }), 0, 46); // It is let go on the answer below.
      await stopAfter(beside(page, "CAP-1").getByRole("link", { name: "Close" }));
      expect(counted, size).toHaveLength(0);
      const { x, y } = await place(centre(page).getByRole("link", { name: "Paint the pier" }));
      if (size === "tablet") await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      await expect(beside(page, "CAP-2"), size).toBeVisible();
      expect(counted, size).toHaveLength(1);
      await page.close();
    }
  });
});

describe("a press whose answer takes a while", () => {
  /** How much of the window the line at its top has crossed. */
  const line = (page: Page) =>
    page.evaluate(() => new DOMMatrix(getComputedStyle(document.documentElement, "::before").transform).a);

  it("shows that something is on its way, and leaves the focus where it is; a second one does nothing", async () => {
    await project("Basin", "BAS");
    const page = await open("/p/Basin?panel=ask", mika);
    const button = panel(page).getByRole("button", { name: "Send" });
    const onItsWay = panel(page).locator("form[aria-busy=true]");
    const goOn = await hold(page, /\/wishes$/);
    await panel(page).getByRole("textbox").fill("Put the map on the right");
    await button.press("Enter");
    await expect(onItsWay).toHaveCount(1);
    await expect.poll(() => line(page)).toBeGreaterThan(0.5);
    await button.press("Enter");
    goOn();
    await expect(said(page)).toHaveText("Kept for the next agent");
    await expect(panel(page).getByRole("listitem")).toHaveCount(1);
    await expect(onItsWay).toHaveCount(0);
    await expect(button).toBeFocused();
  });
});

describe("the line that says what was done", () => {
  it("ends as far from its edge as it begins from the other one", async () => {
    await project("Haven", "HAV");
    const page = await open("/p/Haven?open=HAV-2", mika, PHONE);
    await beside(page, "HAV-2").locator("summary", { hasText: "Not begun" }).click();
    await press(beside(page, "HAV-2"), "Done");
    await expect(said(page)).toHaveText("HAV-2 is now in “Done”Undo");
    const [start, end] = await said(page).evaluate((line) => {
      const words = (of: string) => {
        const range = document.createRange();
        range.selectNodeContents(line.querySelector(of)!);
        return range.getBoundingClientRect();
      };
      const { left, right } = line.getBoundingClientRect();
      return [words("p").left - left, right - words("button").right];
    });
    expect(end).toBeCloseTo(start!, 1);
  });
});

describe("a newer version of the site", () => {
  it("is loaded with the next press, and says all the same what that did", async () => {
    await project("Lock", "LOC");
    const page = await open("/p/Lock", mika, UPRIGHT);
    const style = page.locator("link[rel=stylesheet]");
    await style.first().evaluate((style: HTMLLinkElement) => {
      style.href += "#older";
    });
    await withLateStyle(page, () => choose(centre(page), "Steel"));
    await expect(said(page)).toContainText("LOC-3 is answered");
    const { y, height } = (await said(page).boundingBox())!;
    expect(UPRIGHT.viewport.height - y - height).toBeLessThan(40); // It is at the lower edge.
    await expect(style.first()).not.toHaveAttribute("href", /older/);
    await expect(page).toHaveURL(/\/p\/Lock$/);
  });
});

describe("a site that does not answer as it should", () => {
  it("is said in words, and the screen stays", async () => {
    await project("Weir", "WEI");
    const page = await open("/p/Weir", mika);
    mayLog(/Failed to load resource|status of 502/);
    const page502 = { status: 502, contentType: "text/html", body: "<!doctype html><h1>Bad gateway</h1>" };
    await page.route(/\/comments$/, (route) => route.fulfill(page502));
    await choose(centre(page), "Steel");
    await expect(said(page)).toHaveText("It did not work (502). Try again.");
    await page.context().setOffline(true);
    await follow(centre(page), "Paint the pier");
    await expect(said(page)).toHaveText("The site cannot be reached. Check your connection.");
    await expect(centre(page).getByText("Hemp or steel?")).toBeVisible();
    await expect(page).toHaveURL(/\/p\/Weir$/);
  });
});
