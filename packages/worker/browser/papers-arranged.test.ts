/** Papers have their places: a person moves them, floats them, shares the room between them, and drops links. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Locator, Page } from "playwright";
import { expect, inside, kept, onPaper, open, paper, TABLET } from "./browser.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
let map: string;
beforeAll(async () => {
  mika = await person("Mika", "root");
  const more = { project: "Harbor" };
  const engine = await published("Engine", "It needs oil.", more);
  const boat = await published("Boat", `Red, with an [engine](${engine}).`, more);
  const garden = await published("Garden", "Beans and tomatoes.", more);
  map = await published("Map", `The [boat](${boat}) and the [garden](${garden}).`, more);
});

const place = async (page: Page, title: string) => (await paper(page, title).boundingBox())!;

/** Presses the mouse at one point of the window, and lets go at another. */
async function drag(page: Page, from: [x: number, y: number], to: [x: number, y: number]): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
}

describe("papers", () => {
  it("are moved by their bar, and share the room as the line between them is dragged", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    const [boatAt, gardenAt] = [await place(page, "Boat"), await place(page, "Garden")];
    expect(gardenAt.x).toBeGreaterThan(boatAt.x);
    await drag(page, [gardenAt.x - 3, 500], [gardenAt.x - 63, 500]);
    await expect.poll(async () => (await place(page, "Garden")).width).toBeGreaterThan(gardenAt.width + 40);

    const carryToTheLeft = async () => {
      await paper(page, "Garden").getByText("Garden").hover();
      await page.mouse.down();
      await page.mouse.move(320, 500, { steps: 8 });
      await expect(page.getByText("Moves here")).toBeVisible();
    };
    await carryToTheLeft();
    await page.keyboard.press("Escape"); // it stays where it was
    await page.mouse.up();
    expect((await place(page, "Garden")).x).toBeGreaterThan(boatAt.x);
    await carryToTheLeft();
    await page.mouse.up();
    await expect.poll(async () => (await place(page, "Garden")).x).toBeLessThan(boatAt.x);
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
  });

  it("float above the page, where they are moved, sized and found again, and are put back", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await paper(page, "Boat").getByRole("button", { name: "Float" }).click();
    const first = await place(page, "Boat");
    await drag(page, [first.x + 150, first.y + 16], [first.x + 50, first.y + 46]);
    const moved = { ...first, x: first.x - 100, y: first.y + 30 };
    await expect.poll(() => place(page, "Boat")).toEqual(moved);
    const [right, bottom] = [moved.x + moved.width, moved.y + moved.height];
    await drag(page, [right - 4, bottom - 4], [right - 64, bottom - 54]);
    const sized = { ...moved, width: moved.width - 60, height: moved.height - 50 };
    await expect.poll(() => place(page, "Boat")).toEqual(sized);
    await expect.poll(() => kept(page)).toContain(`"w":${sized.width},"h":${sized.height}`);
    await page.reload();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await expect.poll(() => place(page, "Boat")).toEqual(sized);
    await paper(page, "Boat").getByRole("button", { name: "Put back" }).click();
    await expect(paper(page, "Boat").getByRole("button", { name: "Float" })).toBeVisible();
  });

  it("open where a link is dropped, be it from the page or from the list beside it", async () => {
    const page = await open(map, mika);
    const carryToTheRight = async (link: Locator) => {
      await link.hover();
      await page.mouse.down();
      await page.mouse.move(1300, 500, { steps: 20 });
      await expect(page.getByText("Opens here")).toBeVisible();
    };
    await carryToTheRight(inside(page, "Map").getByRole("link", { name: "garden" }));
    await page.keyboard.press("Escape"); // nothing opens
    await page.mouse.up();

    const list = page.getByRole("navigation", { name: "Pages in this project" });
    await carryToTheRight(list.getByRole("link", { name: "Boat" }));
    await page.mouse.up();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await expect(page).toHaveURL(map);
    await carryToTheRight(inside(page, "Map").getByRole("link", { name: "garden" }));
    await page.mouse.up();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await expect(page.getByRole("region")).toHaveCount(2);
    expect((await place(page, "Garden")).y).toBeGreaterThan((await place(page, "Boat")).y); // in it, below its bar
  });

  it("find room again when a tablet is turned", async () => {
    const page = await open(map, mika, TABLET);
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await page.setViewportSize({ width: 834, height: 1194 });
    await expect.poll(() => place(page, "Garden").then(({ x, width }) => x + width)).toBeLessThanOrEqual(834);
  });

  it("are arranged the way the person has chosen, and become tabs when there is no room for all", async () => {
    const page = await open(map, mika, TABLET);
    const choice = page.getByRole("radio", { name: /^paper-in-paper/ });
    await page.getByLabel("More", { exact: true }).tap();
    await page.getByText("How papers are arranged").tap();
    await choice.check();
    await page.keyboard.press("Escape");
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await onPaper(page, "Boat").getByRole("link", { name: "engine" }).tap();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    const tab = page.getByRole("button", { name: "Boat", exact: true });
    await tab.tap();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await expect(tab).toHaveCount(0);

    await page.reload();
    await page.getByLabel("More", { exact: true }).tap();
    await page.getByText("How papers are arranged").tap();
    await expect(choice).toBeChecked();
  });
});
