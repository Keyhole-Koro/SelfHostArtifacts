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
  const engine = await published("Engine", "It needs oil.");
  boat = await published("Boat", `Red, with an [engine](${engine}).`);
  const garden = await published("Garden", "Beans and tomatoes.");
  map = await published("Map", `The [boat](${boat}), the [garden](${garden}) and [nothing](/a/0000000000000000).`);
});

/** The paper with this title, and what is written on it. */
const paper = (page: Page, title: string) => page.getByRole("region", { name: title });
const text = (page: Page, title: string) => paper(page, title).frameLocator("iframe");

/** Until the browser remembers that a paper with the page at this address is open, a moment after it opened. */
const remembered = (page: Page, address: string) =>
  expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).toContain(address.slice("/a/".length));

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
    await remembered(page, boat);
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
    expect((await paper(page, "Boat").boundingBox())!.width).toBeGreaterThan(380);
    await paper(page, "Boat").getByRole("button", { name: "Close" }).tap();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    await expect(text(page, "Garden").getByText("Beans")).toBeVisible();
  });

  it("float above the page, and are put back", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await paper(page, "Boat").getByRole("button", { name: "Float" }).click();
    await paper(page, "Boat").getByRole("button", { name: "Put back" }).click();
    await expect(paper(page, "Boat").getByRole("button", { name: "Float" })).toBeVisible();
  });

  it("open where a link is dropped", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "garden" }).hover();
    await page.mouse.down();
    await page.mouse.move(900, 500, { steps: 5 });
    await page.mouse.move(1300, 500, { steps: 5 });
    await expect(page.getByText("Opens here")).toBeVisible();
    await page.mouse.up();
    await expect(text(page, "Garden").getByText("Beans")).toBeVisible();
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

  it("are arranged the way the person has chosen", async () => {
    const page = await open(map, mika);
    await page.getByLabel("More", { exact: true }).click();
    await page.getByText("How papers are arranged").click();
    await page.getByRole("radio", { name: /^paper-in-paper/ }).check();
    await page.keyboard.press("Escape");
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await remembered(page, boat);
    await page.reload();
    await expect(text(page, "Boat").getByText("Red")).toBeVisible();
    await page.getByLabel("More", { exact: true }).click();
    await page.getByText("How papers are arranged").click();
    await expect(page.getByRole("radio", { name: /^paper-in-paper/ })).toBeChecked();
  });
});
