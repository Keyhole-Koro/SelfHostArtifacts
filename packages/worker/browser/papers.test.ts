/** Papers: a link in a page opens the other page inside it, beside what the person is reading. */
import { beforeAll, describe, it } from "@artifact/testing";
import { signedJson, uploadBlob } from "../test/support/helpers.ts";
import { expect, inside, kept, mayLog, onPaper, open, PHONE, paper, TABLET } from "./browser.ts";
import { agent, type Person, person, published } from "./seed.ts";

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

describe("papers", () => {
  it("open where a link is clicked, one inside another, and are closed", async () => {
    const page = await open(map, mika);
    const openBoth = async () => {
      await inside(page, "Map").getByRole("link", { name: "boat" }).click();
      await onPaper(page, "Boat").getByRole("link", { name: "engine" }).click();
      await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    };
    await openBoth();
    await expect(page).toHaveURL(map);
    await paper(page, "Engine").getByRole("button", { name: "Float" }).click();
    await paper(page, "Boat").getByRole("button", { name: "Close" }).click(); // which closes the one from inside, too
    await expect(page.getByRole("region")).toHaveCount(0);

    await openBoth();
    await paper(page, "Engine").getByText("Engine").click();
    await page.keyboard.press("Escape");
    await expect(paper(page, "Engine")).toHaveCount(0);
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
  });

  it("open by a finger, and only once", async () => {
    const page = await open(map, mika, TABLET);
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await onPaper(page, "Boat").getByRole("link", { name: "engine" }).tap();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await expect(page.getByRole("region")).toHaveCount(3);
  });

  it("lead to the page itself, and are there again on the way back and after a reload", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect.poll(() => kept(page)).toContain(boat.slice("/a/".length));
    await page.reload();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();

    await paper(page, "Boat").getByRole("link", { name: "Go to page" }).click();
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Boat").getByText("Red")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(map);
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(boat);
  });

  it("cover the screen of a phone", async () => {
    const page = await open(map, mika, PHONE);
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    expect((await paper(page, "Boat").boundingBox())!.width).toBeGreaterThan(380);
    await paper(page, "Boat").getByRole("button", { name: "Close" }).tap();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
  });

  it("open for the links between the files of a folder that was published together", async () => {
    const files = { "map.html": `<a href="sea/tides.html">Tides</a>`, "sea/tides.html": "High at noon." };
    const sent: Record<string, string> = {};
    for (const [path, words] of Object.entries(files)) sent[path] = `sha256:${await uploadBlob(await agent(), words)}`;
    const pages = [
      { key: "map", title: "Sea map", entry: "map.html" },
      { key: "tides", title: "Tides", entry: "sea/tides.html" },
    ];
    const made = await signedJson(await agent(), "POST", "/api/v1/sets", { key: "sea", files: sent, pages });
    const [seaMap] = ((await made.json()) as { pages: { id: string }[] }).pages;
    const page = await open(`/a/${seaMap!.id}`, mika);
    await inside(page, "Sea map").getByRole("link", { name: "Tides" }).click();
    await expect(onPaper(page, "Tides").getByText("High at noon.")).toBeVisible();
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
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await expect(tip).toBeHidden();
  });

  it("go on after an hour in which nobody looked at them", async () => {
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto(map);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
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
});
