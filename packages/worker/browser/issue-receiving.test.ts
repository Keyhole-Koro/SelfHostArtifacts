/** Somebody looks at what was made, one issue after the other, and receives it or gives it back. */
import { beforeAll, describe, it } from "@codesk/testing";
import type { Page } from "playwright";
import { DESK, expect, mayLog, open, PHONE } from "./browser.ts";
import { beside, centre, dock, follow, left, place, places, press, right, said, UPRIGHT } from "./project.ts";
import { changed, issue, type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** Issues of a project that agents have handed over: "Row 1", which came first, "Row 2" and so on. */
async function handed(project: string, key: string, count = 3, report = "It is done."): Promise<string[]> {
  const keys: string[] = [];
  for (let n = 1; n <= count; n++) keys.push(await issue(`Row ${n}`, { project, key, body: "As it was before." }));
  for (const one of keys) await changed(one, { report });
  return keys;
}
const title = (page: Page) => centre(page).getByRole("heading", { level: 2 });
const accept = (page: Page) => centre(page).getByRole("button", { name: "Receive" });
const field = (page: Page) => centre(page).getByRole("textbox", { name: "What is to be different?" });
const giveBack = (page: Page) => centre(page).locator("summary", { hasText: "Give back" });

describe("receiving what was made", () => {
  for (const [size, screen] of [
    ["a desk", DESK],
    ["an upright tablet", UPRIGHT],
    ["a phone", PHONE],
  ] as const)
    it(`goes from one to the next on ${size}, with the button in the same place`, async () => {
      await handed(`Pier ${size}`, `P${size.length}`);
      const page = await open(`/p/Pier ${size}/review`, mika, screen);
      await expect(title(page)).toHaveText("Row 1");
      const before = await place(accept(page));
      await accept(page).click();
      await expect(title(page)).toHaveText("Row 2");
      await expect(said(page)).toContainText(/-1 is received/);
      const after = await place(accept(page));
      expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeLessThan(2);

      await press(said(page), "Undo");
      await expect(title(page)).toHaveText("Row 1");
      for (const next of ["Row 2", "Row 3", "Review"]) {
        await accept(page).click();
        await expect(title(page)).toHaveText(next);
      }
      await expect(centre(page)).toContainText("Nothing waits for you to receive it.");
    });

  it("does not receive the next one with the second tap of two", async () => {
    const [, second] = await handed("Slip", "SLI");
    const page = await open("/p/Slip/review", mika, PHONE);
    await page.clock.pauseAt(Date.now() + 1000);
    const { x, y } = await place(accept(page));
    const sent: string[] = [];
    page.on("request", (request) => request.method() === "POST" && sent.push(request.url()));
    await page.mouse.click(x, y);
    await expect(title(page)).toHaveText("Row 2");
    await page.mouse.click(x, y);
    await page.clock.runFor(2000);
    expect(sent).toHaveLength(1);
    await page.mouse.click(x, y);
    await expect.poll(() => sent.at(-1)).toContain(`/issues/${second}/accept`);
    await expect(title(page)).toHaveText("Row 3");
  });

  it("is refused when more has come meanwhile, which stands there then", async () => {
    mayLog(/409/);
    const [key] = await handed("Quay", "QUA", 1);
    const page = await open("/p/Quay/review", mika);
    await changed(key!, { report: "And the other half." });
    await accept(page).click();
    await expect(said(page)).toHaveText(/changed while you were looking at it/);
    await expect(centre(page).getByText("And the other half.")).toBeVisible();
    await accept(page).click();
    await expect(centre(page)).toContainText("Nothing waits for you to receive it.");
  });

  it("has its buttons in sight, however long the report is, and what one goes to is not under them", async () => {
    const long = Array.from({ length: 60 }, (_, n) => `Line ${n + 1} of [it](https://example.com/${n + 1}).`);
    const [key] = await handed("Cove", "COV", 2, long.join("\n\n"));
    for (const screen of [DESK, PHONE]) {
      const page = await open(`/p/Cove/review?issue=${key}`, mika, screen);
      await expect(accept(page)).toBeInViewport({ ratio: 1 });
      // Whoever goes on with the keys sees where they are: it comes to rest above what sticks to the edge.
      const link = centre(page).getByRole("link", { name: "it", exact: true }).nth(40);
      await link.focus();
      const edge = (await centre(page).locator(".decide").boundingBox())!.y;
      const { y, height } = (await link.boundingBox())!;
      expect(y + height, "the link that has the focus").toBeLessThanOrEqual(edge);
    }
  });
});

describe("giving it back", () => {
  it("asks what is to be different, and goes on with the next one", async () => {
    const [first] = await handed("Reef", "REE");
    const page = await open("/p/Reef/review", mika);
    await giveBack(page).click();
    await expect(field(page), "one can write at once").toBeFocused();
    await expect(accept(page), "there is nothing else to press").toBeHidden();
    await field(page).fill("The red one at the left.");
    await press(centre(page), "Give back");
    await expect(title(page)).toHaveText("Row 2");
    await expect(said(page)).toHaveText(`${first} is given back`);
    await expect(accept(page)).toBeVisible();
    await expect(field(page)).toBeHidden();

    await page.goto(`/issues/${first}`);
    await expect(centre(page)).toContainText("The red one at the left.");
  });

  it("keeps what one has written while one looks at something else, and drops it with Cancel", async () => {
    const [first] = await handed("Dune", "DUN");
    const page = await open("/p/Dune/review", mika);
    await giveBack(page).click();
    await field(page).fill("Half a sentence");
    await follow(left(page), /Row 2/);
    await expect(title(page)).toHaveText("Row 2");
    await expect(field(page)).toBeHidden();
    await follow(left(page), /Row 1/);
    await expect(field(page), "it is open again").toHaveValue("Half a sentence");
    await press(centre(page), "Cancel");
    await expect(accept(page)).toBeVisible();
    await page.goto(`/p/Dune/review?issue=${first}`);
    await giveBack(page).click();
    await expect(field(page)).toHaveValue("");
  });
});

describe("the way there", () => {
  it("is a place of the project with how many wait, and on a phone the issue itself and the menu", async () => {
    const [first] = await handed("Wharf", "WHA", 2);
    const page = await open("/p/Wharf", mika);
    await follow(places(page), /Review/);
    await expect(title(page)).toHaveText("Row 1");
    await expect(places(page).getByRole("link", { name: /Review/ })).toContainText("2");
    await follow(centre(page), "Next");
    await expect(title(page)).toHaveText("Row 2");

    const phone = await open("/p/Wharf/issues", mika, PHONE);
    await follow(centre(phone), /Row 1/);
    await follow(beside(phone, first!), "Look at what was made");
    await expect(title(phone)).toHaveText("Row 1");
    await follow(dock(phone), "Next");
    await expect(title(phone)).toHaveText("Row 2");
    await follow(dock(phone), "Menu");
    await follow(left(phone), /Row 1/);
    await expect(title(phone)).toHaveText("Row 1");
  });

  it("changes who receives it there, too", async () => {
    await person("Robin");
    await handed("Lock", "LOC", 1);
    const page = await open("/p/Lock/review", mika);
    await right(page).locator("summary", { hasText: "Owner" }).click();
    await press(right(page), "Robin");
    await expect(centre(page)).toContainText("Robin receives it.");
    await expect(left(page)).toContainText("For others to receive");
    await press(centre(page), "I receive it");
    await expect(accept(page)).toBeVisible();
  });
});
