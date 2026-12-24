/** Filling in a page where it is read: its fields and ticks are saved by themselves, whoever else fills it in too. */
import { beforeAll, describe, it } from "@artifact/testing";
import { expect, inside, mayLog, open } from "./browser.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
let noa: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  noa = await person("Noa", "root");
});

const list = () =>
  published(
    "Trip",
    "| What | Who |\n|---|---|\n| Bread | {{field}} |\n| Salt | {{field}} |\n\n- [ ] Rope\n- [ ] Lamp\n",
  );

describe("filling in a page", () => {
  it("saves by itself, and what was filled in is there the next time", async () => {
    const page = await open(await list(), mika);
    const trip = inside(page, "Trip");
    await trip.getByRole("textbox", { name: "Bread" }).fill("Noah");
    await trip.getByRole("listitem").filter({ hasText: "Lamp" }).getByRole("checkbox").check();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await trip.getByRole("textbox", { name: "Bread" }).fill("Noa");
    await expect(page.getByText("Saving…")).toBeVisible();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(trip.getByRole("textbox", { name: "Bread" })).toHaveValue("Noa");
    await expect(trip.getByRole("listitem").filter({ hasText: "Lamp" }).getByRole("checkbox")).toBeChecked();
    await expect(trip.getByRole("listitem").filter({ hasText: "Rope" }).getByRole("checkbox")).not.toBeChecked();
  });

  it("goes to the next box with Enter", async () => {
    const page = await open(await list(), mika);
    const trip = inside(page, "Trip");
    await trip.getByRole("textbox", { name: "Bread" }).fill("Mika");
    await trip.getByRole("textbox", { name: "Bread" }).press("Enter");
    await expect(trip.getByRole("textbox", { name: "Salt" })).toBeFocused();
  });

  it("saves what waits when the person goes elsewhere", async () => {
    const address = await list();
    const page = await open(address, mika);
    await inside(page, "Trip").getByRole("textbox", { name: "Salt" }).fill("Mika");
    await expect(page.getByText("Saving…")).toBeVisible();
    await page.context().unrouteAll(); // or Playwright would hold back the request that outlives the page, in WebKit
    await page.goto("/");
    const again = await open(address, mika);
    await expect(inside(again, "Trip").getByRole("textbox", { name: "Salt" })).toHaveValue("Mika");
  });

  it("saves at once when the person turns to another app, after which a tablet may forget the page", async () => {
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto(await list());
    const bread = inside(page, "Trip").getByRole("textbox", { name: "Bread" });
    await expect(bread).toBeVisible();
    await page.clock.pauseAt(Date.now() + 60_000); // from here on nothing happens because time has passed
    await bread.fill("Mika");
    await expect(page.getByText("Saving…")).toBeVisible();
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    });
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  });

  it("puts together what two people fill in at once", async () => {
    const address = await list();
    const [hers, his] = [await open(address, mika), await open(address, noa)];
    await inside(hers, "Trip").getByRole("textbox", { name: "Bread" }).fill("Mika");
    await expect(hers.getByText("Saved", { exact: true })).toBeVisible();
    await inside(his, "Trip").getByRole("listitem").filter({ hasText: "Lamp" }).getByRole("checkbox").check();
    await expect(his.getByText("Saved", { exact: true })).toBeVisible();
    await expect(inside(his, "Trip").getByRole("textbox", { name: "Bread" })).toHaveValue("Mika");
  });

  it("says when somebody else was faster in the same place", async () => {
    mayLog(/409/);
    const address = await list();
    const [hers, his] = [await open(address, mika), await open(address, noa)];
    await inside(hers, "Trip").getByRole("textbox", { name: "Bread" }).fill("Mika");
    await expect(hers.getByText("Saved", { exact: true })).toBeVisible();
    await inside(his, "Trip").getByRole("textbox", { name: "Bread" }).fill("Noa");
    await expect(his.getByText("Not saved: Mika changed the same lines in version 2.")).toBeVisible();
    await expect(inside(his, "Trip").getByRole("textbox", { name: "Bread" })).toHaveValue("Noa");
    await his.getByRole("button", { name: "Reload" }).click();
    await expect(inside(his, "Trip").getByRole("textbox", { name: "Bread" })).toHaveValue("Mika");
  });

  it("keeps what was filled in while the site cannot be reached, or the person is signed out", async () => {
    mayLog(/Failed to load resource/);
    const page = await open(await list(), mika);
    const bread = inside(page, "Trip").getByRole("textbox", { name: "Bread" });
    await expect(bread).toBeVisible();
    await page.context().setOffline(true);
    await bread.fill("Mika");
    await expect(page.getByText("Not saved yet: the site could not be reached.")).toBeVisible();
    await page.context().setOffline(false);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    await page.context().clearCookies();
    await bread.fill("Noa");
    await expect(page.getByText("Not saved: you are signed out.")).toBeVisible();
    await expect(bread).toHaveValue("Noa");
  });

  it("is for who may change the page; others see what was filled in", async () => {
    const address = await published("Prices", "Bread: {{field: 3 coins}}");
    const page = await open(address, await person("Sam"));
    await expect(inside(page, "Prices").getByText("Bread: 3 coins")).toBeVisible();
    await expect(inside(page, "Prices").getByRole("textbox")).toHaveCount(0);
  });
});
