/** The issues of a project on a board: moving them on. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Locator, Page } from "playwright";
import { expect, open, TABLET } from "./browser.ts";
import { issue, type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** The card of an issue. Its state is behind a button that is named after the state. */
const line = (page: Page, title: string) => page.getByRole("listitem").filter({ hasText: title });
const state = (page: Page, title: string) => line(page, title).getByRole("button", { name: /Change$/ });

describe("the board of issues", () => {
  it("moves an issue on when its card is dragged", async () => {
    await issue("Clean the deck");
    const page = await open("/issues?view=board", mika);
    await line(page, "Clean the deck").dragTo(page.getByRole("heading", { name: /^In Progress/ }));
    await expect(state(page, "Clean the deck")).toHaveAccessibleName(/In Progress/);
    await page.reload();
    await expect(state(page, "Clean the deck")).toHaveAccessibleName(/In Progress/);
  });

  it("shows where a card would go, and leaves it where it is beside the board and in its own column", async () => {
    await issue("Dry the nets");
    const page = await open("/issues?view=board", mika);
    const sent: string[] = [];
    page.on("request", (request) => request.method() === "POST" && sent.push(request.url()));
    const card = line(page, "Dry the nets");
    const done = page.locator("section").filter({ hasText: "Done" });
    /** The first movement on something only tells that the card has left what was there before. */
    const over = async (place: Locator) => {
      const { x, y, width, height } = (await place.boundingBox())!;
      for (const step of [0, 1]) await page.mouse.move(x + width / 2 + step, y + height / 2);
    };
    await card.hover();
    await page.mouse.down();
    await over(done);
    await expect(done).toHaveClass(/over/);
    await expect(card).toHaveClass(/lifted/);
    await over(page.getByRole("heading", { name: "Harbor · Issues" }));
    await expect(done).not.toHaveClass(/over/);
    await page.mouse.up();
    await expect(card).not.toHaveClass(/lifted/);
    await card.dragTo(page.getByRole("heading", { name: /^Todo/ }));
    await expect(state(page, "Dry the nets")).toHaveAccessibleName(/Todo/);
    expect(sent).toEqual([]);
  });

  it("moves an issue on with a finger, too", async () => {
    await issue("Lift the anchor");
    const page = await open("/issues?view=board", mika, TABLET);
    await state(page, "Lift the anchor").tap();
    await page.getByRole("menuitemradio", { name: "Done" }).tap();
    await expect(state(page, "Lift the anchor")).toHaveAccessibleName(/Done/);
  });
});

describe("the issues of several projects", () => {
  it("are written after their project is chosen", async () => {
    await issue("Paint the tower", { project: "Lighthouse", key: "LIG" });
    const page = await open("/issues/new", mika);
    await page
      .getByRole("main")
      .getByRole("link", { name: /Lighthouse/ })
      .click();
    await page.getByRole("textbox", { name: "Title" }).fill("Clean the lamp");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("heading", { name: "Clean the lamp" })).toBeVisible();
    await expect(page).toHaveURL(/\/issues\/LIG-2$/);
  });
});
