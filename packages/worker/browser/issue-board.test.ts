/** The issues of a project on a board: carrying them to another column, with the mouse and with a finger. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { answered, BROWSER, comeBack, DESK, expect, hold, mayLog, open, PHONE, TABLET } from "./browser.ts";
import { beside, centre, follow, place, places, press, right, said, titles } from "./project.ts";
import { changed, issue, type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** Opens the board of a new project with these issues, each with its state. */
async function board(name: string, key: string, issues: Record<string, object>, screen: object = DESK): Promise<Page> {
  for (const [title, more] of Object.entries(issues)) await issue(title, { project: name, key, ...more });
  return open(`/p/${name}/issues?as=board`, mika, screen);
}
const column = (page: Page, name: string) => centre(page).getByRole("region", { name, exact: true });
const cards = (page: Page, name: string) => column(page, name).locator(".slips .w").allTextContents();
const card = (page: Page, title: string) => centre(page).getByRole("link", { name: title });
/** What the hand has. */
const ghost = (page: Page) => page.locator(".ghost");
/** How far the board is scrolled to the right. */
const far = (page: Page) =>
  centre(page)
    .locator(".board")
    .evaluate((one) => one.scrollLeft);

/** Takes a card with the mouse and holds it over something. */
async function take(page: Page, title: string, over: Locator): Promise<void> {
  const [from, to] = [await place(card(page, title)), await place(over)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await expect(ghost(page)).toContainText(title);
}
async function carry(page: Page, title: string, to: string): Promise<void> {
  await take(page, title, column(page, to));
  await page.mouse.up();
}
/** What the page sends to the site from now on. */
function sentBy(page: Page): string[] {
  const sent: string[] = [];
  page.on("request", (request) => request.method() === "POST" && sent.push(new URL(request.url()).pathname));
  return sent;
}

describe("carrying an issue on a board", () => {
  it("brings it to its new column at once, and can be undone", async () => {
    const page = await board("Reef", "REE", {
      "Count the corals": { state: "todo", priority: "high" },
      "Feed the fish": { state: "in_review", priority: "urgent" },
      "Mend the net": { state: "in_review" },
    });
    const goOn = await hold(page, /\/issues\/REE-1$/);
    await carry(page, "Count the corals", "In review");
    const among = ["Feed the fish", "Count the corals", "Mend the net"];
    expect(await cards(page, "In review"), "among those that are as urgent").toEqual(among);
    expect(await cards(page, "Not begun")).toEqual([]);
    await expect(ghost(page)).toHaveCount(0);
    goOn();
    await expect(said(page)).toContainText("REE-1 is now in “In review”");
    await expect(column(page, "In review").getByRole("heading")).toHaveText(/3$/);
    await expect(page, "letting go is no click").toHaveURL(/\/p\/Reef\/issues\?as=board$/);
    await page.reload();
    expect(await cards(page, "In review")).toEqual(among);

    await carry(page, "Feed the fish", "Done");
    await press(said(page), "Undo");
    await expect.poll(() => cards(page, "In review")).toEqual(among);
    await expect.poll(() => cards(page, "Done")).toEqual([]);
  });

  it("shows where it would go, and leaves it where it is anywhere else", async () => {
    const page = await board("Quay", "QUA", { "Dry the nets": { state: "todo" }, "Tar the ropes": { state: "todo" } });
    const sent = sentBy(page);
    const done = column(page, "Done");
    await take(page, "Dry the nets", done);
    await expect(done).toHaveClass(/takes/);
    await expect(card(page, "Dry the nets").first()).toHaveClass(/lifted/);
    for (const elsewhere of [centre(page).getByRole("searchbox"), column(page, "Not begun")]) {
      const { x, y } = await place(elsewhere);
      await page.mouse.move(x, y);
      await expect(page.locator(".takes")).toHaveCount(0);
    }
    await page.mouse.up();
    await expect(page.locator(".lifted")).toHaveCount(0);

    await take(page, "Dry the nets", done);
    await page.keyboard.press("Escape");
    await expect(ghost(page)).toHaveCount(0);
    await page.mouse.up();
    expect(await cards(page, "Not begun")).toEqual(["Tar the ropes", "Dry the nets"]);
    expect(sent).toEqual([]);
    await expect(page, "nor is that a click").toHaveURL(/\?as=board$/);
    await card(page, "Dry the nets").click();
    await expect(beside(page, "QUA-1")).toBeVisible();
  });

  it("goes back when the site cannot be reached, and says why", async () => {
    mayLog(/Failed to load resource|ERR_FAILED/);
    const page = await board("Cove", "COV", {
      "Coil the rope": { state: "todo" },
      "Paint the oars": { state: "todo" },
    });
    await page.route(/\/issues\/COV-2$/, (route) => route.abort());
    await carry(page, "Paint the oars", "Done");
    await expect(said(page)).toContainText("Not sent. Check your connection.");
    expect(await cards(page, "Not begun"), "to the place that it had").toEqual(["Paint the oars", "Coil the rope"]);
    expect(await cards(page, "Done")).toEqual([]);
    await page.unroute(/\/issues\/COV-2$/);
    await carry(page, "Paint the oars", "Done");
    await expect(said(page)).toContainText("COV-2 is now in “Done”");
  });

  it("shows that it is on its way, and is counted where it stands, until the site has answered", async () => {
    mayLog(/Failed to load resource|ERR_FAILED/);
    const page = await board("Firth", "FIR", {
      "Splice the line": { state: "todo" },
      "Grease the block": { state: "todo" },
      "Scrape the hull": { state: "in_progress" },
    });
    const count = (name: string) => column(page, name).getByRole("heading");
    const one = card(page, "Splice the line");
    const goOn = await hold(page, /\/issues\/FIR-1$/);
    await carry(page, "Splice the line", "In progress");
    await expect(one).toHaveClass(/on-way/);
    await expect(one).toHaveCSS("cursor", "progress");
    expect(Number(await one.evaluate((card) => getComputedStyle(card).opacity))).toBeLessThan(1);
    await expect(count("Not begun")).toHaveText("Not begun1");
    await expect(count("In progress")).toHaveText("In progress2");
    goOn();
    await expect(said(page)).toContainText("FIR-1 is now in “In progress”");
    await expect(one).not.toHaveClass(/on-way/);
    await expect(count("In progress")).toHaveText("In progress2");

    // Into a column that had none, and out of one that has none then.
    const goOnAgain = await hold(page, /\/issues\/FIR-2$/);
    await carry(page, "Grease the block", "In review");
    await expect(count("Not begun")).toHaveText("Not begun");
    await expect(count("In review")).toHaveText("In review1");
    goOnAgain();
    await expect(said(page)).toContainText("FIR-2 is now in “In review”");
    await expect(count("In review")).toHaveText("In review1");
    await expect(page.locator(".on-way")).toHaveCount(0);

    // What does not arrive is counted where it was again.
    await page.route(/\/issues\/FIR-3$/, (route) => route.abort());
    await carry(page, "Scrape the hull", "Done");
    await expect(said(page)).toContainText("Not sent");
    await expect(count("In progress")).toHaveText("In progress2");
    await expect(count("Done")).toHaveText("Done");
    await expect(page.locator(".on-way")).toHaveCount(0);
  });

  it("is said where one has gone on meanwhile, with the way to take it back from there", async () => {
    const page = await board("Narrows", "NAR", {
      "Stow the sail": { state: "todo" },
      "Check the buoy": { state: "todo" },
    });
    const goOn = await hold(page, /\/issues\/NAR-1$/);
    await carry(page, "Stow the sail", "In review");
    await card(page, "Check the buoy").click();
    await expect(beside(page, "NAR-2")).toBeVisible();
    goOn();
    await expect(said(page)).toContainText("NAR-1 is now in “In review”");
    await expect(beside(page, "NAR-2")).toBeVisible();
    expect(await cards(page, "In review")).toEqual(["Stow the sail"]);
    await expect(card(page, "Stow the sail")).not.toHaveClass(/on-way/);
    await press(said(page), "Undo");
    await expect(said(page)).toHaveText("Undone");
    await expect.poll(() => cards(page, "Not begun")).toEqual(["Stow the sail", "Check the buoy"]);
    await expect(beside(page, "NAR-2"), "and one stays where one is").toBeVisible();
    await expect(page).toHaveURL(/\?as=board&open=NAR-2$/);

    // On another screen too.
    const goOnAgain = await hold(page, /\/issues\/NAR-2$/);
    await carry(page, "Check the buoy", "In progress");
    expect(await cards(page, "In progress")).toEqual(["Check the buoy"]);
    await follow(places(page), /^Top/);
    await expect(page).toHaveURL(/\/p\/Narrows$/);
    goOnAgain();
    await expect(said(page)).toContainText("NAR-2 is now in “In progress”");
    await press(said(page), "Undo");
    await expect(said(page)).toHaveText("Undone");
    await expect(page).toHaveURL(/\/p\/Narrows$/);
  });

  it("goes on with several at once, whichever answer comes first", async () => {
    const page = await board("Inlet", "INL", {
      "Wash the sails": { state: "todo" },
      "Oil the winch": { state: "todo" },
    });
    const goOn = await hold(page, /\/issues\/INL-1$/);
    await carry(page, "Wash the sails", "In progress");
    // It is on its way, and nobody can take it before it has arrived.
    const { x, y } = await place(card(page, "Wash the sails"));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 200, y, { steps: 4 });
    await expect(ghost(page)).toHaveCount(0);
    await page.mouse.up();

    await carry(page, "Oil the winch", "In progress");
    await expect(said(page)).toContainText("INL-2 is now in “In progress”");
    expect((await cards(page, "In progress")).sort()).toEqual(["Oil the winch", "Wash the sails"]);
    const last = answered(page, /as=board$/);
    goOn();
    await last;
    expect((await cards(page, "In progress")).sort()).toEqual(["Oil the winch", "Wash the sails"]);
    await page.reload();
    expect((await cards(page, "In progress")).sort()).toEqual(["Oil the winch", "Wash the sails"]);
  });
});

describe("carrying an issue with a finger", { skip: BROWSER !== "chromium" }, () => {
  /** What a finger does, in steps. Playwright itself can only tap. */
  async function finger(page: Page) {
    const screen = await page.context().newCDPSession(page);
    const say = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
      screen.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
    return {
      put: (at: { x: number; y: number }) => say("touchStart", at),
      async move(from: { x: number; y: number }, to: { x: number; y: number }) {
        for (let step = 1; step <= 8; step++)
          await say("touchMove", {
            x: from.x + ((to.x - from.x) * step) / 8,
            y: from.y + ((to.y - from.y) * step) / 8,
          });
      },
      lift: () => say("touchEnd"),
    };
  }

  it("lifts it after a moment, and brings it to its new column", async () => {
    const page = await board("Pond", "PON", { "Lift the anchor": { state: "todo" } }, TABLET);
    const [from, to] = [await place(card(page, "Lift the anchor")), await place(column(page, "In progress"))];
    const hand = await finger(page);
    await hand.put(from);
    await expect(ghost(page)).toBeVisible();
    await hand.move(from, to);
    await expect(column(page, "In progress")).toHaveClass(/takes/);
    await hand.lift();
    await expect(said(page)).toContainText("PON-1 is now in “In progress”");
    await expect(page).toHaveURL(/\?as=board$/);
  });

  it("scrolls the board for whoever does not wait, and goes on by itself at its edge", async () => {
    const page = await board("Strait", "STR", { "Trim the sail": { state: "backlog" } }, PHONE);
    const from = await place(card(page, "Trim the sail"));
    const hand = await finger(page);
    // However slow this computer is, the finger does not rest.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 1000);
    await hand.put(from);
    await hand.move(from, { x: from.x - 150, y: from.y });
    await expect(ghost(page)).toHaveCount(0);
    await hand.lift();
    await expect.poll(() => far(page)).toBeGreaterThan(200);
    await page.clock.resume();
    // It goes on to the next column by itself, which has to be over.
    await expect(async () => {
      const before = await far(page);
      await page.waitForTimeout(100);
      expect(await far(page)).toBe(before);
    }).toPass();
    await centre(page)
      .locator(".board")
      .evaluate((one) => one.scrollTo({ left: 0, behavior: "instant" }));
    await expect.poll(async () => (await place(card(page, "Trim the sail"))).x).toBe(from.x);

    await hand.put(from);
    await expect(ghost(page)).toBeVisible();
    await hand.move(from, { x: 380, y: from.y });
    await expect(column(page, "In progress")).toHaveClass(/takes/);
    await hand.lift();
    await expect(said(page)).toContainText("STR-1 is now in “In progress”");
    await expect(card(page, "Trim the sail")).toBeInViewport({ ratio: 1 });
  });
});

describe("a board", () => {
  const many = (state: string, n: number) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`Plank ${i + 1} of the ${state}`, { state }]));

  it("brings an issue into sight that is chosen on it", async () => {
    const page = await board("Shore", "SHO", { "Sweep the pier": { state: "done" } }, TABLET);
    await card(page, "Sweep the pier").tap();
    await expect(beside(page, "SHO-1")).toBeVisible();
    await expect(card(page, "Sweep the pier")).toBeInViewport({ ratio: 1 });
  });

  it("is what one comes back to after it was chosen, until the list is", async () => {
    await issue("Caulk the seams", { project: "Bight", key: "BIG", state: "todo" });
    await issue("Mend the net", { project: "Fjord", key: "FJO", state: "todo" });
    const page = await open("/p/Bight/issues", mika);
    const asked: string[] = [];
    page.on("request", (request) => request.url().includes("/p/Bight") && asked.push(new URL(request.url()).search));
    const way = (name: string) => centre(page).getByRole("link", { name, exact: true });
    const leaveAndReturn = async () => {
      await follow(places(page), /^Top/);
      await expect(page).toHaveURL(/\/p\/Bight$/);
      await follow(places(page), /^Issues/);
      await expect(page).toHaveURL(/\/p\/Bight\/issues$/);
    };
    await way("Board").click();
    await expect(column(page, "Not begun")).toBeVisible();
    expect(asked, "once, and drawn with what was chosen").toEqual(["?as=board"]);
    await leaveAndReturn();
    await expect(column(page, "Not begun")).toBeVisible();
    await expect(way("Board")).toHaveAttribute("aria-current", "true");

    // From an issue that was opened on it, and after that is deleted.
    await card(page, "Caulk the seams").click();
    await follow(beside(page, "BIG-1"), "Open the issue");
    await follow(page.getByRole("navigation", { name: "Where this is" }), "Issues");
    await expect(column(page, "Not begun")).toBeVisible();
    await page.goBack();
    await press(right(page), "Delete the issue");
    await expect(said(page)).toContainText("BIG-1 is deleted");
    await expect(page.locator(".board")).toBeVisible();
    await press(said(page), "Undo");
    await expect(card(page, "Caulk the seams")).toBeVisible();

    await page.goto("/p/Fjord/issues");
    await expect(centre(page).locator(".board"), "another project is as it was left itself").toHaveCount(0);
    await page.goto("/p/Bight/issues");
    await expect(column(page, "Not begun")).toBeVisible();
    await way("List").click();
    await expect(centre(page).locator(".board")).toHaveCount(0);
    await expect(way("List")).toHaveAttribute("aria-current", "true");
    await leaveAndReturn();
    await expect.poll(() => titles(page)).toEqual(["Caulk the seams"]);
    await expect(centre(page).locator(".board")).toHaveCount(0);
  });

  it("has a card in sight again that comes back to a long column when its move is undone", async () => {
    const page = await board("Sound", "SOU", many("todo", 20), { viewport: { width: 1200, height: 600 } });
    // The one that was changed first is the last of its column.
    const last = card(page, "Plank 1 of");
    await last.scrollIntoViewIfNeeded();
    await carry(page, "Plank 1 of", "In review");
    await expect(said(page)).toContainText("SOU-1 is now in “In review”");
    await press(said(page), "Undo");
    await expect(said(page)).toHaveText("Undone");
    expect((await cards(page, "Not begun"))[0], "as the one that was changed last").toBe("Plank 1 of the todo");
    await expect(last).toBeInViewport({ ratio: 1 });
  });

  it("is on the way back as one has left it", async () => {
    const page = await board("Lagoon", "LAG", many("in_review", 12), PHONE);
    await card(page, "Plank 2 of").scrollIntoViewIfNeeded();
    await expect.poll(() => far(page)).toBeGreaterThan(900);
    const before = [await far(page), (await place(card(page, "Plank 2 of"))).y];
    await card(page, "Plank 2 of").tap();
    await follow(beside(page, "LAG-2"), "Open the issue");
    await expect(page).toHaveURL(/\/issues\/LAG-2$/);
    await page.goBack();
    await expect(beside(page, "LAG-2")).toBeVisible();
    expect([await far(page), (await place(card(page, "Plank 2 of"))).y]).toEqual(before);
  });

  it("follows what others do, and holds still what one looks at", async () => {
    const page = await board("Marina", "MAR", many("todo", 14), { viewport: { width: 1200, height: 600 } });
    const seen = card(page, "Plank 9 of");
    await seen.evaluate((one) => one.scrollIntoView({ block: "start" }));
    const { y } = await place(seen);
    await changed("MAR-1", { state: "in_progress" });
    await changed("MAR-2", { priority: "urgent" });
    await comeBack(page);
    await expect.poll(() => cards(page, "In progress")).toEqual(["Plank 1 of the todo"]);
    expect((await cards(page, "Not begun"))[0]).toBe("Plank 2 of the todo");
    expect(Math.abs((await place(seen)).y - y), "but for a part of a pixel").toBeLessThanOrEqual(1);
  });
});
