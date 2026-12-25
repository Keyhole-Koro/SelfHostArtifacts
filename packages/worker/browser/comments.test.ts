/** Comments beside a page: about a passage of it, in threads, and to somebody by name. */
import { beforeAll, describe, it } from "@artifact/testing";
import { browserPost, signedJson } from "../test/support/helpers.ts";
import { expect, inside, onPaper, open } from "./browser.ts";
import { agent, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

describe("comments", () => {
  it("are about the passage that was selected, which stays marked in the page", async () => {
    const more = "Beans grow outside.\n\n".repeat(60);
    const page = await open(await published("Garden", `Tomatoes grow indoors.\n\n${more}The end.`), mika);
    const text = inside(page, "Garden");
    await text.getByText("Tomatoes grow indoors.").click({ clickCount: 3 });
    await page.getByRole("button", { name: "Comment on the selection" }).click();
    await expect(page.getByRole("textbox", { name: "New comment" })).toBeFocused();
    await page.keyboard.type("Which kind?");
    await page.getByRole("button", { name: "Comment", exact: true }).click();

    const thread = page.getByRole("article");
    await expect(thread).toContainText("Which kind?");
    await expect(text.locator("mark")).toHaveText("Tomatoes grow indoors.");
    await page.getByRole("button", { name: "Comments" }).click();
    await expect(thread).toBeHidden();
    await text.locator("mark").click();
    await expect(thread).toBeVisible();
    await text.getByText("The end.").scrollIntoViewIfNeeded();
    await expect(text.locator("mark")).not.toBeInViewport();
    await thread.getByText("Tomatoes grow indoors.").click();
    await expect(text.locator("mark")).toBeInViewport();
  });

  it("leave a link as it was when they are about its words", async () => {
    const map = await published("Map", `See the [garden](${await published("Garden", "Beans.")}).`);
    const about = { body: "Which one?", quote: "garden" };
    await signedJson(await agent(), "POST", `/api/v1/artifacts/${map.slice("/a/".length)}/comments`, about);
    const page = await open(map, mika);
    await inside(page, "Map").locator("mark").click();
    await expect(page.getByRole("article")).toContainText("Which one?");
    await expect(onPaper(page, "Garden").getByText("Beans.")).toBeVisible();
  });

  it("are answered, settled, opened again and deleted", async () => {
    const page = await open(await published("Boat", "The boat is red."), mika);
    await page.getByRole("button", { name: "Comments" }).click();
    await page.getByRole("textbox", { name: "New comment" }).fill("Why red?");
    await page.getByRole("button", { name: "Comment", exact: true }).click();

    const thread = page.getByRole("article");
    await thread.getByText("Reply").first().click();
    await thread.getByRole("textbox", { name: "Reply" }).fill("It was on offer.");
    await thread.getByRole("button", { name: "Reply" }).click();
    await expect(thread).toContainText("It was on offer.");

    await thread.getByRole("button", { name: "Resolve" }).click();
    await expect(page.getByText("Resolved (1)")).toBeVisible();
    await thread.getByRole("button", { name: "Reopen" }).click();
    await expect(page.getByText("Resolved (1)")).toBeHidden();

    page.once("dialog", (question) => question.dismiss());
    await thread.getByRole("button", { name: "Delete" }).last().click();
    await page.reload();
    await expect(thread).toContainText("Why red?");
    page.once("dialog", (question) => question.accept());
    await thread.getByRole("button", { name: "Delete" }).last().click();
    await expect(page.getByText("No comments yet.")).toBeVisible();
  });

  it("tell somebody who is named with @", async () => {
    await person("Nils");
    const noa = await person("Noa");
    const page = await open(await published("Menu", "Soup."), mika);
    await page.getByRole("button", { name: "Comments" }).click();
    const box = page.getByRole("textbox", { name: "New comment" });
    await box.pressSequentially("@n");
    await expect(page.getByRole("listitem").filter({ hasText: "Noa" })).toBeVisible();
    await box.press("ArrowDown");
    await box.press("Enter");
    await expect(box).toHaveValue("@Noa ");
    await box.pressSequentially("with bread?");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(page.getByRole("article")).toContainText("@Noa with bread?");

    const hers = await open("/", noa);
    await hers.getByRole("link", { name: "Notifications, 1 unread" }).click();
    await expect(hers.getByRole("listitem").filter({ hasText: "mentioned you" })).toContainText(
      "Mika commented on Menu",
    );
    await hers.getByRole("link", { name: "Menu" }).click();
    await expect(hers.getByRole("article")).toContainText("@Noa with bread?");
    await hers.goto("/");
    await expect(hers.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
  });

  it("are no news any more once they have been opened beside the page", async () => {
    const boat = await published("Boat", "Red.");
    const id = boat.slice("/a/".length);
    await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: id });
    await signedJson(await agent(), "POST", `/api/v1/artifacts/${id}/comments`, { body: "Why not blue?" });
    const page = await open(boat, mika);
    const bell = page.getByRole("link", { name: /^Notifications/ });
    await expect(bell).toHaveText("1");
    await page.getByRole("button", { name: "Comments" }).click();
    await expect(page.getByRole("article")).toContainText("Why not blue?");
    await expect(bell).toHaveText("");
  });
});
