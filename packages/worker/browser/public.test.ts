/** A page by its public link, as somebody reads it who knows nothing of the site. */
import { beforeAll, describe, it, mock } from "@artifact/testing";
import type { Page } from "playwright";
import { expect, inside, open, PHONE } from "./browser.ts";
import { type Person, person, published, shared } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** What a link in the page opens in a tab of its own. */
async function inTab(page: Page, title: string, name: string): Promise<Page> {
  const link = inside(page, title).getByRole("link", { name });
  const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
  await tab.waitForLoadState();
  return tab;
}

const LINES = "A line of the plan.\n\n".repeat(60);

describe("a public page", () => {
  it("shows the page below its title, and in a tab of its own at the same place", async () => {
    const link = await shared(await published("Harbor plan", `# Plan\n\n${LINES}## Tides\n\n${LINES}`), mika);
    const page = await open(`${link}#tides`);
    await expect(page).toHaveTitle("Harbor plan");
    await expect(page.getByRole("heading", { name: "Harbor plan" })).toBeVisible();
    const tides = inside(page, "Harbor plan").getByRole("heading", { name: "Tides" });
    await expect(tides).toBeInViewport();
    const [tab] = await Promise.all([
      page.context().waitForEvent("page"),
      page.getByRole("link", { name: "Open in a new tab" }).click(),
    ]);
    await expect(tab.getByRole("heading", { name: "Tides" })).toBeInViewport();
  });

  it("has the place at which somebody reads in its address, also after a reload and on the way back", async () => {
    const words = `[Tides](#tides) [Crew](#crew)\n\n${LINES}## Tides\n\n[To the crew](#crew)\n\n${LINES}## Crew\n\n${LINES}`;
    const page = await open(await shared(await published("Harbor plan", words), mika));
    const plan = inside(page, "Harbor plan");
    const heading = (name: string) => plan.getByRole("heading", { name });
    await plan.getByRole("link", { name: "Tides" }).click();
    await expect(page).toHaveURL(/#tides$/);
    await expect(heading("Tides")).toBeInViewport();
    await plan.getByRole("link", { name: "To the crew" }).click();
    await expect(heading("Crew")).toBeInViewport();
    await page.reload();
    await expect(heading("Crew")).toBeInViewport();
    await page.goBack();
    await expect(page).toHaveURL(/#tides$/);
    await expect(heading("Tides")).toBeInViewport();
  });

  it("opens what else the site has in a tab, where it asks who somebody is", async () => {
    const other = await published("Ropes", "# Ropes");
    const markdown = await published("Harbor plan", `The [ropes](${other}).`);
    const html = await published("Harbor map", `<!doctype html><a href="${other}">ropes</a>`);
    for (const [title, address] of [
      ["Harbor plan", markdown],
      ["Harbor map", html],
    ] as const) {
      const page = await open(await shared(address, mika));
      const tab = await inTab(page, title, "ropes");
      await expect(tab).toHaveURL(`/auth/login?next=${encodeURIComponent(other)}`);
      await expect(tab.getByRole("heading", { name: "Sign in" })).toBeVisible();
      await expect(inside(page, title).getByRole("link")).toBeVisible();
    }
    // Whoever is signed in is there.
    const tab = await inTab(await open(await shared(html, mika), mika), "Harbor map", "ropes");
    await expect(tab).toHaveURL(other);
    await expect(inside(tab, "Ropes").getByRole("heading", { name: "Ropes" })).toBeVisible();
  });

  it("goes on after an hour in which nobody looked at it", async () => {
    const files = { "tide.txt": "High at noon." };
    const ask = "fetch('tide.txt').then((answer) => answer.text()).then((tide) => this.after(tide))";
    const words = `<!doctype html><button onclick="${ask}">Tide?</button>`;
    const link = await shared(await published("Tides", words, { files }), mika);
    const page = await open("about:blank");
    await page.clock.install();
    await page.goto(link);
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 });
    const renewed = page.waitForResponse(/\/lease$/);
    await page.clock.fastForward("01:00:00");
    await renewed;
    await inside(page, "Tides").getByRole("button", { name: "Tide?" }).click();
    await expect(inside(page, "Tides").getByText("High at noon.")).toBeVisible();
    mock.timers.reset();
  });

  it("speaks the language of whoever reads it, around the page and in it", async () => {
    const words = "{{toc}}\n\n## 潮の高さ\n\n[帆](sails.pdf)";
    const address = await shared(await published("航海の計画", words, { files: { "sails.pdf": "%PDF-" } }), mika);
    const page = await open(address, undefined, { ...PHONE, locale: "ja" });
    await expect(page.getByText(/^更新 /)).toBeVisible();
    await expect(page.getByRole("link", { name: "新しいタブで開く" })).toBeVisible();
    await expect(inside(page, "航海の計画").getByText("目次")).toBeVisible();
    await expect(inside(page, "航海の計画").locator("html")).toHaveAttribute("lang", "ja");
  });
});
