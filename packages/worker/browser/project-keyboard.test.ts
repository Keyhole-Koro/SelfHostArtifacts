/** The screen of a project with nothing but a keyboard. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { DESK, expect, hold, inside, open, PHONE } from "./browser.ts";
import {
  askAtTheRight,
  asked,
  bar,
  beside,
  centre,
  change,
  follow,
  left,
  panel,
  place,
  places,
  project,
  rail,
  right,
  said,
  search,
  send,
  titles,
  UPRIGHT,
  withLateStyle,
} from "./project.ts";
import { issue, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const button = (where: Page | Locator, name: string) => where.getByRole("button", { name, exact: true });
const link = (where: Page | Locator, name: string) => where.getByRole("link", { name, exact: true });

/** Goes on with the Tab key until it is there, and presses it. */
async function press(what: Locator, key = "Enter"): Promise<void> {
  const page = what.page();
  for (let i = 0; i < 40; i++) {
    if (await what.evaluate((one) => one === document.activeElement)) return page.keyboard.press(key);
    await page.keyboard.press("Tab");
  }
  throw new Error(`The Tab key does not lead to ${what}`);
}

describe("the focus", () => {
  it("is in the centre at first, so that the keys scroll it", async () => {
    await project("Harbor", "HAR");
    for (let i = 1; i < 30; i++) await issue(`Repair crane ${i}`, { project: "Harbor", key: "HAR", state: "todo" });
    const page = await open("/p/Harbor/issues", mika);
    await expect(centre(page)).toBeFocused();
    await page.keyboard.press("End");
    await expect.poll(() => centre(page).evaluate((main) => main.scrollTop)).toBeGreaterThan(100);
  });

  it("goes back to what has opened an issue", async () => {
    await project("Dock", "DOC");
    const page = await open("/p/Dock", mika);
    const row = centre(page).getByRole("link", { name: "Paint the pier" });
    await press(row);
    await expect(beside(page, "DOC-2")).toBeVisible();
    await expect(row).toBeFocused();
    await press(link(beside(page, "DOC-2"), "Close"));
    await expect(beside(page, "DOC-2")).toHaveCount(0);
    await expect(row).toBeFocused();
  });

  it("goes from the row of an issue into what it has opened beside the list with the next Tab, and back", async () => {
    await project("Wharf", "WHA");
    for (let i = 1; i < 30; i++) await issue(`Stack crate ${i}`, { project: "Wharf", key: "WHA", state: "todo" });
    for (const [path, next] of [
      ["/p/Wharf/issues?as=board", "Stack crate 14"],
      ["/p/Wharf/issues", "Stack crate 14"],
    ] as const) {
      const page = await open(path, mika);
      const row = centre(page).getByRole("link", { name: "Stack crate 15" });
      const pane = beside(page, "WHA-19");
      const isIn = () =>
        pane.evaluate((pane) => pane.contains(document.activeElement) && pane !== document.activeElement);
      await row.focus();
      await page.keyboard.press("Enter");
      await expect(pane).toBeVisible();
      await expect(row, "whoever looks through the list goes on in it").toBeFocused();
      await page.keyboard.press("Tab");
      expect(await isIn(), path).toBe(true);
      await expect(pane.locator(":focus"), "its first one").toHaveAccessibleName(/^State: /);
      await page.keyboard.press("Shift+Tab");
      await expect(row).toBeFocused();

      // Through all of it, and on in the list after the row.
      await page.keyboard.press("Tab");
      let tabs = 0;
      while ((await isIn()) && tabs++ < 40) await page.keyboard.press("Tab");
      await expect(centre(page).getByRole("link", { name: next }), path).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      expect(await isIn(), "and back into it at its end").toBe(true);
      await page.keyboard.press("Escape");
      await expect(pane).toHaveCount(0);
      await expect(row).toBeFocused();
      await page.close();
    }
  });

  it("goes into the panel that opens beside the centre, and back to its button when that closes", async () => {
    await project("Jetty", "JET");
    const page = await open("/p/Jetty", mika);
    const opener = link(page, "Change this screen");
    await press(opener);
    await expect(panel(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  it("is on the next question after an answer, and in the centre after the last one", async () => {
    await project("Pier", "PIE");
    await issue("Which day?", { project: "Pier", key: "PIE", decision: "When do we light it?", choices: ["Friday"] });
    const page = await open("/p/Pier", mika);
    await press(centre(page).getByRole("button", { name: /Steel/ }));
    await expect(centre(page).locator("summary", { hasText: "Which day?" })).toBeFocused();
    await press(centre(page).getByRole("button", { name: /Friday/ }));
    await expect(centre(page).getByRole("button", { name: /Friday/ })).toHaveCount(0);
    await expect(centre(page)).toBeFocused();
  });

  it("is on no answer to the next question of an issue", async () => {
    await project("Reef", "REE");
    await send("/issues/REE-3/comments", { body: "Which colour?", ask: true, choices: ["Red", "Blue"] });
    const page = await open("/p/Reef?open=REE-3", mika);
    const pane = beside(page, "REE-3");
    await press(pane.getByRole("button", { name: /Hemp/ }));
    await expect(pane.getByRole("button", { name: /Hemp/ })).toHaveCount(0);
    await expect(pane).toBeFocused();
  });

  it("goes on where a line unfolds: in the text, and in the field for an answer", async () => {
    const decision = "The rope of the crane is worn.\n\n".repeat(9);
    await issue("Which rope?", { project: "Cape", key: "CAP", decision, choices: ["Hemp"] });
    const page = await open("/p/Cape", mika);
    const line = (words: string) => centre(page).locator("summary", { hasText: words });
    await press(line("Read on"));
    await expect(centre(page).locator(".ask .md")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(centre(page).getByRole("button", { name: /Hemp/ })).toBeFocused();
    await press(line("Write another answer"));
    await page.keyboard.type("Steel");
    await expect(centre(page).getByRole("textbox")).toHaveValue("Steel");
  });

  it("is never under the field at the foot of an issue", async () => {
    const key = await issue("Mend the net", { project: "Shoal", key: "SHO", body: "Knot by knot.\n\n".repeat(60) });
    const page = await open(`/p/Shoal?open=${key}`, mika, PHONE);
    const whole = link(beside(page, key), "Open the issue");
    await whole.evaluate((one) => one.scrollIntoView({ block: "end" })); // It lies under the field now.
    await beside(page, key).getByRole("textbox").focus();
    await page.keyboard.press("Shift+Tab");
    await expect(whole).toBeFocused();
    const { x, y } = await place(whole);
    expect(await whole.evaluate((one, [x, y]) => one.contains(document.elementFromPoint(x!, y!)), [x, y])).toBe(true);
  });

  it("stays on the button that moves a block, and in its bar where the block is the last", async () => {
    await project("Quay", "QUA");
    const page = await open("/p/Quay?arrange=1", mika);
    const tools = bar(page, "Arrange the blocks");
    await press(link(centre(page), "Waiting for you"));
    const later = button(tools, "Down");
    await press(later);
    await expect(button(tools, "Up")).toBeEnabled();
    await expect(later).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(later).toBeDisabled();
    await expect(tools).toBeFocused();
  });
});

describe("the ring around what has the focus", () => {
  /** What stands in something that cuts off a part of it. */
  const cutOff = (page: Page) =>
    page.evaluate(async () => {
      const cut = new Set<string>();
      for (const one of document.querySelectorAll<HTMLElement>("a[href], button, summary")) {
        one.focus();
        if (one.tabIndex < 0 || document.activeElement !== one) continue;
        await new Promise(requestAnimationFrame);
        const { outlineWidth, outlineOffset } = getComputedStyle(one);
        const by = Number.parseFloat(outlineWidth) + Number.parseFloat(outlineOffset) - 1;
        const { left, right, top, bottom } = one.getBoundingClientRect();
        for (let up = one.parentElement; up; up = up.parentElement) {
          if (getComputedStyle(up).overflow === "visible") continue;
          const its = up.getBoundingClientRect();
          if (left - by < its.left || right + by > its.right || top - by < its.top || bottom + by > its.bottom)
            cut.add(`${(one.ariaLabel ?? one.textContent)?.trim()} in ${up.className}`);
        }
      }
      return [...cut];
    });

  it("is all there", async () => {
    await project("Strand", "STR");
    for (const [size, screen] of Object.entries({ desk: DESK, upright: UPRIGHT, phone: PHONE }))
      for (const path of ["/p/Strand", "/p/Strand/issues?open=STR-2", "/p/Strand?arrange=1&block=ask", "/"]) {
        const page = await open(path, mika, screen);
        await page.keyboard.press("Tab");
        expect(await cutOff(page), `${path} on ${size}`).toEqual([]);
        await page.close();
      }
  });
});

describe("a button", () => {
  it("folds a pane also with the space bar, once however long that is held, and does nothing where there is no pane", async () => {
    await project("Wharf", "WHA");
    const page = await open("/p/Wharf", mika);
    await button(page, "Left pane").focus();
    for (const _ of [1, 2]) await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    await expect(left(page)).toBeHidden();
    await press(button(page, "Right pane"));
    await change("Wharf", 0, askAtTheRight, asked);
    await page.reload();
    await expect(right(page)).toBeVisible();
    await expect(left(page)).toBeHidden();
  });

  it("does not go with its line while it has the focus", async () => {
    await project("Slip", "SLI");
    const page = await open("/p/Slip", mika);
    await page.clock.install();
    await press(centre(page).getByRole("button", { name: /Steel/ }));
    await expect(said(page)).toBeVisible();
    await button(said(page), "Undo").focus();
    await page.clock.fastForward(60_000);
    await expect(said(page)).toBeVisible();
    await centre(page).focus();
    await page.clock.fastForward(60_000);
    await expect(said(page)).toBeHidden();
  });
});

describe("Escape", () => {
  it("does one thing at a time: a search, a menu, then what stands beside the centre", async () => {
    await project("Mole", "MOL");
    const page = await open("/p/Mole/issues", mika);
    await search(page).fill("pier");
    await expect.poll(() => titles(page)).toEqual(["Paint the pier"]);
    await follow(centre(page), "Paint the pier");
    await expect(beside(page, "MOL-2")).toBeVisible();
    await search(page).press("Escape");
    await expect(search(page)).toHaveValue("");
    await expect.poll(() => titles(page)).toHaveLength(3);
    const states = button(beside(page, "MOL-2"), "In review");
    await beside(page, "MOL-2").locator("summary", { hasText: "Not begun" }).click();
    await expect(states).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(states).toBeHidden();
    await expect(beside(page, "MOL-2")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(beside(page, "MOL-2")).toHaveCount(0);
  });

  it("closes nothing while it belongs to a word that is being composed", async () => {
    await project("Creek", "CRE");
    const page = await open("/p/Creek?panel=ask", mika);
    const closed: string[] = [];
    page.on("request", (request) => request.url().endsWith("/p/Creek") && closed.push(request.url()));
    const goOn = await hold(page, /\/p\/Creek$/);
    // In Safari the word is over before the key comes, which has only this number then.
    for (const word of [{ isComposing: true }, { keyCode: 229 }])
      await panel(page)
        .getByRole("textbox")
        .dispatchEvent("keydown", { key: "Escape", ...word });
    await page.keyboard.press("Escape");
    goOn();
    await expect(panel(page)).toBeHidden();
    expect(closed).toHaveLength(1);
  });
});

describe("a single key", () => {
  it("leads to what finds something and begins what is new, but belongs to the text while one writes", async () => {
    await project("Jetty", "JET");
    const page = await open("/p/Jetty/issues", mika);
    await page.keyboard.press("/");
    await expect(search(page)).toBeFocused();
    await page.keyboard.type("c/c");
    await expect(search(page)).toHaveValue("c/c");
    await centre(page).focus();
    await page.keyboard.press("c");
    await expect(page).toHaveURL(/\/issues\/new\?project=Jetty$/);

    await page.goto("/p/Jetty/pages");
    await page.keyboard.press("c");
    await expect(page).toHaveURL(/\/new\?project=Jetty$/);
    await page.goto("/activity");
    await page.keyboard.press("/");
    await expect(page).toHaveURL(/\/search$/);
    await expect(page.getByRole("searchbox")).toBeFocused();
  });
});

describe("the arrow keys", () => {
  /** The words of the row that has the focus. */
  const at = (page: Page) => page.evaluate(() => document.activeElement?.querySelector(".w")?.textContent ?? "");

  it("go from row to row in a list of issues, and Enter opens one beside it while the keys stay in the list", async () => {
    await project("Shoal", "SHO");
    for (let i = 1; i <= 30; i++) await issue(`Mend net ${i + 10}`, { project: "Shoal", key: "SHO", state: "todo" });
    const page = await open("/p/Shoal/issues", mika);
    const rows = centre(page).locator("a.row");
    const all = await rows.locator(".w").allTextContents();
    await rows.first().focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    expect(await at(page)).toBe(all[2]);
    // The list has not gone by under the row: only so far as that is in sight.
    expect(await centre(page).evaluate((main) => main.scrollTop)).toBe(0);
    await page.keyboard.press("ArrowUp");
    expect(await at(page)).toBe(all[1]);

    await page.keyboard.press("Enter");
    await expect(page.locator(".chosen")).toContainText(all[1]!);
    expect(await at(page)).toBe(all[1]);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.locator(".chosen")).toContainText(all[2]!);
    expect(await at(page)).toBe(all[2]);

    // To the last and to the first, each in sight, and no further.
    await page.keyboard.press("End");
    expect(await at(page)).toBe(all.at(-1));
    await expect(rows.last()).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("ArrowDown");
    expect(await at(page)).toBe(all.at(-1));
    await page.keyboard.press("Home");
    expect(await at(page)).toBe(all[0]);
    await expect(rows.first()).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("ArrowUp");
    expect(await at(page)).toBe(all[0]);
  });

  it("go through the pages in the left pane, from the places down, and whoever opens one so goes on in the list", async () => {
    await project("Breakwater", "BRE");
    const pages: string[] = [];
    for (const name of ["Anchors", "Berths", "Cables"])
      pages.push(
        await published(name, `# ${name}\n\n${"The tide comes in.\n\n".repeat(80)}`, { project: "Breakwater" }),
      );
    const page = await open(pages[0]!, mika);
    const tree = await left(page).getByRole("navigation", { name: "Pages" }).locator("a.row .w").allTextContents();
    const text = (title: string) => inside(page, title).getByText("The tide comes in.").first();
    const shown = left(page).locator("[aria-current=true]");
    await left(page)
      .getByRole("link", { name: /^Pages/ })
      .focus();
    await page.keyboard.press("ArrowDown");
    expect(await at(page)).toBe(tree[0]);
    // Home and End lead to the ends of the list that one is in, and the arrows on from there.
    await page.keyboard.press("ArrowUp");
    await expect(places(page).getByRole("link", { name: /^Pages/ })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    expect(await at(page)).toBe(tree.at(-1));
    await page.keyboard.press("Home");
    expect(await at(page)).toBe(tree[0]);
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(text(tree.at(-2)!)).toBeVisible();
    await expect(shown).toBeFocused();
    expect(await at(page)).toBe(tree.at(-2));
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(text(tree.at(-1)!)).toBeVisible();
    await expect(shown).toBeFocused();
    expect(await at(page)).toBe(tree.at(-1));

    // Whoever comes to a row another way and opens it reads the page, as before.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(text(tree.at(-2)!)).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.nodeName)).toBe("IFRAME");
  });

  it("belong to what they are in elsewhere: a pane that has the focus as a whole, and a field", async () => {
    await project("Lagoon", "LAG");
    for (let i = 1; i <= 30; i++) await issue(`Tar hull ${i + 10}`, { project: "Lagoon", key: "LAG", state: "todo" });
    const page = await open("/p/Lagoon/issues", mika);
    await expect(centre(page)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => centre(page).evaluate((main) => main.scrollTop)).toBeGreaterThan(0);
    await expect(centre(page)).toBeFocused();
    await search(page).fill("Tar hull");
    await page.keyboard.press("Home");
    await page.keyboard.type("x");
    await expect(search(page)).toHaveValue("xTar hull");
  });
});

describe("a sheet on a phone", () => {
  it("has the focus also when it was there from the beginning, and nothing behind it can be reached", async () => {
    await project("Jetty", "JET");
    const page = await open("/", mika, PHONE);
    await withLateStyle(page, () => page.goto("/p/Jetty#left"));
    await expect(left(page)).toBeFocused();
    await expect(page.locator("main")).toHaveJSProperty("inert", true);
    await page.keyboard.press("Escape");
    await expect(centre(page)).toBeFocused();
  });

  it("has no ring around it, not even when the browser gave it the focus, as it does with one that scrolls", async () => {
    await project("Canal", "CAN");
    const page = await open("/p/Canal#projects", mika, { ...PHONE, viewport: { width: 390, height: 300 } });
    await expect(rail(page)).toBeFocused();
    await expect(rail(page)).toHaveCSS("outline-style", "none");
  });
});
