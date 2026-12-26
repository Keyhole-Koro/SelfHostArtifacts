/** What somebody sees of a change to the screen of a project before they say yes to it, and while they arrange it. */
import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, it } from "@artifact/testing";
import type { Locator } from "playwright";
import { foldedCookie } from "../src/ui/cookies.ts";
import { signedJson } from "../test/support/helpers.ts";
import { DESK, expect, open, PHONE, TABLET } from "./browser.ts";
import { UPRIGHT, withLateStyle } from "./project.ts";
import { agent, issue, type Person, person, published } from "./seed.ts";

const SMALL = { ...PHONE, viewport: { width: 320, height: 568 } };
const SIZES = Object.entries({
  "a small phone": SMALL,
  "an upright tablet": UPRIGHT,
  "a tablet": TABLET,
  "a desk": DESK,
});

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** A project of this name with something to do and something to read. */
async function project(name: string, key: string): Promise<void> {
  await issue("Repair the crane", { project: name, key, state: "in_progress" });
  await published("Map of the harbour", "# Map", { project: name });
}

/** An agent changes the front of a project, or takes a change back. */
async function change(project: string, body: object): Promise<void> {
  const all = { project, base: 0, what: "Another screen", why: "It is clearer", ...body };
  const answer = await signedJson(await agent(), "POST", "/api/v1/fronts", all);
  if (!answer.ok) throw new Error(await answer.text());
}

/** Whether one can read all of it: it has room for its words, nothing cuts them off, and nothing lies above them. */
const isInSight = (what: Locator): Promise<boolean> =>
  what.evaluate((it) => {
    const words = document.createRange();
    words.selectNodeContents(it);
    const box = it.getBoundingClientRect();
    // When something is too wide, a phone makes the window wider, so that there is more of it than one sees.
    const edge = Math.min(box.right + 1, document.documentElement.clientWidth);
    return [...words.getClientRects()].every(
      ({ left, right, top, bottom }) =>
        right <= edge &&
        [left + 1, (left + right) / 2, right - 1].every((x) =>
          it.contains(document.elementFromPoint(x, (top + bottom) / 2)),
        ),
    );
  });

describe("an idea of an agent", () => {
  it("shows the whole address of a place to which it leads, on the screen and beside what is there", async () => {
    const address = `https://berths.example/today?from=the-front-of-the-project&token=${"0123456789abcdef".repeat(3)}`;
    const berths: FrontStep = {
      put: { id: "berths", show: "facts", items: [{ label: "Berths", link: address }] },
      in: "footer",
    };
    await project("Harbor", "HAR");
    await change("Harbor", { steps: [berths], asked: "A link to the berths, please" });
    for (const [size, screen] of SIZES)
      for (const path of ["/p/Harbor", "/p/Harbor?idea=1"]) {
        const page = await open(path, mika, screen);
        const shown = page.getByText(address, { exact: true });
        await shown.scrollIntoViewIfNeeded();
        expect(await isInSight(shown), `${path} on ${size}`).toBe(true);
        await page.close();
      }
  });

  it("shows what it changes in a pane that one has folded, or that has no room beside the others", async () => {
    await project("Pier", "PIE");
    const ideas: [string, FrontStep][] = [
      ["What comes next", { put: { id: "next", title: "What comes next" }, in: "right" }],
      ["New pages", { put: { id: "changed", title: "New pages" } }],
    ];
    for (const [i, [name, step]] of ideas.entries()) {
      await change("Pier", { steps: [step] });
      for (const [size, screen] of SIZES) {
        const page = await open("/p/Pier", mika, screen);
        await page.context().addCookies([{ name: foldedCookie("Pier"), value: "left:1,right:1", url: page.url() }]);
        await page.goto(`/p/Pier?idea=${i + 1}`);
        const changed = page.locator(".tape:visible").getByRole("heading", { name });
        expect(await isInSight(changed), `${name} on ${size}`).toBe(true);
        await page.close();
      }
      await change("Pier", { undo: i + 1 });
    }
  });

  it("begins where something is other, on both sides", async () => {
    await project("Weir", "WEI");
    for (const title of ["Paint the pier", "Count the boats", "Mend the nets", "Fill the tanks", "Sort the ropes"])
      for (const state of ["in_progress", "todo"]) await issue(title, { project: "Weir", key: "WEI", state });
    await change("Weir", { steps: [{ put: { id: "next", title: "What to do next" } }] });
    for (const [size, screen] of SIZES) {
      const page = await open("/p/Weir?idea=1", mika, screen);
      const heading = page.locator(".tape").getByRole("heading");
      await expect(heading).toContainText("What to do next");
      expect(await isInSight(heading), size).toBe(true);
      await page.locator(".centre").evaluate((centre) => centre.scrollTo(0, 0));
      await page.getByRole("link", { name: "Now", exact: true }).click();
      await expect(heading).toContainText("Next up");
      expect(await isInSight(heading), size).toBe(true);
      await page.close();
    }
  });
});

describe("what an agent has added at the left by itself", () => {
  it("is said once in sight, also where that pane is folded or has no room beside the others", async () => {
    await project("Mole", "MOL");
    const guides = { put: { id: "guides", show: "list", of: "pages", title: "Guides" }, in: "left" };
    await change("Mole", { steps: [guides] });
    for (const [size, screen] of SIZES)
      for (const folded of ["left:0", "left:1"]) {
        const page = await open("/p/Mole", mika, screen);
        await page.context().addCookies([{ name: foldedCookie("Mole"), value: folded, url: page.url() }]);
        await page.goto("/p/Mole");
        const said = page.getByText("Added by an agent").filter({ visible: true });
        await expect(said, `${folded} on ${size}`).toHaveCount(1);
        expect(await isInSight(said), `${folded} on ${size}`).toBe(true);
        await page.close();
      }
  });
});

describe("the bar at the lower edge", () => {
  it("has room for all that one can do there on a small phone, in both languages", async () => {
    await project("Quay", "QUA");
    for (const [base, title] of ["At work", "In hand"].entries())
      await change("Quay", { base, steps: [{ put: { id: "work", title } }], asked: `Call it "${title}"` });
    await change("Quay", { base: 2, steps: [{ take_out: "next" }] });
    for (const locale of ["en-US", "ja-JP"])
      for (const [path, count] of [
        ["/p/Quay?look=1", 3],
        ["/p/Quay?idea=3", 5],
        ["/p/Quay?arrange=2&block=work", 10],
      ] as const) {
        const page = await open(path, mika, { ...SMALL, locale });
        const all = await page.locator(".mode :is(a, summary, button):visible").all();
        expect(all).toHaveLength(count);
        for (const one of all)
          expect(await isInSight(one), `${path} in ${locale}: ${await one.innerText()}`).toBe(true);
        await page.close();
      }
  });

  it("has a line above it on a phone that is no higher than its buttons, when one turns an idea down", async () => {
    await project("Skerry", "SKE");
    await change("Skerry", { steps: [{ take_out: "next" }] });
    for (const locale of ["en-US", "ja-JP"])
      for (const did of ["refused", "explained"]) {
        const page = await open(`/p/Skerry?did=${mika.tag}.${did}.1`, mika, { ...PHONE, locale });
        const { height } = (await page.getByRole("status").boundingBox())!;
        expect(height, `${did} in ${locale}`).toBeLessThan(50);
        await page.close();
      }
  });

  it("has the line that says what was done right above it, also when the style comes after the scripts", async () => {
    await project("Dock", "DOC");
    for (const title of ["Paint the pier", "Count the boats", "Mend the nets", "Fill the tanks"])
      await issue(title, { project: "Dock", key: "DOC", state: "in_progress" });
    await change("Dock", { steps: [{ take_out: "next" }], asked: "Only what is in hand" });
    const page = await open("/p/Dock", mika, SMALL);
    await withLateStyle(page, () => page.goto(`/p/Dock?did=${mika.tag}.changed.1`));
    const between = () =>
      page.evaluate(() => {
        const [line, bar] = [".toast", ".dock"].map((one) => document.querySelector(one)!.getBoundingClientRect());
        return Math.round(bar!.top - line!.bottom);
      });
    await expect.poll(between, { timeout: 5000 }).toBe(12); // The line goes by itself soon after.
  });
});

describe("the bar for arranging the blocks", () => {
  it("and its buttons stay where they are, whatever is chosen and moved", async () => {
    await project("Cove", "COV");
    const boxes = (all: Locator) =>
      all.evaluateAll((those) => those.map((one) => JSON.stringify(one.getBoundingClientRect())));
    for (const [size, screen] of SIZES)
      for (const locale of ["en-US", "ja-JP"]) {
        const page = await open("/p/Cove?arrange=0", mika, { ...screen, locale });
        const bar = page.locator(".mode");
        const buttons = bar.locator("button:visible, a");
        const before = await boxes(buttons);
        expect(before).toHaveLength(10);
        const itself = await boxes(bar);
        const pick = async (id: string) => {
          await page.locator(`[data-block=${id}] > a`).click();
          await expect(page.locator(`[data-block=${id}]`)).toHaveClass(/chosen/);
          expect(await boxes(bar), `${id} on ${size} in ${locale}`).toEqual(itself);
        };
        await pick("now"); // It stands in a line, for which other words are on two of the buttons.
        await pick("work");
        expect(await boxes(buttons), size).toEqual(before);
        await bar.locator("[value=up]").click();
        await expect(bar.locator("[value=up]")).toBeDisabled();
        expect([await boxes(bar), await boxes(buttons)], size).toEqual([itself, before]);
        await bar.locator(".flat").click();
        await expect(page.getByRole("status")).toHaveText(/Undone|元に戻しました/);
        await page.close();
      }
  });
});
