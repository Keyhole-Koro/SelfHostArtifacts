/** Hearing of what others did: the activity on every page, and the notifications of one person. */
import { beforeAll, describe, it } from "@rolltop/testing";
import { browserPost, signedJson } from "../test/support/helpers.ts";
import { expect, open, PHONE } from "./browser.ts";
import { said } from "./project.ts";
import { agent, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  const boat = await published("Boat", "Red.", { project: "Harbor" });
  await published("Garden", "Beans.", { project: "Garden" });
  const id = boat.slice("/a/".length);
  await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: id });
  await published("Boat", "Blue.", { project: "Harbor", over: boat, base_version: 1 });
  await signedJson(await agent(), "POST", `/api/v1/artifacts/${id}/comments`, { body: "Why blue?", quote: "Blue" });
});

describe("what others did", () => {
  it("is listed for all projects, or for one, and leads to what changed", async () => {
    const page = await open("/activity", mika);
    await expect(page.locator("main .row")).toHaveCount(4);
    await page.getByRole("group", { name: "Projects" }).getByRole("link", { name: "Harbor" }).click();
    await expect(page.locator("main .row")).toHaveCount(3);
    await page.getByRole("link", { name: "Changes" }).click();
    await expect(page.getByText("Red.")).toBeVisible();
    await expect(page.getByText("Blue.")).toBeVisible();
  });

  it("is told to the person whom it concerns, until they have seen it", async () => {
    const phone = await open("/", mika, PHONE);
    await phone.getByRole("link", { name: "Notifications 2" }).tap();
    await phone.getByRole("link", { name: /^Boat.*Why blue\?/ }).tap();
    await expect(phone.getByRole("article")).toContainText("Why blue?");
    await phone.goto("/");
    await expect(phone.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
  });

  it("is told about every page of a project that a person follows, until they have read of it", async () => {
    const page = await open("/activity?project=Garden", mika);
    await page.getByRole("button", { name: "Notify me" }).click();
    await expect(page.getByRole("button", { name: "Notifying you" })).toBeVisible();
    await published("Orchard", "Apples.", { project: "Garden" });
    await page.goto("/notifications");
    await expect(page.locator("main .row.news").first()).toContainText("Orchard");
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(page.locator("main .row.news")).toHaveCount(0);
    await expect(page.locator("main .row").first()).toContainText("Orchard");
  });

  it("says how many were marked as read, and marks them unread again for whoever did not mean it", async () => {
    for (const name of ["Meadow", "Hedge"]) await published(name, "Green.", { project: "Garden" });
    const page = await open("/notifications", mika);
    const [news, bell] = [
      page.locator("main .row.news"),
      page.getByRole("link", { name: "Notifications 2", exact: true }),
    ];
    await expect(news).toHaveCount(2);
    await expect(bell).toBeVisible();
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(said(page)).toContainText("2 marked as read");
    await expect(news).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Mark all as read" })).toHaveCount(0);
    await said(page).getByRole("button", { name: "Undo" }).click();
    await expect(said(page)).toHaveText("Unread again");
    await expect(news).toHaveCount(2);
    await expect(bell).toBeVisible();
    // The address keeps nothing of it: loading the screen anew says nothing, and Back does not do it once more.
    await expect(page).toHaveURL(/\/notifications$/);
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(said(page)).toContainText("2 marked as read");
    await page.reload();
    await expect(said(page)).toHaveCount(0);
    await expect(news).toHaveCount(0);
  });
});
