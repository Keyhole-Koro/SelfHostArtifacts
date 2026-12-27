/**
 * The steps of the way back: what one looks at beside a screen is one step however often one looks, a round through a
 * form ends where it began, and no press of Back shows the same once more.
 */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { expect, inside, mayLog, onPaper, open, PHONE, paper } from "./browser.ts";
import { beside as besidePage, openBeside, textOf } from "./page.ts";
import {
  askAtTheRight,
  asked,
  bar,
  beside,
  centre,
  change,
  follow,
  panel,
  press,
  project,
  pull,
  said,
  UPRIGHT,
} from "./project.ts";
import { issue, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** Presses the cross of what stands beside a screen. The upper edge of a sheet closes it too, and is called the same. */
const close = (what: Locator) => what.locator("a[data-close]").click();

/** What the window shows, without the name of the site. */
const address = (page: Page): string => page.url().replace(/^https?:\/\/[^/]+/, "");

/**
 * Presses Back until the window has left the addresses that begin like this. Returns the addresses that it came by,
 * and fails when a press has led to the address that was there already.
 */
async function wayOut(page: Page, from: string): Promise<string[]> {
  const way: string[] = [];
  while (address(page).startsWith(from)) {
    const before = page.url();
    // A person presses it when the screen has changed, and the browser knows by then at which step it is.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.goBack();
    // The browser may say that it is there when the screen has only noted something at its step: a moment more.
    await expect
      .poll(() => page.url(), { message: "a press of Back leads somewhere else", timeout: 3000 })
      .not.toBe(before);
    if (address(page).startsWith(from)) way.push(address(page));
    expect(way.length, "the way out has an end").toBeLessThan(12);
  }
  return way;
}

describe("what stands beside a page", () => {
  it("is one step, however often one looks at it and however it is closed", async () => {
    const boat = await published("Boat", "The boat is red.");
    const page = await open(boat, mika);
    const opens = page.getByRole("link", { name: "This page" });
    const ways = [
      () => opens.click(),
      () => close(besidePage(page)),
      () => page.keyboard.press("Escape"),
      () => page.getByRole("banner").getByRole("link", { name: "Comments" }).click(),
    ];
    for (const closeIt of ways) {
      await openBeside(page, "Details");
      await openBeside(page, "Versions");
      await openBeside(page, "Comments");
      await closeIt();
      await expect(besidePage(page)).toBeHidden();
      await expect(page).toHaveURL(boat);
    }
    expect(await wayOut(page, boat)).toEqual([]);
  });

  it("closes with one step back, which nothing that was closed comes after, and opens again with the one forward", async () => {
    const boat = await published("Boat", "The boat is red.");
    const page = await open(boat, mika);
    await openBeside(page, "Details");
    await openBeside(page, "Versions");
    await page.goBack();
    await expect(besidePage(page)).toBeHidden();
    await expect(page).toHaveURL(boat);
    await page.goForward();
    await expect(besidePage(page).getByRole("link", { name: "Version 1" })).toBeVisible();
    await close(besidePage(page));
    await expect(besidePage(page)).toBeHidden();
    await page.goForward();
    await expect(besidePage(page).getByRole("link", { name: "Version 1" })).toBeVisible();
    expect(await wayOut(page, boat)).toEqual([boat]);
  });

  it("is what was opened with the page, and closing it leaves no step to it", async () => {
    const boat = await published("Boat", "The boat is red.");
    const page = await open(`${boat}?about=1`, mika);
    await openBeside(page, "Versions");
    await close(besidePage(page));
    await expect(besidePage(page)).toBeHidden();
    expect(await wayOut(page, boat)).toEqual([]);
  });

  it("goes down for good on a phone, however it is closed", async () => {
    const boat = await published("Boat", "The boat is red.");
    const page = await open(boat, mika, PHONE);
    const sheet = besidePage(page);
    const ways = [
      () => pull(sheet.locator(".grab"), 0, 400),
      () => close(sheet),
      () => page.mouse.click(195, 40), // above it, on what it shades
    ];
    for (const closeIt of ways) {
      await openBeside(page, "Details");
      await openBeside(page, "Comments");
      await expect(sheet.locator(".grab")).toBeInViewport(); // It has come up.
      await closeIt();
      await expect(sheet).toBeHidden();
      await expect(page).toHaveURL(boat);
    }
    expect(await wayOut(page, boat)).toEqual([]);
  });
});

describe("an older version of a page", () => {
  const plan = async () => {
    const lines = (day: string) =>
      `${"A line.\n\n".repeat(60)}Sail on ${day}.\n\n${"A line.\n\n".repeat(60)}Take bread.\n\n${"A line.\n\n".repeat(60)}`;
    const at = await published("Plan", lines("Monday"));
    await published("Plan", lines("Tuesday"), { over: at, base_version: 1 });
    await published("Plan", lines("Friday"), { over: at, base_version: 2 });
    return at;
  };
  const bar = (page: Page, n: number) => page.getByRole("group", { name: `Version ${n}` });
  /** How far from the upper edge of the page some words are. */
  const topOf = (words: Locator) => words.evaluate((one) => Math.round(one.getBoundingClientRect().top));

  it("is one step from the latest, whichever ones one looks at, and the way to the latest is that step back", async () => {
    const at = await plan();
    const page = await open(at, mika);
    const versions = await openBeside(page, "Versions");
    for (const n of [1, 2, 1]) {
      await versions.getByRole("link", { name: `Version ${n}` }).click();
      await expect(bar(page, n)).toBeVisible();
    }
    await close(versions);
    await expect(versions).toBeHidden();
    await expect(page).toHaveURL(`${at}/v/1`);
    await bar(page, 1).getByRole("link", { name: "Show the latest" }).click();
    await expect(inside(page, "Plan").getByText("Sail on Friday.")).toBeVisible();
    await expect(page).toHaveURL(at);
    await page.goForward();
    await expect(bar(page, 1)).toBeVisible();
    expect(await wayOut(page, at)).toEqual([at]);
  });

  it("shows the lines that one was at, and so does the latest after it", async () => {
    const at = await plan();
    const page = await open(at, mika);
    const [sail, bread] = ["Sail on", "Take bread."].map((words) => inside(page, "Plan").getByText(words));
    /** Turns the wheel over the page, and waits until the page has said where it rests. */
    const wheel = async (down: number, least: number) => {
      await page.mouse.move(500, 450);
      await page.mouse.wheel(0, down);
      await expect
        .poll(() => page.evaluate(() => (history.state as { spot?: number } | null)?.spot ?? 0))
        .toBeGreaterThan(least);
    };
    await expect(inside(page, "Plan").getByText("Sail on Friday.")).toBeAttached();
    await wheel(2000, 1500);
    const before = await topOf(sail!);
    const versions = await openBeside(page, "Versions");
    await versions.getByRole("link", { name: "Version 1" }).click();
    await expect(inside(page, "Plan").getByText("Sail on Monday.")).toBeInViewport();
    await expect.poll(() => topOf(sail!)).toBe(before);

    await wheel(2400, 3500);
    const further = await topOf(bread!);
    await bar(page, 1).getByRole("link", { name: "Show the latest" }).click();
    await expect(inside(page, "Plan").getByText("Sail on Friday.")).toBeAttached();
    await expect.poll(() => topOf(bread!)).toBe(further);

    await versions.getByRole("link", { name: "Version 2" }).click();
    await expect(inside(page, "Plan").getByText("Sail on Tuesday.")).toBeAttached();
    await expect.poll(() => topOf(bread!)).toBe(further);
    await page.getByRole("button", { name: "Go back to this version" }).click();
    await expect(said(page)).toContainText("Version 2 is the latest again");
    await expect(inside(page, "Plan").getByText("Sail on Tuesday.")).toBeAttached();
    await expect.poll(() => topOf(bread!)).toBe(further);
    // The step has the place with it, for whoever comes back to it from another screen.
    expect(await page.evaluate(() => (history.state as { spot?: number }).spot)).toBeGreaterThan(3500);
  });

  it("is in sight on a phone as soon as it is chosen: the sheet with the versions goes down", async () => {
    const at = await plan();
    const page = await open(at, mika, PHONE);
    const versions = await openBeside(page, "Versions");
    await versions.getByRole("link", { name: "Version 1" }).tap();
    await expect(bar(page, 1)).toBeVisible();
    await expect(versions).toBeHidden();
    await expect(inside(page, "Plan").getByText("A line.").first()).toBeInViewport();
    await expect(page).toHaveURL(`${at}/v/1`);
    expect(await wayOut(page, at)).toEqual([at]);
  });
});

describe("a comparison of two versions", () => {
  it("is one step, whichever versions one chooses to compare", async () => {
    const at = await published("Plan", "Sail on Monday.");
    await published("Plan", "Sail on Tuesday.", { over: at, base_version: 1 });
    await published("Plan", "Sail on Friday.", { over: at, base_version: 2 });
    const page = await open(at, mika);
    const versions = await openBeside(page, "Versions");
    await versions.getByRole("link", { name: "Changes" }).first().click();
    await expect(page.getByRole("deletion")).toHaveText("Sail on Tuesday.");
    const [from, to] = ["Before", "After"].map((name) => page.getByRole("combobox", { name }));
    await from!.selectOption("Version 1");
    await expect(page).toHaveURL(/diff\?from=1&to=3$/);
    await expect(page.getByRole("deletion")).toHaveText("Sail on Monday.");
    await to!.selectOption("Version 2");
    await expect(page.getByRole("insertion")).toHaveText("Sail on Tuesday.");
    await from!.selectOption("Version 2");
    await expect(page).toHaveURL(/diff\?from=2&to=2$/);
    // One press of Back leaves it, for the page with its versions.
    expect(await wayOut(page, `${at}/diff`)).toEqual([]);
    await expect(page).toHaveURL(`${at}?versions=1`);
    await page.goForward();
    await expect(page).toHaveURL(/diff\?from=2&to=2$/);
    await expect(from!).toHaveValue("2");
  });
});

describe("a paper on a narrow page, which is a step of its own,", () => {
  it("stays when what stands beside the page is closed, and closes with the step back", async () => {
    const more = { project: "Quay" };
    const boat = await published("Boat", "Red.", more);
    const map = await published("Map", `The [boat](${boat}).`, more);
    const page = await open(map, mika, UPRIGHT);
    await openBeside(page, "Details");
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("Red.")).toBeVisible();
    await close(besidePage(page));
    await expect(besidePage(page)).toBeHidden();
    await expect(onPaper(page, "Boat").getByText("Red.")).toBeVisible();
    await page.goBack();
    await expect(paper(page, "Boat")).toHaveCount(0);
    await expect(inside(page, "Map").getByRole("link", { name: "boat" })).toBeVisible();
  });
});

describe("an issue beside a list", () => {
  it("is one step, whichever issues one looks at, and closing it takes that step back", async () => {
    await project("Harbor", "HAR");
    const list = "/p/Harbor/issues";
    const page = await open(list, mika);
    for (const [title, key] of [
      ["Repair the crane", "HAR-1"],
      ["Paint the pier", "HAR-2"],
      ["Which rope?", "HAR-3"],
    ] as const) {
      await follow(centre(page), title);
      await expect(beside(page, key)).toBeVisible();
    }
    await close(beside(page, "HAR-3"));
    await expect(beside(page, "HAR-3")).toBeHidden();
    await follow(centre(page), "Paint the pier");
    await expect(beside(page, "HAR-2")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(beside(page, "HAR-2")).toBeHidden();
    await expect(page).toHaveURL(list);
    await page.goForward();
    await expect(beside(page, "HAR-2")).toBeVisible();
    expect(await wayOut(page, list)).toEqual([list]);
  });

  it("stays one step when the list beside it is put in another order, or shown as a board", async () => {
    await project("Wharf", "WHA");
    const list = "/p/Wharf/issues";
    const page = await open(list, mika);
    await follow(centre(page), "Board");
    await expect(page).toHaveURL(/as=board/);
    await follow(centre(page), "Paint the pier");
    await expect(beside(page, "WHA-2")).toBeVisible();
    await follow(centre(page), "List");
    await expect(page).not.toHaveURL(/as=board/);
    await expect(beside(page, "WHA-2")).toBeVisible();
    // The step before the issue was the board.
    expect(await wayOut(page, list)).toEqual([`${list}?as=board`]);
  });

  it("goes down for good on a phone", async () => {
    await project("Cove", "COV");
    const list = "/p/Cove/issues";
    const page = await open(list, mika, PHONE);
    const ways = [
      (sheet: Locator) => pull(sheet.locator(".grab"), 0, 200),
      () => page.mouse.click(195, 40),
      (sheet: Locator) => close(sheet),
    ];
    for (const closeIt of ways) {
      await follow(centre(page), "Paint the pier");
      await expect(beside(page, "COV-2").locator(".grab")).toBeInViewport(); // It has come up.
      await closeIt(beside(page, "COV-2"));
      await expect(beside(page, "COV-2")).toBeHidden();
      await expect(page).toHaveURL(list);
    }
    expect(await wayOut(page, list)).toEqual([]);
  });
});

describe("a switch", () => {
  it("between the pages in one order and in another is no step", async () => {
    for (const title of ["Map", "Tides", "Lamps"]) await published(title, "Here.", { project: "Reef" });
    const list = "/p/Reef/pages";
    const page = await open(list, mika);
    for (const order of ["Newest", "Reading order", "Newest"]) {
      await follow(centre(page), order);
      await expect(centre(page).getByRole("link", { name: order })).toHaveAttribute("aria-current", "true");
    }
    expect(await wayOut(page, list)).toEqual([]);
  });
});

describe("an agent's idea for the screen of a project", () => {
  const idea = async (name: string, key: string) => {
    await project(name, key);
    await change(name, 0, askAtTheRight, { why: "The work is what you look for" });
    const page = await open(`/p/${name}`, mika);
    await follow(centre(page), "Preview");
    await expect(bar(page, "Compare")).toBeVisible();
    return page;
  };

  it("is one step, however often one compares it with the screen as it is", async () => {
    const page = await idea("Garden", "GAR");
    const compare = bar(page, "Compare");
    for (let i = 0; i < 3; i++)
      for (const side of ["Now", "Proposal"]) {
        await follow(compare, side);
        await expect(compare.getByRole("link", { name: side })).toHaveAttribute("aria-current", "true");
      }
    expect(await wayOut(page, "/p/Garden?")).toEqual([]);
    await expect(bar(page, "Compare")).toBeHidden();
    await page.goForward();
    await expect(bar(page, "Compare")).toBeVisible();
    await close(bar(page, "Compare"));
    await expect(bar(page, "Compare")).toBeHidden();
    expect(await wayOut(page, "/p/Garden")).toEqual([]);
  });

  for (const answer of ["Use it", "No, thanks"])
    it(`leaves no step behind when the answer is "${answer}"`, async () => {
      const name = answer === "Use it" ? "Orchard" : "Meadow";
      const page = await idea(name, name.slice(0, 3).toUpperCase());
      await follow(bar(page, "Compare"), "Now");
      await press(bar(page, "Compare"), answer);
      await expect(bar(page, "Compare")).toBeHidden();
      await expect(said(page)).toBeVisible();
      await expect(page).toHaveURL(`/p/${name}`);
      expect(await wayOut(page, `/p/${name}`)).toEqual([]);
    });
});

describe("changing the screen of a project", () => {
  it("is one step with its panel, its history and the look at how it was, and none when it is closed", async () => {
    await project("Skerry", "SKE");
    await change("Skerry", 0, askAtTheRight, asked);
    const page = await open("/p/Skerry", mika);
    const opens = page.getByRole("banner").getByRole("link", { name: "Change this screen" });
    await opens.click();
    await follow(panel(page), "History");
    await follow(panel(page), /The first screen/);
    await expect(bar(page, "An earlier screen")).toBeVisible();
    await close(bar(page, "An earlier screen"));
    await expect(panel(page).getByRole("link", { name: "History" })).toHaveAttribute("aria-current", "true");
    await page.goBack();
    await expect(panel(page)).toBeHidden();
    await expect(page).toHaveURL("/p/Skerry");
    await page.goForward();
    await expect(panel(page)).toBeVisible();
    await opens.click();
    await expect(panel(page)).toBeHidden();
    expect(await wayOut(page, "/p/Skerry")).toEqual([]);
  });

  it("by hand is one step, whichever blocks one takes up, and none when one is done", async () => {
    await project("Islet", "ISL");
    const page = await open("/p/Islet", mika);
    await page.getByRole("banner").getByRole("link", { name: "Change this screen" }).click();
    await follow(panel(page), "Arrange the blocks");
    const tools = bar(page, "Arrange the blocks");
    for (const name of ["Next up", "Waiting for you", "Next up"]) {
      await centre(page).getByRole("link", { name, exact: true }).click();
      await expect(tools).toContainText(name);
    }
    await press(tools, "Up");
    await expect
      .poll(() =>
        centre(page)
          .locator("[data-block] > a")
          .evaluateAll((all) => all.map((one) => one.ariaLabel)),
      )
      .toEqual(["Waiting for you", "Next up", "In review / In progress"]);
    await page.goBack();
    await expect(tools).toBeHidden();
    await expect(page).toHaveURL("/p/Islet");
    await page.goForward();
    await expect(tools).toBeVisible();
    await follow(tools, "Done");
    await expect(said(page)).toContainText("The new arrangement is in use");
    await expect(page).toHaveURL("/p/Islet");
    expect(await wayOut(page, "/p/Islet")).toEqual([]);
  });
});

describe("a round through the editor of a page", () => {
  it("ends at the step from which it began, whether one saves or gives up", async () => {
    const boat = await published("Boat", "The boat is red.");
    // From another screen of the site: Safari signs nobody in who comes forward again from an empty window.
    const page = await open("/settings", mika);
    await page.goto(boat);
    const edit = page.getByRole("banner").getByRole("link", { name: "Edit" });
    for (let i = 0; i < 3; i++) {
      await edit.click();
      await expect(textOf(page)).toBeFocused();
      await page.getByRole("link", { name: "Cancel" }).click();
      await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
      await expect(page).toHaveURL(boat);
    }
    await edit.click();
    await textOf(page).getByText("The boat is red.").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" It floats.");
    await press(page, "Save");
    await expect(inside(page, "Boat").getByText("The boat is red. It floats.")).toBeVisible();
    await expect(said(page)).toContainText("Saved");
    await expect(page).toHaveURL(boat);
    expect(await wayOut(page, boat)).toEqual([]);
    await page.goForward();
    await expect(inside(page, "Boat").getByText("The boat is red. It floats.")).toBeVisible();
    await page.goForward();
    await expect(textOf(page)).toBeVisible();
  });
});

describe("a round through the editor of a page, begun while something stood beside the page,", () => {
  it("ends at the page alone, and leaves no step behind for what stood there", async () => {
    const boat = await published("Boat", "The boat is red.");
    const page = await open(boat, mika);
    const edit = page.getByRole("banner").getByRole("link", { name: "Edit" });
    await openBeside(page, "Details");
    await edit.click();
    await expect(textOf(page)).toBeFocused();
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await expect(besidePage(page)).toBeHidden();
    await expect(page).toHaveURL(boat);

    await openBeside(page, "Comments");
    await edit.click();
    await textOf(page).getByText("The boat is red.").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" It floats.");
    await press(page, "Save");
    await expect(inside(page, "Boat").getByText("The boat is red. It floats.")).toBeVisible();
    await expect(said(page)).toContainText("Saved");
    await expect(besidePage(page)).toBeHidden();
    await expect(page).toHaveURL(boat);
    expect(await wayOut(page, boat)).toEqual([]);
  });
});

describe("a page that went to the trash", () => {
  it("says so one step back, in its project, and comes back from there", async () => {
    await published("Keel", "Below the water.", { project: "Sloop" });
    const mast = await published("Mast", "Above the deck.", { project: "Sloop" });
    const page = await open("/p/Sloop/pages", mika);
    const list = centre(page).locator("[data-block=all]");
    await follow(list, "Mast");
    await openBeside(page, "Details");
    await press(besidePage(page), "Move to the trash");
    await expect(said(page)).toContainText("The page is in the trash");
    // To programs, and to whoever cannot bring it back, the address is that of nothing.
    mayLog(/status of 404/);
    await page.goBack();
    // Not on a bare screen: the project is around it, and the way to bring the page back is under the eyes.
    await expect(centre(page)).toContainText("“Mast” is in the trash");
    await expect(page).toHaveURL(mast);
    await expect(page.getByRole("banner").getByRole("link", { name: "Pages" })).toBeVisible();
    await expect(page.locator('iframe[title="Mast"]')).toBeHidden();
    await page.goForward();
    await expect(list).not.toContainText("Mast");
    await page.goBack();
    await press(centre(page), "Bring it back");
    await expect(inside(page, "Mast").getByText("Above the deck.")).toBeVisible();
    await expect(said(page)).toContainText("The page is back");
    await expect(page).toHaveURL(mast);
    await page.goForward();
    await expect(list).toContainText("Mast");
    expect(await wayOut(page, "/")).toEqual([mast, "/p/Sloop/pages"]);
  });
});

describe("a round through the editing of an issue", () => {
  it("ends at the step from which it began, whether one saves or gives up", async () => {
    const key = await issue("Plan the trip", { body: "Sail on Monday." });
    const at = `/issues/${key}`;
    const page = await open(at, mika);
    const text = page.getByRole("textbox", { name: "Description" });
    await follow(page.getByRole("banner"), "Edit");
    await text.fill("Sail on Tuesday.");
    await follow(page, "Cancel");
    await expect(text).toBeHidden();
    await expect(page).toHaveURL(at);
    await follow(page.getByRole("banner"), "Edit");
    await expect(text).toHaveValue("Sail on Monday.");
    await text.fill("Sail on Friday.");
    await text.press("ControlOrMeta+Enter");
    await expect(page.getByRole("paragraph").filter({ hasText: "Sail on Friday." })).toBeVisible();
    await expect(page).toHaveURL(at);
    expect(await wayOut(page, at)).toEqual([]);
  });

  it("ends there too for a comment of one's own", async () => {
    const key = await issue("Mend the net");
    const at = `/issues/${key}`;
    const page = await open(at, mika);
    await page.getByRole("textbox", { name: "Comment" }).fill("What about Friday?");
    await press(page, "Comment");
    const mine = page.getByRole("article").filter({ hasText: "What about Friday?" });
    const field = page.locator("textarea[data-draft^='edit:']");
    for (const end of ["Cancel", "Save"]) {
      await mine.getByLabel(/^What can be done/).click();
      await follow(mine, "Edit");
      await expect(field).toBeFocused();
      if (end === "Cancel") await follow(page.getByRole("article"), "Cancel");
      else {
        await field.fill("What about Saturday?");
        await press(page.getByRole("article"), "Save");
      }
      await expect(field).toBeHidden();
      await expect(page).toHaveURL(at);
    }
    await expect(page.getByRole("article").filter({ hasText: "What about Saturday?" })).toBeVisible();
    expect(await wayOut(page, at)).toEqual([]);
  });
});
