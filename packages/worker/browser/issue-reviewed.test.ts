/** An issue that the owner has read, so that an agent may take it up without being told to. */
import { beforeAll, describe, it } from "@codesk/testing";
import type { Page } from "playwright";
import { DESK, expect, mayLog, open, PHONE } from "./browser.ts";
import { beside, centre, place, press, said } from "./project.ts";
import { changed, issue, type Person, person, takesUp } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  await issue("The first one");
  await takesUp("Harbor");
});

const review = (page: Page) => centre(page).getByRole("button", { name: "Mark as reviewed" });

describe("reviewing an issue", () => {
  for (const [size, screen] of [
    ["a desk", DESK],
    ["a phone", PHONE],
  ] as const)
    it(`is one press on ${size}, which moves nothing, and one more takes it back`, async () => {
      const page = await open(`/issues/${await issue("Oil the winches", { body: "All four." })}`, mika, screen);
      const under = centre(page).getByRole("link", { name: "Add a part" });
      const before = (await place(under)).y;
      await review(page).click();
      await expect(centre(page).getByText("laptop starts on it as soon as it is free.")).toBeVisible();
      expect(Math.abs((await place(under)).y - before)).toBeLessThan(2);
      await press(centre(page), "Take back");
      await expect(review(page)).toBeVisible();
      expect(Math.abs((await place(under)).y - before)).toBeLessThan(2);
    });

  it("is refused when the issue has changed while the owner was reading, and shows them what it says now", async () => {
    mayLog(/409/);
    const key = await issue("Mend the net", { body: "The hole near the float." });
    const page = await open(`/issues/${key}`, mika);
    await changed(key, { body: "Both holes." });
    await review(page).click();
    await expect(said(page)).toHaveText(/changed while you were reading it/);
    await expect(centre(page).getByText("Both holes.")).toBeVisible();
    await review(page).click();
    await expect(centre(page).getByRole("button", { name: "Take back" })).toBeVisible();
  });

  it("is possible beside the list, where the row then says that it is", async () => {
    const key = await issue("Coil the ropes", { body: "Clockwise." });
    const page = await open(`/p/Harbor/issues?open=${key}`, mika);
    await press(beside(page, key), "Mark as reviewed");
    await expect(centre(page).locator(".row", { hasText: "Coil the ropes" })).toContainText("Reviewed");
    await expect(beside(page, key).getByRole("button", { name: "Take back" })).toBeVisible();
  });
});
