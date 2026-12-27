/**
 * A press is answered at once, at the thing pressed, and does what was pressed: it looks taken until its screen is there,
 * a second press neither begins it anew nor does it twice, and nothing comes under a pointer or a finger that rests.
 */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { comeBack, expect, hold, inside, mayLog, open, PHONE } from "./browser.ts";
import { openBeside, strip } from "./page.ts";
import { beside, centre, choose, left, place, places, project, said, UPRIGHT } from "./project.ts";
import { issue, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** What looks pressed, because it is on its way. */
const taken = (page: Page) => page.locator("[aria-busy=true]:is(a, summary, tr, button)");
/** Whether this does, right now: nobody waits for it. */
const isTaken = (one: Locator) => one.evaluate((pressed) => pressed.ariaBusy === "true");
const link = (where: Locator, name: string | RegExp) => where.getByRole("link", { name });
/** The projects at the edge. On home the centre has them too. */
const rail = (page: Page) => page.locator(".rail");

describe("what is pressed, when its screen takes a while", () => {
  /** Presses it while the site is slow to answer at `address`, and looks at it before and after the answer. */
  async function pressSlowly(page: Page, pressed: Locator, address: RegExp, there: RegExp): Promise<void> {
    const goOn = await hold(page, address);
    await pressed.click();
    expect(await isTaken(pressed), "at once").toBe(true);
    await expect(taken(page)).toHaveCount(1);
    await expect(page).not.toHaveURL(there);
    goOn();
    await expect(page).toHaveURL(there);
    await expect(taken(page)).toHaveCount(0);
    await page.unroute(address);
  }

  it("looks pressed at once and until then: in the rail, in the left pane, in a switch and in a line of places", async () => {
    await project("Harbor", "HAR");
    await project("Quay", "QUA");
    const boat = await published("Boat", "The boat is red.", { project: "Harbor" });
    const tides = await published("Tides", "High at noon.", { project: "Harbor" });
    const page = await open("/p/Quay", mika);
    await pressSlowly(page, link(rail(page), /^Harbor/), /\/p\/Harbor$/, /\/p\/Harbor$/);
    await page.goto(boat);
    await pressSlowly(page, link(left(page), "Tides").first(), new RegExp(`${tides}$`), new RegExp(`${tides}$`));
    const versions = link(await openBeside(page, "Details"), /^Versions/);
    await pressSlowly(page, versions, /\?versions=1/, /\?versions=1/);
    await expect(versions).toHaveAttribute("aria-current", "true");
    await page.goto("/p/Harbor/issues");
    await pressSlowly(page, link(centre(page), "Board"), /as=board/, /as=board/);
    await pressSlowly(page, link(centre(page), "Repair the crane"), /open=HAR-1/, /open=HAR-1/);

    const upright = await open("/p/Harbor", mika, UPRIGHT);
    await pressSlowly(upright, link(places(upright), /^Issues/), /\/issues$/, /\/issues$/);
  });

  it("looks pressed under a finger: a row on a phone, and a place at its lower edge", async () => {
    await project("Pier", "PIE");
    const page = await open("/p/Pier", mika, PHONE);
    const row = link(centre(page), "Repair the crane");
    const goOn = await hold(page, /open=PIE-1/);
    await row.tap();
    expect(await isTaken(row)).toBe(true);
    goOn();
    await expect(page).toHaveURL(/open=PIE-1/);
    await expect(taken(page)).toHaveCount(0);
  });

  it("is let go when its screen does not come", async () => {
    await project("Mole", "MOL");
    const page = await open("/", mika);
    mayLog(/Failed to load resource|net::ERR|due to access control checks/);
    await page.route(/\/p\/Mole$/, (route) => route.abort());
    const mole = link(rail(page), /^Mole/);
    await mole.click();
    await expect(said(page)).toContainText("cannot be reached");
    await expect(taken(page)).toHaveCount(0);
    await expect(link(rail(page), "Home")).toHaveAttribute("aria-current", "page");
  });

  it("is asked for once, however often it is pressed meanwhile, and another press goes where that one leads", async () => {
    await project("Jetty", "JET");
    await project("Wharf", "WHA");
    const page = await open("/", mika);
    let asked = 0;
    page.on("request", (request) => (asked += Number(/\/p\/Jetty$/.test(request.url()))));
    const goOn = await hold(page, /\/p\/Jetty$/);
    const jetty = link(rail(page), /^Jetty/);
    const steps = await page.evaluate(() => history.length);
    await jetty.click();
    await jetty.click();
    await jetty.press("Enter");
    expect(await isTaken(jetty)).toBe(true);
    expect(asked).toBe(1);
    goOn();
    await expect(page).toHaveTitle(/^Jetty/);
    expect(await page.evaluate(() => history.length), "one step").toBe(steps + 1);

    const stop = await hold(page, /\/p\/Jetty\/issues$/);
    const issues = link(left(page), /^Issues/);
    await issues.click();
    await link(rail(page), /^Wharf/).click();
    expect(await isTaken(issues), "what is not waited for any more").toBe(false);
    await expect(page).toHaveTitle(/^Wharf/);
    await expect(taken(page)).toHaveCount(0);
    stop();
  });
});

describe("a page that takes a while", () => {
  it("is asked for once when a newer version is to be shown, and the button looks pressed until then", async () => {
    const boat = await published("Boat", "The boat is red.", { project: "Quay" });
    const page = await open(boat, mika);
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await published("Boat", "The boat is blue.", { over: boat, base_version: 1 });
    await comeBack(page);
    const show = strip(page).getByRole("button", { name: "Show it" });
    let asked = 0;
    page.on("request", (request) => (asked += Number(request.url().includes("/token?lease=1"))));
    const goOn = await hold(page, /\/token\?lease=1/);
    await show.click();
    expect(await isTaken(show), "at once").toBe(true);
    await show.click();
    await show.press("Enter");
    expect(asked).toBe(1);
    goOn();
    await expect(inside(page, "Boat").getByText("The boat is blue.")).toBeVisible();
    await expect(strip(page)).toBeEmpty();
  });

  it("says that it is loading where it will be, until it is there", async () => {
    const boat = await published("Boat", "The boat is red.", { project: "Quay" });
    const tides = await published("Tides", "High at noon.", { project: "Quay" });
    const page = await open(boat, mika);
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    const waits = centre(page).getByText("Loading…");
    await expect(waits).toHaveCount(0);
    const goOn = await hold(page, /\/c\/[^/]+\/!artifact\/doc\.html/);
    await link(left(page), "Tides").first().click();
    await expect(page).toHaveURL(tides);
    await expect(waits).toBeVisible();
    goOn();
    await expect(inside(page, "Tides").getByText("High at noon.")).toBeVisible();
    await expect(waits).toHaveCount(0);
  });
});

describe("the button of a form, on a slow line", () => {
  it("looks pressed at once, until the answer is there", async () => {
    await project("Cove", "COV");
    const page = await open("/p/Cove", mika);
    const steel = centre(page).getByRole("button", { name: /Steel/ });
    const goOn = await hold(page, /\/comments$/);
    await steel.click();
    expect(await isTaken(steel)).toBe(true);
    goOn();
    await expect(said(page)).toContainText("Steel");
    await expect(taken(page)).toHaveCount(0);
  });
});

describe("a value that is changed where it stands, on a slow line", () => {
  const state = (pane: Locator) => pane.locator(".stands > summary").first();
  const pick = async (pane: Locator, name: string) => {
    await state(pane).click();
    await pane.getByRole("button", { name, exact: true }).click();
  };

  it("stands there at once and looks pressed, and what is chosen meanwhile is sent after it", async () => {
    await project("Dock", "DOC");
    const page = await open("/p/Dock/issues?open=DOC-2", mika);
    const pane = beside(page, "DOC-2");
    const sent: string[] = [];
    page.on("request", (request) => request.method() === "POST" && sent.push(request.postData() ?? ""));
    const goOn = await hold(page, /\/issues\/DOC-2$/);
    await pick(pane, "In review");
    await expect(state(pane)).toHaveAccessibleName("State: In review");
    await expect(state(pane)).toHaveText("In review");
    expect(await isTaken(state(pane))).toBe(true);
    await pick(pane, "Done");
    await expect(state(pane)).toHaveText("Done");
    expect(await isTaken(state(pane))).toBe(true);
    await pick(pane, "Done");
    goOn();
    await expect(said(page)).toContainText("DOC-2 is now in “Done”");
    await expect(state(pane)).toHaveAccessibleName("State: Done");
    await expect(taken(page)).toHaveCount(0);
    expect(sent.map((body) => new URLSearchParams(body).get("state"))).toEqual(["in_review", "done"]);
    await page.reload();
    await expect(state(pane)).toHaveAccessibleName("State: Done");
  });

  it("is as it was when the site cannot be told", async () => {
    await project("Slip", "SLI");
    const page = await open("/p/Slip/issues?open=SLI-2", mika);
    const pane = beside(page, "SLI-2");
    mayLog(/Failed to load resource|net::ERR|due to access control checks/);
    await page.route(/\/issues\/SLI-2$/, (route) => route.abort());
    await pick(pane, "In review");
    await expect(said(page)).toContainText("No answer from the site");
    await expect(state(pane)).toHaveAccessibleName("State: Not begun");
    await expect(state(pane)).toHaveText("Not begun");
    await expect(taken(page)).toHaveCount(0);
  });
});

/** What can be pressed at this point of the window, in its words; nothing if nothing there takes a press. */
const pressableAt = (page: Page, { x, y }: { x: number; y: number }) =>
  page.evaluate(
    ([x, y]) => document.elementFromPoint(x!, y!)?.closest("a, button, summary")?.textContent ?? "",
    [x, y],
  );
/** Whether something has been asked of the site by a press, right now. */
const isOnItsWay = (page: Page) => page.evaluate(() => document.documentElement.classList.contains("turning"));

describe("a second press at the same spot", () => {
  it("is not taken by what the first one has brought there", async () => {
    await project("Basin", "BAS");
    for (let k = 1; k <= 30; k++) await published(`Chart ${k}`, "Here.", { project: "Basin" });
    const page = await open("/p/Basin", mika);
    const spot = await place(link(left(page), /^Chart 28/));
    await page.mouse.click(spot.x, spot.y);
    await expect(page).toHaveTitle(/^Chart 28/);
    // The pane has the whole tree now, and another row of it lies there.
    const there = await pressableAt(page, spot);
    expect(there).toMatch(/^Chart (?!28)/);
    await page.mouse.click(spot.x, spot.y);
    expect(await isOnItsWay(page)).toBe(false);
    await expect(page).toHaveTitle(/^Chart 28/);
    // Whoever has seen what is there, and moves to press it, is heard.
    await page.mouse.move(spot.x + 30, spot.y);
    await page.mouse.click(spot.x + 30, spot.y);
    await expect(page).not.toHaveTitle(/^Chart 28/);
  });

  it("is not taken under a finger either: a double tap on a project opens the project", async () => {
    for (const name of ["Tarn", "Mere", "Loch", "Pond"]) await project(name, name.slice(0, 3).toUpperCase());
    const page = await open("/", mika, PHONE);
    const card = (await centre(page).locator("a.card", { hasText: "Pond" }).boundingBox())!;
    // Near the lower edge of the card: a row of the project's issues lies there afterwards.
    const spot = { x: card.x + card.width / 2, y: card.y + card.height - 6 };
    await page.touchscreen.tap(spot.x, spot.y);
    await expect(page).toHaveTitle(/^Pond/);
    expect(await pressableAt(page, spot)).toContain("Paint the pier");
    await page.touchscreen.tap(spot.x, spot.y);
    expect(await isOnItsWay(page)).toBe(false);
    await expect(page).toHaveURL(/\/p\/Pond$/);
  });
});

describe("a press beside an open menu", () => {
  it("closes the menu and does nothing else, with a pointer and with a finger", async () => {
    await project("Yard", "YAR");
    for (const screen of [undefined, PHONE]) {
      const page = await open("/p/Yard/issues", mika, screen);
      const filter = centre(page).locator("details[data-menu]", { hasText: "Filter" });
      const press = (at: { x: number; y: number }) =>
        screen ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y);
      await filter.locator("summary").click();
      await expect(filter).toHaveAttribute("open", "");
      const row = await place(link(centre(page), "Paint the pier"));
      await press(row);
      await expect(filter).not.toHaveAttribute("open", "");
      expect(await isOnItsWay(page)).toBe(false);
      await expect(page).toHaveURL(/\/issues$/);
      await press(row);
      await expect(page).toHaveURL(/open=YAR-2/);
    }
  });
});

describe("what lies under a pointer that rests", () => {
  it("is still there after the screen has followed what agents do, or takes no press for a moment", async () => {
    await project("Bight", "BIG");
    for (let k = 1; k <= 14; k++) await issue(`Barrel ${k}`, { project: "Bight", key: "BIG", state: "todo" });
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto("/p/Bight");
    const halfAMinute = () => page.clock.runFor(31_000);
    // An answer to a question, at the top of the centre
    const steel = await place(centre(page).getByRole("button", { name: /Steel/ }));
    await page.mouse.move(steel.x, steel.y);
    await halfAMinute();
    const more = { project: "Bight", key: "BIG", priority: "urgent" };
    await issue("Which anchor?", { ...more, decision: "Iron or stone?", choices: ["Iron", "Stone"] });
    await halfAMinute();
    await expect(centre(page).getByText("Which anchor?")).toBeAttached();
    expect(await pressableAt(page, steel)).toMatch(/Steel|^$/);
    // A row of a list
    const row = centre(page).locator("a.row", { hasText: "Barrel" }).nth(2);
    const name = (await row.locator(".w").textContent())!;
    await row.scrollIntoViewIfNeeded();
    const barrel = await place(row);
    await page.mouse.move(barrel.x, barrel.y);
    await halfAMinute();
    await issue("Lift the anchor", { ...more, state: "todo" });
    await halfAMinute();
    await expect(centre(page).getByText("Lift the anchor")).toBeAttached();
    expect(await pressableAt(page, barrel)).toMatch(new RegExp(`${name}(?!\\d)|^$`));
  });
});

describe("the line that says what was done", () => {
  it("stays as long as the pointer rests on it", async () => {
    await project("Firth", "FIR");
    const page = await open("/p/Firth", mika);
    await page.clock.install();
    await choose(centre(page), "Steel");
    const undo = said(page).getByRole("button", { name: "Undo" });
    const spot = await place(undo);
    await page.mouse.move(spot.x, spot.y);
    await page.clock.runFor(20_000);
    await expect(said(page)).toBeVisible();
    await page.mouse.move(spot.x, spot.y - 300);
    await page.clock.runFor(10_000);
    await expect(said(page)).toHaveCount(0);
  });

  it("does not hold back what others have done meanwhile, and stays when the screen shows that", async () => {
    await project("Cove", "COV");
    const page = await open("/p/Cove", mika);
    await page.clock.install(); // the line does not go while the test looks
    await choose(centre(page), "Steel");
    await expect(said(page).getByRole("button", { name: "Undo" })).toBeVisible();
    await issue("Lift the anchor", { project: "Cove", key: "COV", state: "todo" });
    await comeBack(page);
    await expect(centre(page).getByText("Lift the anchor")).toBeAttached();
    await expect(said(page).getByRole("button", { name: "Undo" })).toBeVisible();
    // It still does what it says.
    await said(page).getByRole("button", { name: "Undo" }).click();
    await expect(centre(page).getByText("Hemp or steel?")).toBeVisible();
  });

  it("says of a move that was not made, to somebody who is signed out, nothing of what they wrote", async () => {
    await project("Sound", "SOU");
    const page = await open("/p/Sound/issues?open=SOU-2", mika);
    const pane = beside(page, "SOU-2");
    await page.context().clearCookies();
    await pane.locator(".stands > summary").first().click();
    await pane.getByRole("button", { name: "Done", exact: true }).click();
    await expect(said(page)).toHaveText(/you are signed out/);
    await expect(said(page)).not.toContainText("What you wrote");
    await pane.getByRole("textbox").fill("Paint it red.");
    await pane.locator(".write button").click();
    await expect(said(page)).toContainText("What you wrote is kept on this device");
  });
});
