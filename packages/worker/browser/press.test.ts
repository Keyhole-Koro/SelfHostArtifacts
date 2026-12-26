/**
 * A press is answered at once, at the thing pressed, and does what was pressed: it looks taken until its screen is there,
 * a second press neither begins it anew nor does it twice, and nothing comes under a pointer or a finger that rests.
 */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { comeBack, expect, hold, inside, mayLog, open, PHONE } from "./browser.ts";
import { openBeside, strip } from "./page.ts";
import { beside, centre, left, places, project, said, UPRIGHT } from "./project.ts";
import { type Person, person, published } from "./seed.ts";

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
    await expect(said(page)).toContainText("Not sent");
    await expect(state(pane)).toHaveAccessibleName("State: Not begun");
    await expect(state(pane)).toHaveText("Not begun");
    await expect(taken(page)).toHaveCount(0);
  });
});
