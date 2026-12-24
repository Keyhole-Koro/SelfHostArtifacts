/** Papers: a link in a page opens the other page inside it, beside what the person is reading. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { expect, inside, mayLog, open, PHONE, TABLET } from "./browser.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
let map: string;
let boat: string;
beforeAll(async () => {
  mika = await person("Mika", "root");
  const more = { project: "Harbor" };
  const engine = await published("Engine", "It needs oil.", more);
  boat = await published("Boat", `Red, with an [engine](${engine}).`, more);
  const garden = await published("Garden", "Beans and tomatoes.", more);
  const links = `The [boat](${boat}), the [garden](${garden}) and [nothing](/a/0000000000000000).`;
  map = await published("Map", links, more);
});

/** The paper with this title, and what is written on it. */
const paper = (page: Page, title: string) => page.getByRole("region", { name: title });
const text = (page: Page, title: string) => paper(page, title).frameLocator("iframe");

const place = async (page: Page, title: string) => (await paper(page, title).boundingBox())!;

/** Until the browser has kept what it needs to open the papers again, which it does a moment after each change. */
const remembered = (page: Page, what: string) =>
  expect.poll(() => page.evaluate(() => Object.values(localStorage).join())).toContain(what);

/** Presses the mouse at one point of the window, and lets go at another. */
async function drag(page: Page, from: [x: number, y: number], to: [x: number, y: number]): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
}

/** A PDF with these words on a page each. */
function pdf(...pages: string[]): string {
  const kids = pages.map((_, i) => `${3 + 2 * i} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} /MediaBox [0 0 600 800] >>`,
    ...pages.flatMap((words, i) => {
      const drawn = `BT /F 40 Tf 60 700 Td (${words}) Tj ET`;
      const font = "/Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>";
      return [
        `<< /Type /Page /Parent 2 0 R /Contents ${4 + 2 * i} 0 R /Resources << ${font} >> >>`,
        `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`,
      ];
    }),
  ];
  let file = "%PDF-1.4\n";
  const places = objects.map((object, i) => {
    const place = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(place).padStart(10, "0")} 00000 n \n`;
  });
  const size = objects.length + 1;
  return `${file}xref\n0 ${size}\n0000000000 65535 f \n${places.join("")}trailer << /Size ${size} /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`;
}

describe("papers", () => {
  it("open where a link is clicked, one inside another, and are closed", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await text(page, "Boat").getByRole("link", { name: "engine" }).click();
    await expect(text(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await expect(page).toHaveURL(map);

    await paper(page, "Engine").getByText("Engine").click();
    await page.keyboard.press("Escape");
    await expect(paper(page, "Engine")).toHaveCount(0);
    await paper(page, "Boat").getByRole("button", { name: "Close" }).click();
    await expect(paper(page, "Boat")).toHaveCount(0);
    await expect(inside(page, "Map").getByText("The boat")).toBeVisible();
  });

  it("open by a finger, and only once", async () => {
    const page = await open(map, mika, TABLET);
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await expect(text(page, "Boat").getByText("Red")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    await expect(text(page, "Garden").getByText("Beans")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await expect(paper(page, "Boat")).toBeVisible();
    await expect(page.getByRole("region")).toHaveCount(2);
  });

  it("lead to the page itself, and are there again on the way back and after a reload", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await remembered(page, boat.slice("/a/".length));
    await page.reload();
    await expect(text(page, "Boat").getByText("Red")).toBeVisible();

    await paper(page, "Boat").getByRole("link", { name: "Go to page" }).click();
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Boat").getByText("Red")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(map);
    await expect(text(page, "Boat").getByText("Red")).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(boat);
  });

  it("cover the screen of a phone", async () => {
    const page = await open(map, mika, PHONE);
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await expect(text(page, "Boat").getByText("Red")).toBeVisible();
    expect((await place(page, "Boat")).width).toBeGreaterThan(380);
    await paper(page, "Boat").getByRole("button", { name: "Close" }).tap();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    await expect(text(page, "Garden").getByText("Beans")).toBeVisible();
  });

  it("are moved by their bar, and share the room as the line between them is dragged", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    await expect(text(page, "Garden").getByText("Beans")).toBeVisible();
    const [boatAt, gardenAt] = [await place(page, "Boat"), await place(page, "Garden")];
    expect(gardenAt.x).toBeGreaterThan(boatAt.x);
    await drag(page, [gardenAt.x - 3, 500], [gardenAt.x - 63, 500]);
    await expect.poll(async () => (await place(page, "Garden")).width).toBeGreaterThan(gardenAt.width + 40);

    await paper(page, "Garden").getByText("Garden").hover();
    await page.mouse.down();
    await page.mouse.move(320, 500, { steps: 8 });
    await expect(page.getByText("Moves here")).toBeVisible();
    await page.mouse.up();
    await expect.poll(async () => (await place(page, "Garden")).x).toBeLessThan(boatAt.x);
    await expect(text(page, "Garden").getByText("Beans")).toBeVisible();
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
    await remembered(page, `"w":${sized.width},"h":${sized.height}`);
    await page.reload();
    await expect(text(page, "Boat").getByText("Red")).toBeVisible();
    await expect.poll(() => place(page, "Boat")).toEqual(sized);
    await paper(page, "Boat").getByRole("button", { name: "Put back" }).click();
    await expect(paper(page, "Boat").getByRole("button", { name: "Float" })).toBeVisible();
  });

  it("open where a link is dropped, be it from the page or from the list beside it", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "garden" }).hover();
    await page.mouse.down();
    await page.mouse.move(900, 500, { steps: 5 });
    await page.mouse.move(1300, 500, { steps: 5 });
    await expect(page.getByText("Opens here")).toBeVisible();
    await page.mouse.up();
    await expect(text(page, "Garden").getByText("Beans")).toBeVisible();

    await page.getByRole("navigation", { name: "Pages in this project" }).getByRole("link", { name: "Boat" }).hover();
    await page.mouse.down();
    await page.mouse.move(1300, 500, { steps: 20 });
    await page.mouse.up();
    await expect(text(page, "Boat").getByText("Red")).toBeVisible();
    await expect(page).toHaveURL(map);
  });

  it("explain themselves until the person has understood", async () => {
    const page = await open(map, mika);
    const tip = page.getByText(/^Links open here, inside the page\./);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(tip).toBeVisible();
    await page.getByRole("button", { name: "Got it" }).click();
    await expect(tip).toBeHidden();
    await page.reload();
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    await expect(text(page, "Garden").getByText("Beans")).toBeVisible();
    await expect(tip).toBeHidden();
  });

  it("go on after an hour in which nobody looked at them", async () => {
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto(map);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(text(page, "Boat").getByText("Red")).toBeVisible();
    const renewed = page.waitForResponse((response) => response.url().endsWith(`${boat}/lease`));
    await page.clock.fastForward("01:00:00");
    expect((await renewed).ok()).toBe(true);
  });

  it("say so when there is no such page", async () => {
    mayLog(/404/);
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "nothing" }).click();
    await expect(page.getByText("This page does not exist, or you cannot see it.")).toBeVisible();
  });

  it("show a PDF at the page that the link names, and find words in it", async () => {
    const files = { "sails.pdf": pdf("Main sail", "Engine", "Small sail") };
    const plans = await published("Plans", `<!doctype html><a href="sails.pdf#page=3">Sails</a>`, { files });
    const page = await open(plans, mika);
    await inside(page, "Plans").getByRole("link", { name: "Sails" }).click();
    const sails = text(page, "sails.pdf");
    await expect(sails.getByText("Small sail")).toBeInViewport();
    await remembered(page, "sails.pdf");
    await page.reload();
    await expect(sails.getByText("Small sail")).toBeInViewport();

    await sails.getByText("Small sail").click();
    await page.keyboard.press("ControlOrMeta+F");
    await page.keyboard.type("sail");
    await expect(sails.getByText("2 / 2")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(sails.getByText("Main sail")).toBeInViewport();
    await page.keyboard.press("Escape"); // ends the search
    await page.keyboard.press("Escape");
    await expect(paper(page, "sails.pdf")).toHaveCount(0);
  });

  it("are arranged the way the person has chosen, and become tabs when there is no room for all", async () => {
    const page = await open(map, mika, TABLET);
    const choice = page.getByRole("radio", { name: /^paper-in-paper/ });
    await page.getByLabel("More", { exact: true }).tap();
    await page.getByText("How papers are arranged").tap();
    await choice.check();
    await page.keyboard.press("Escape");
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await text(page, "Boat").getByRole("link", { name: "engine" }).tap();
    await expect(text(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    const tab = page.getByRole("button", { name: "Boat", exact: true });
    await tab.tap();
    await expect(text(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await expect(tab).toHaveCount(0);

    await page.reload();
    await page.getByLabel("More", { exact: true }).tap();
    await page.getByText("How papers are arranged").tap();
    await expect(choice).toBeChecked();
  });
});
