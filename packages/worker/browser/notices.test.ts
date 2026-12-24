/** Hearing of what others did: the activity on every page, and the notifications of one person. */
import { beforeAll, describe, it } from "@artifact/testing";
import { browserPost, signedJson } from "../test/support/helpers.ts";
import { expect, open, PHONE } from "./browser.ts";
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
    await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(4);
    await page.getByRole("navigation", { name: "Projects" }).getByRole("link", { name: "Harbor" }).click();
    await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(3);
    await page.getByRole("link", { name: "see changes" }).click();
    await expect(page.getByText("Red.")).toBeVisible();
    await expect(page.getByText("Blue.")).toBeVisible();
  });

  it("is told to the person whom it concerns, until they have seen it", async () => {
    const phone = await open("/", mika, PHONE);
    await phone.getByRole("link", { name: "Notifications, 2 unread" }).tap();
    const comment = phone.getByRole("listitem").filter({ hasText: "Why blue?" });
    await comment.getByRole("link", { name: "Boat" }).tap();
    await expect(phone.getByRole("article")).toContainText("Why blue?");
    await expect(phone.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
  });

  it("is told about every page of a project that a person watches", async () => {
    const page = await open("/?project=Garden", mika);
    await page.getByRole("button", { name: "Watch this project" }).click();
    await expect(page.getByRole("button", { name: "Watching" })).toBeVisible();
    await published("Orchard", "Apples.", { project: "Garden" });
    await page.goto("/notifications");
    await expect(page.getByRole("listitem").filter({ hasText: "you watch it" }).first()).toContainText("Orchard");
  });
});
