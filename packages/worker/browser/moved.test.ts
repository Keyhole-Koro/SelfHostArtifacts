/** A tab that was open when the site moved to another address, and links from before that. */
import { beforeAll, beforeEach, describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { sha256Hex } from "../src/core/encoding.ts";
import { env, ORIGIN, serveBeside, siteAt } from "../test/support/runtime.ts";
import { expect, inside, mayLog, onPaper, open, PHONE, paper, signIn } from "./browser.ts";
import { strip } from "./page.ts";
import { centre, press } from "./project.ts";
import { issue, type Person, person, published } from "./seed.ts";

let mika: Person;
let [before, now] = ["", ""];
beforeAll(async () => {
  mika = await person("Mika", "root");
  before = new URL(ORIGIN).host;
  now = await serveBeside();
});
beforeEach(() => siteAt(before));

/** The site moves, and answers at both addresses. Whoever has this window is signed in at the new one too. */
async function move(page: Page): Promise<void> {
  const isOurs = ({ host }: URL) => host === now || host === before;
  await page.context().route(isOurs, (route) => route.continue());
  siteAt(now, before);
  mayLog(/status of 410|Status code: 410|access control checks/); // the last two are WebKit's, of a frame whose page has gone
  await signIn(page.context(), mika);
}
const at = (path: string) => `http://${now}${path}`;
const toast = (page: Page) => page.locator(".toast");
const lineAt = (page: Page) => page.locator("form > .trouble");
const way = "Open the new address";
const saved = () => `This site has moved to ${now}, so nothing was saved. What you wrote is still here`;

describe("a tab from before the site moved", () => {
  it("keeps a comment in its field, says why, and leads to the same screen", async () => {
    const tides = await published("Tides", "High water is at noon.");
    const page = await open(`${tides}?comments=1`, mika);
    const field = page.getByRole("textbox", { name: "Comment" });
    await field.fill("By which clock?");
    await move(page);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(lineAt(page)).toContainText(saved());
    await expect(field).toHaveValue("By which clock?");
    await expect(lineAt(page).getByRole("link", { name: way })).toHaveAttribute("href", at(`${tides}?comments=1`));

    // What is not sent keeps them there: nothing at the new address knows of it.
    await page.getByRole("link", { name: "Search" }).first().click();
    await expect(toast(page)).toContainText(`This site has moved to ${now}. What you wrote here is not saved`);
    await expect(page).toHaveURL(`http://${before}${tides}?comments=1`);
    await expect(field).toHaveValue("By which clock?");
    const [beside] = await Promise.all([
      page.waitForEvent("popup"),
      toast(page).getByRole("link", { name: way }).click(),
    ]);
    await expect(beside).toHaveURL(at("/search"));
    await expect(field).toHaveValue("By which clock?");
  });

  it("goes on at the new address when nothing is written here", async () => {
    const tides = await published("Tides", "High water is at noon.");
    const page = await open(tides, mika);
    await inside(page, "Tides").getByText("noon").waitFor();
    await move(page);
    await page.getByRole("link", { name: "Search" }).first().click();
    await expect(page).toHaveURL(at("/search"));
    await expect(page.getByRole("searchbox")).toBeVisible();
  });

  it("says that nothing was changed, where nothing was written", async () => {
    const page = await open("/account", mika);
    const key = await issue("Mend the pier");
    await page.goto(`/issues/${key}`);
    await move(page);
    await centre(page)
      .getByLabel(/^State: /)
      .click();
    await press(centre(page), "In progress");
    await expect(toast(page)).toContainText(`This site has moved to ${now}, so nothing was changed.`);
    await expect(centre(page).getByLabel(/^State: /)).toHaveText("Not begun");
    await expect(toast(page).getByRole("link", { name: way })).toHaveAttribute("href", at(`/issues/${key}`));

    siteAt(before);
    await page.goto(`http://${before}/account`);
    await move(page);
    await page.getByRole("button", { name: "Show the QR code" }).click(); // which loads: its answer is a page
    await expect(page.getByRole("heading", { name: "This site has moved" })).toBeVisible();
    await expect(page.getByText("Nothing was changed.")).toBeVisible();
    await page.getByRole("link", { name: way }).click();
    await expect(page).toHaveURL(at("/account"));
  });

  it("keeps the text of an editor, and leaves nobody without it", async () => {
    const tides = await published("Tides", "High water is at noon.");
    const page = await open(`${tides}/edit`, mika);
    const field = page.getByRole("textbox", { name: "Text of the page, in Markdown" });
    const text = (await field.isVisible()) ? field : page.locator(".ProseMirror");
    await text.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Or a little later.");
    await move(page);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".strip")).toContainText(saved());
    const [beside] = await Promise.all([
      page.waitForEvent("popup"),
      page.locator(".strip").getByRole("button", { name: way }).click(),
    ]);
    await expect(beside).toHaveURL(at(`${tides}/edit`));
    await page.getByRole("link", { name: "Search" }).first().click();
    await expect(toast(page)).toContainText("What you wrote here is not saved");
    await expect(text).toContainText("Or a little later.");
  });

  it("keeps what was filled in, and says so under the page", async () => {
    const trip = await published("Trip", "| What | Who |\n|---|---|\n| Bread | {{field}} |\n");
    const page = await open(trip, mika);
    const bread = inside(page, "Trip").getByRole("textbox", { name: "Bread" });
    await bread.waitFor();
    await move(page);
    await bread.fill("Noa");
    await expect(strip(page)).toContainText(saved());
    await expect(strip(page).getByRole("button", { name: way })).toBeVisible();
    await page.getByRole("link", { name: "Search" }).first().click();
    await expect(toast(page)).toContainText("What you wrote here is not saved");
    await expect(bread).toHaveValue("Noa");
  });

  it("says it on a paper, with the way to that page", async () => {
    const boat = await published("Boat", "Red.");
    const map = await published("Map", `The [boat](${boat}).`);
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).waitFor();
    await move(page);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    const sheet = paper(page, "Page");
    await expect(sheet).toContainText(`This site has moved to ${now}.`);
    await expect(sheet.getByRole("link", { name: way })).toHaveAttribute("href", at(boat));
  });
});

describe("a link from before the site moved", () => {
  it("leads to the same place, with its part, and in a page it opens a paper", async () => {
    const boat = await published("Boat", "Red.\n\n## Sails\n\nTwo of them.");
    const page = await open("/", mika);
    await move(page);
    await page.goto(`http://${before}${boat}?x=1#sails`);
    await expect(page).toHaveURL(at(`${boat}?x=1#sails`));

    const old = `http://${before}${boat}`;
    const html = `<!doctype html><title>Harbour</title><p>The <a href="${old}">boat</a>, and <a href="${old}" target="_blank">beside</a></p>`;
    const harbour = await published("Harbour", html);
    await page.goto(at(harbour));
    await inside(page, "Harbour").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("Two of them.")).toBeVisible();
    await expect(page).toHaveURL(at(harbour));
    const kept = await published("Kept", `Also the [boat](${old}).`);
    await page.goto(at(kept));
    await inside(page, "Kept").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("Two of them.")).toBeVisible();
  });
});

describe("a link that signs in, from before the site moved", () => {
  it("asks whoever is signed in as somebody else, as the browser may keep that back on the way", async () => {
    const eve = await person("Eve", "viewer");
    const page = await open("/", mika);
    await move(page);
    const token = `link-of-eve-${Date.now()}`;
    await env.DB.prepare(
      "insert into login_links (token_hash, user_id, next, expires_at, session_kind) values (?, ?, '/', '2999-01-01T00:00:00.000Z', 'full')",
    )
      .bind(await sha256Hex(token), eve.userId)
      .run();
    // Opened by hand, or by a program beside the browser. WebKit says then that nobody led here, and sends no cookie.
    await page.goto(`http://${before}/auth/link/${token}`);
    await expect(page.getByRole("heading", { name: "Sign in as Eve?" })).toBeVisible();
    await page.getByRole("link", { name: "Stay" }).click();
    await page.goto(at("/account"));
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Mika");
  });
});

describe("the page that says what was not saved", () => {
  it("copies the words, on a phone too", async () => {
    const tides = await published("Tides", "High water is at noon.");
    const page = await open(tides, mika, PHONE);
    await move(page);
    // As an older version of the site sent its comments: a form that loads.
    await page.evaluate((action) => {
      const form = document.createElement("form");
      [form.method, form.action] = ["post", action];
      form.innerHTML = '<textarea name="body"></textarea>';
      form.querySelector("textarea")!.value = "One line\nand another";
      document.body.insertAdjacentElement("beforeend", form);
      form.submit();
    }, `${tides}/comments`);
    await expect(page.getByRole("heading", { name: "This site has moved" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Text" })).toHaveValue("One line\nand another");
    await page.getByRole("button", { name: "Copy" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    await page.getByRole("link", { name: way }).click();
    await expect(page).toHaveURL(at(tides));
  });
});
