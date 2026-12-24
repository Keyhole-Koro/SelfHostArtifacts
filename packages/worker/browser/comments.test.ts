/** Comments beside a page: about a passage of it, in threads, and to somebody by name. */
import { beforeAll, describe, it } from "@artifact/testing";
import { expect, inside, open } from "./browser.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

describe("comments", () => {
  it("are about the passage that was selected, which stays marked in the page", async () => {
    const page = await open(await published("Garden", "Tomatoes grow indoors.\n\nBeans grow outside."), mika);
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

    page.once("dialog", (question) => question.accept());
    await thread.getByRole("button", { name: "Delete" }).last().click();
    await expect(page.getByText("No comments yet.")).toBeVisible();
  });

  it("tell somebody who is named with @", async () => {
    const noa = await person("Noa");
    const page = await open(await published("Menu", "Soup."), mika);
    await page.getByRole("button", { name: "Comments" }).click();
    const box = page.getByRole("textbox", { name: "New comment" });
    await box.pressSequentially("@no");
    await expect(page.getByRole("listitem").filter({ hasText: "Noa" })).toBeVisible();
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
});
