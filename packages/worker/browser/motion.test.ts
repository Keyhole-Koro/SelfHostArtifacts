/**
 * What moves. Every other test asks that nothing does, as some readers do, and sees each thing at once where it goes.
 * Here the reader has not asked for that: a thing begins where it comes from, takes its time, and ends where it is for
 * everybody else.
 */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { browserPost, signedJson } from "../test/support/helpers.ts";
import { DESK, expect, inside, MOVING, type Move, moves, onPaper, open, PHONE, paper } from "./browser.ts";
import { beside } from "./page.ts";
import { agent, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const boxOf = async (one: Locator) => (await one.boundingBox())!;
/** The beginning and the end of one thing that moves, once both are noted. */
async function moved(noted: () => Promise<Move[]>, is: (move: Move) => boolean): Promise<[Move, Move]> {
  const ends = async () => (await noted()).filter(is);
  await expect.poll(async () => (await ends()).map(({ at }) => at)).toEqual(["start", "end"]);
  return (await ends()) as [Move, Move];
}
/** The same but for less than a pixel, which a browser may round: a number, or the four of a box. */
function near(one: number | Move["box"], other: number | Move["box"]): void {
  const [these, those] = [one, other].map((given) => (typeof given === "number" ? [given] : Object.values(given)));
  const apart = these!.map((n, i) => Math.floor(Math.abs(n - those![i]!)));
  expect(apart, `${JSON.stringify(one)} and ${JSON.stringify(other)}`).toEqual(these!.map(() => 0));
}

describe("for a reader who has not asked that nothing moves", () => {
  it("a sheet comes up from the lower edge of a phone, to where it stands for everybody, and takes a press", async () => {
    const garden = await published("Garden", "Beans.", { labels: ["summer"] });
    const sheetOf = async (page: Page) => {
      await page.getByRole("link", { name: "This page" }).filter({ visible: true }).tap();
      await expect(beside(page)).toContainText("summer");
      return beside(page);
    };
    const page = await open(garden, mika, { ...PHONE, ...MOVING });
    const noted = await moves(page);
    const sheet = await sheetOf(page);
    const [from, to] = await moved(noted, ({ what }) => what === "from-below");
    expect(to.after).toBeCloseTo(0.28, 2);
    // It begins below the edge, all of it, and ends on the edge.
    near(from.box.y, PHONE.viewport.height);
    near(to.box.y + to.box.height, PHONE.viewport.height);
    // What lies behind it dims in that time.
    const [, dimmed] = await moved(noted, ({ what }) => what === "dim");
    expect(dimmed.after).toBeCloseTo(0.2, 2);
    // It stands where it does for whoever sees nothing move.
    const calm = await sheetOf(await open(garden, mika, PHONE));
    near(await boxOf(sheet), await boxOf(calm));
    near(to.box, await boxOf(sheet));
    // And it is put away by a press, as soon as it is there.
    await page.locator(".shade").tap({ position: { x: 100, y: 40 } });
    await expect(sheet).toBeHidden();
    await expect(inside(page, "Garden").getByText("Beans.")).toBeInViewport();
  });

  it("the page glides aside for a paper that a link opens, and both end where they are for everybody", async () => {
    const boat = await published("Boat", "The boat is red.");
    const map = await published("Map", `A map with the [boat](${boat}) on it.`);
    const opened = async (page: Page) => {
      await inside(page, "Map").getByRole("link", { name: "boat" }).click();
      await expect(onPaper(page, "Boat").getByText("The boat is red.")).toBeVisible();
      return [page.locator('iframe[title="Map"]'), paper(page, "Boat")] as const;
    };
    const page = await open(map, mika, { ...DESK, ...MOVING });
    const wide = await boxOf(page.locator('iframe[title="Map"]'));
    const noted = await moves(page);
    const [text, beside] = await opened(page);
    const [from, to] = await moved(noted, ({ what, on }) => what === "width" && on.startsWith("iframe"));
    expect(to.after).toBeCloseTo(0.18, 2);
    // It begins as wide as it was, and ends narrower by the paper.
    near(from.box.width, wide.width);
    expect(to.box.width).toBeLessThan(wide.width - 200);
    near(to.box.width, (await boxOf(text)).width);
    const [left, right] = [await boxOf(text), await boxOf(beside)];
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    // The paper itself does not glide in: it is there, and its text takes a press at once.
    expect((await noted()).filter(({ on, what }) => on.startsWith("section.pp") && /left|width/.test(what))).toEqual(
      [],
    );
    const [calmText, calmBeside] = await opened(await open(map, mika, DESK));
    near(left, await boxOf(calmText));
    near(right, await boxOf(calmBeside));
    await onPaper(page, "Boat").getByText("The boat is red.").click();
    await page.keyboard.press("Escape");
    await expect(beside).toHaveCount(0);
    // It glides back to its width as the paper goes.
    await expect.poll(async () => (await boxOf(text)).width).toBe(wide.width);
  });

  it("the answer that a notification leads to is marked, and the mark fades in its time", async () => {
    const boat = await published("Boat", "The boat is red.");
    const api = `/api/v1/artifacts/${boat.slice("/a/".length)}/comments`;
    await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: boat.slice("/a/".length) });
    const asked = await signedJson(await agent(), "POST", api, { body: "Which red?", quote: "red" });
    const { id } = (await asked.json()) as { id: string };
    await signedJson(await agent(), "POST", api, { body: "The red of the buoy.", reply_to: id });
    const page = await open("/notifications", mika, { ...DESK, ...MOVING });
    const noted = await moves(page);
    await page.locator("main .row", { hasText: "The red of the buoy." }).click();
    const card = page.getByRole("dialog", { name: "Comments on these words" });
    const answer = card.getByRole("article").filter({ hasText: "The red of the buoy." }).last();
    await expect(answer).toHaveClass(/\bmeant\b/);
    const [from, to] = await moved(noted, ({ what }) => what === "meant");
    // It is marked when it comes, stays so for most of the time, and is as the others at the end.
    expect(from.ground).not.toBe("rgba(0, 0, 0, 0)");
    expect(to.after).toBeCloseTo(2.6, 1);
    expect(to.ground).toBe("rgba(0, 0, 0, 0)");
    await expect(answer).toHaveCSS("animation-timing-function", "ease-out");
    // Nothing of it has moved: the answer is where it was.
    near(to.box, from.box);
  });
});
