/** A project that is there to be read: from one page to the next, and back to where one goes on. */
import { beforeAll, it } from "@artifact/testing";
import { expect, open } from "./browser.ts";
import { person, published } from "./seed.ts";

beforeAll(async () => {
  const cover = await published("Almanac", "# Almanac\n\nAll about the sea.", { project: "Almanac", labels: ["home"] });
  const parent = cover.slice("/a/".length);
  for (const title of ["Tides", "Winds"]) await published(title, `# ${title}`, { project: "Almanac", parent });
});

it("offers the next page to somebody who comes back from reading, by the way back as well as anew", async () => {
  const mika = await person("Mika", "root");
  const page = await open("/p/Almanac", mika);
  const centre = page.getByRole("main");
  const offered = centre.getByRole("heading", { level: 2 });
  await expect(offered).toHaveText("Almanac");
  await centre.getByRole("link", { name: "Read" }).click();
  await page.waitForURL(/\/a\//);
  await expect(page).toHaveTitle(/Almanac/);
  await page.goBack();
  await expect(offered).toHaveText("Tides");
  const words = await centre.getByText("1 of 3 pages read").boundingBox();
  const button = await centre.getByRole("link", { name: "Read on" }).boundingBox();
  expect(button!.y - (words!.y + words!.height), "the words do not touch the button").toBeGreaterThan(8);

  await page.getByRole("contentinfo").getByRole("link", { name: "Next: Winds" }).click();
  await page.waitForURL(/\/a\//);
  await page.goto("/p/Almanac");
  await expect(offered).toHaveText("Tides");
  await expect(centre).toContainText("2 of 3 pages read");
});

it("knows how far one is when the browser brings the screen back as it was", async () => {
  const mika = await person("Mika", "root");
  const page = await open("/p/Almanac", mika);
  const offered = page.getByRole("main").getByRole("heading", { level: 2 });
  await expect(offered).toHaveText("Almanac");
  const beside = await page.context().newPage();
  await beside.goto(await page.getByRole("link", { name: "Read" }).evaluate((link: HTMLAnchorElement) => link.href));
  // What a browser does that kept the screen in memory, which Playwright turns off. Nobody has touched it for a while.
  await page.clock.install();
  await page.clock.fastForward(3_000);
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(offered).toHaveText("Tides");
});
