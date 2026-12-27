/** A project that is there to be read: from one page to the next, and back to where one goes on. */
import { beforeAll, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { env } from "../test/support/runtime.ts";
import { expect, open, PHONE } from "./browser.ts";
import { centre, dock, follow, left, press, rail, UPRIGHT } from "./project.ts";
import { person, published } from "./seed.ts";

beforeAll(async () => {
  const cover = await published("Almanac", "# Almanac\n\nAll about the sea.", { project: "Almanac", labels: ["home"] });
  const parent = cover.slice("/a/".length);
  for (const title of ["Tides", "Winds"]) await published(title, `# ${title}`, { project: "Almanac", parent });
});

it("offers the next page to somebody who comes back from reading, by the way back as well as anew", async () => {
  const mika = await person("Mika", "root");
  const page = await open("/p/Almanac", mika);
  const offered = centre(page).getByRole("heading", { level: 2 });
  const pages = left(page).getByRole("heading", { level: 2 });
  await expect(offered).toHaveText("Almanac");
  await expect(pages).toHaveText("Pages3");
  await follow(centre(page), "Read");
  await page.waitForURL(/\/a\//);
  await expect(page).toHaveTitle(/Almanac/);
  await page.goBack();
  await expect(offered).toHaveText("Tides");
  await expect(pages).toHaveText("Pages1 of 3");

  // The footer leads to those around it, not once more to the same.
  await expect(page.getByRole("contentinfo").getByRole("link")).toHaveText(["Almanac", "Winds"]);
  await follow(centre(page), "Read on");
  await page.waitForURL(/\/a\//);
  await page.goto("/p/Almanac");
  await expect(offered).toHaveText("Winds");
  await expect(pages).toHaveText("Pages2 of 3");
});

it("has the pages before and after in sight on a phone, however long their names are", async () => {
  const mika = await person("Mika", "root");
  const day = (n: number) => `Day ${n}, on which nobody saw the land from anywhere on the ship`;
  for (const n of [1, 2, 3]) await published(day(n), "# Sea", { project: "Crossing" });
  const page = await open("/p/Crossing", mika, PHONE);
  await follow(centre(page), "Read");
  await page.waitForURL(/\/a\//);
  await page.goto("/p/Crossing");
  for (const name of [`Previous: ${day(1)}`, `Next: ${day(3)}`]) {
    const { x, width } = (await page.getByRole("link", { name }).boundingBox())!;
    expect(x, name).toBeGreaterThanOrEqual(0);
    expect(x + width, name).toBeLessThanOrEqual(PHONE.viewport.width);
  }
});

/** A book of forty pages among many other projects. `userId` has read thirty of them. */
async function voyage(userId: string): Promise<void> {
  const rows = (n: number, into: string, values: string) =>
    env.DB.prepare(`with recursive n(k) as (select 1 union all select k + 1 from n where k < ${n})
      insert or ignore into ${into} select ${values} from n`);
  const pages = "artifacts (id, title, project, position, current_version, created_at, updated_at)";
  const at = "'2026-05-01T09:00:00.000Z'";
  await env.DB.batch([
    rows(1, "spaces (name, created_at)", `'Voyage', ${at}`),
    rows(20, "spaces (name, created_at)", `'Berth ' || k, ${at}`),
    rows(40, pages, `'voyage' || k, 'Day ' || k, 'Voyage', k, 1, ${at}, ${at}`),
    rows(20, pages, `'berth' || k, 'Map', 'Berth ' || k, 1, 1, ${at}, ${at}`),
    rows(
      30,
      "visits (user_id, artifact_id, at)",
      `'${userId}', 'voyage' || k, '2026-05-02T09:' || (k + 10) || ':00.000Z'`,
    ),
  ]);
}

it("has what is marked in sight as soon as the pane with it comes up", async () => {
  const mika = await person("Mika", "root");
  await voyage(mika.userId);
  const next = (page: Page) => left(page).getByRole("link", { name: "Day 31", exact: true });
  const desk = await open("/p/Voyage", mika);
  await expect(next(desk)).toBeInViewport({ ratio: 1 });
  await expect(rail(desk).getByRole("link", { name: "Voyage" })).toBeInViewport({ ratio: 1 });

  const upright = await open("/p/Voyage", mika, UPRIGHT);
  await press(upright, "Left pane");
  await expect(next(upright)).toBeInViewport({ ratio: 1 });

  const phone = await open("/p/Voyage", mika, PHONE);
  await follow(dock(phone), "Menu");
  await expect(next(phone)).toBeInViewport({ ratio: 1 });
  await expect(left(phone).getByRole("link", { name: "Close" }), "the sheet can be pulled down").toBeInViewport();
});

it("has the pages under the one that comes next, with that in sight, but never beside the left pane", async () => {
  const mika = await person("Mika", "root");
  await voyage(mika.userId);
  const pages = (page: Page) => centre(page).getByRole("heading", { name: "Pages 30 of 40" });
  const phone = await open("/p/Voyage", mika, PHONE);
  await expect(pages(phone)).toBeVisible();
  await expect(centre(phone).getByRole("link", { name: "Day 31", exact: true })).toBeInViewport({ ratio: 1 });
  const upright = await open("/p/Voyage", mika, UPRIGHT);
  await expect(pages(upright)).toBeVisible();
  await press(upright, "Left pane");
  await expect(pages(upright)).toBeHidden();
  const desk = await open("/p/Voyage", mika);
  await expect(pages(desk)).toBeHidden();
  await press(desk, "Left pane");
  await expect(pages(desk)).toBeVisible();
});

it("knows how far one is when the browser brings the screen back as it was", async () => {
  const mika = await person("Mika", "root");
  const page = await open("/p/Almanac", mika);
  const offered = centre(page).getByRole("heading", { level: 2 });
  await expect(offered).toHaveText("Almanac");
  const beside = await page.context().newPage();
  await beside.goto(await page.getByRole("link", { name: "Read" }).evaluate((link: HTMLAnchorElement) => link.href));
  // What a browser does that kept the screen in memory, which Playwright turns off. Nobody has touched it for a while.
  await page.clock.install();
  await page.clock.fastForward(3_000);
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(offered).toHaveText("Tides");
});
