/** Somebody tries what an agent has made, as only they can, and says how it was. */
import { beforeAll, describe, it } from "@codesk/testing";
import type { Locator, Page } from "playwright";
import { DESK, expect, mayLog, open, PHONE } from "./browser.ts";
import { centre, dock, follow, left, place, places, press, said } from "./project.ts";
import { changed, elsewhere, issue, type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const ON = { device: "iPhone" };
const TURN = { title: "Turn the phone", expect: "The map fills the screen", ...ON };
const SHAKE = { title: "Shake the phone", expect: "Nothing moves", ...ON };
const PRINT = { title: "Print the map", expect: "It is one sheet" };

/** An issue of a project that an agent has handed over, with what there is to try of it. */
async function handed(project: string, key: string, tries: object[], title = "Draw the map"): Promise<string> {
  const made = await issue(title, { project, key });
  await changed(made, { report: "It is drawn.", tries });
  return made;
}
/** One thing to try that stands with its issue, or that is open in the list. */
const one = (page: Page, title: string) => centre(page).locator(".try", { hasText: title });
const inList = (page: Page, title: string) => centre(page).locator(".q", { hasText: title });
const right = (where: Locator) => where.getByRole("button", { name: "It is right" });
const wrong = (where: Locator) => where.locator("summary", { hasText: "Not right" });
const field = (where: Locator) => where.getByRole("textbox", { name: /^What is not right\?/ });
const giveBack = (page: Page) => centre(page).locator(".decide").getByRole("button", { name: "Give back" });

describe("trying what was made", () => {
  for (const [size, screen] of [
    ["a desk", DESK],
    ["a phone", PHONE],
  ] as const)
    it(`stays where one is on ${size}: nothing under the finger moves, and it can be taken back there`, async () => {
      const key = await handed(`Pier ${size}`, `P${size.length}`, [TURN, SHAKE, PRINT]);
      const page = await open(`/p/Pier ${size}/review?issue=${key}`, mika, screen);
      await right(one(page, SHAKE.title)).scrollIntoViewIfNeeded();
      await page.clock.pauseAt(Date.now() + 1000);
      const [pressed, before] = [
        await place(right(one(page, SHAKE.title))),
        await place(right(one(page, PRINT.title))),
      ];
      await page.mouse.click(pressed.x, pressed.y);
      await expect(one(page, SHAKE.title)).toContainText("Take back");
      await expect(centre(page)).toContainText("Things to try1/3");
      const after = await place(right(one(page, PRINT.title)));
      expect(Math.abs(after.y - before.y)).toBeLessThan(2);
      // What takes it back is where the button was. The second tap of two is not meant for it.
      await page.mouse.click(pressed.x, pressed.y);
      await page.clock.runFor(2000);
      await expect(one(page, SHAKE.title)).toContainText("Take back");
      await press(one(page, SHAKE.title), "Take back");
      await expect(right(one(page, SHAKE.title))).toBeVisible();
      await expect(centre(page)).toContainText("Things to try0/3");
    });

  it("asks what is not right in the place of the buttons, and gives the issue back with that", async () => {
    const key = await handed("Quay", "QUA", [TURN, PRINT]);
    await handed("Quay", "QUA", [], "Fold the map");
    const page = await open(`/p/Quay/review?issue=${key}`, mika, PHONE);
    const turn = one(page, TURN.title);
    await wrong(turn).click();
    await expect(field(turn), "one can write at once").toBeFocused();
    await expect(right(turn), "there is nothing else to press").toBeHidden();
    await expect(right(one(page, PRINT.title)), "but of the others there is").toBeVisible();
    await field(turn).fill("The upper half is black.");
    await press(turn, "Send");
    await expect(turn).toContainText("Not right The upper half is black.");
    await expect(giveBack(page)).toBeVisible();
    await expect(centre(page)).toContainText("work goes on with the one thing that is not right");
    await giveBack(page).click();
    await expect(said(page)).toHaveText(`${key} is given back`);
    await expect(centre(page).getByRole("heading", { level: 2 })).toHaveText("Fold the map");
  });

  it("keeps what one has written while one tries something else, each by itself", async () => {
    const key = await handed("Dune", "DUN", [TURN, PRINT]);
    const page = await open(`/p/Dune/review?issue=${key}`, mika);
    await wrong(one(page, TURN.title)).click();
    await field(one(page, TURN.title)).fill("Half a sentence");
    await right(one(page, PRINT.title)).click();
    await expect(one(page, PRINT.title)).toContainText("Take back");
    await expect(field(one(page, TURN.title)), "what one writes stays").toHaveValue("Half a sentence");
    await page.goto("/p/Dune/issues");
    await page.goto(`/issues/${key}`);
    await expect(field(one(page, TURN.title)), "also on the issue itself").toHaveValue("Half a sentence");
    await press(one(page, TURN.title), "Cancel");
    await expect(right(one(page, TURN.title))).toBeVisible();
  });
});

describe("what one has written", () => {
  it("is begun again when it is taken back, to be changed and sent", async () => {
    const key = await handed("Spit", "SPI", [TURN, PRINT]);
    const page = await open(`/p/Spit/review?issue=${key}`, mika, PHONE);
    const turn = one(page, TURN.title);
    await wrong(turn).click();
    await field(turn).fill("The upper half\n\nis black.");
    await press(turn, "Send");
    await expect(turn).toContainText("Not right The upper half");
    await right(one(page, PRINT.title)).click();
    await expect(one(page, PRINT.title)).toContainText("Take back");
    await press(turn, "Take back");
    await expect(field(turn)).toHaveValue("The upper half\n\nis black.");
    await press(turn, "Cancel");
    await expect(right(turn)).toBeVisible();
  });

  it("is a comment that they have begun, when there are other things to try by then", async () => {
    mayLog(/404|409/);
    const [changedNow, goneOn] = [
      await handed("Ness", "NES", [TURN], "Draw the ness"),
      await handed("Ness", "NES", [SHAKE], "Draw the cape"),
    ];
    for (const [key, path, change, where] of [
      [changedNow, "/p/Ness/try", { tries: [PRINT] }, inList],
      [goneOn, `/p/Ness/review?issue=${goneOn}`, { state: "in_progress" }, one],
    ] as const) {
      const page = await open(path, mika, PHONE);
      const it = where(page, key === goneOn ? SHAKE.title : TURN.title);
      await wrong(it).click();
      await field(it).fill("The upper half is black.");
      await changed(key, change);
      await press(it, "Send");
      await expect(said(page)).toContainText(key);
      await page.goto(`/issues/${key}`);
      await expect(centre(page).getByRole("textbox", { name: /comment/i })).toHaveValue("The upper half is black.");
      await page.evaluate(() => localStorage.clear());
    }
  });

  it("on another device meanwhile is kept, too", async () => {
    mayLog(/409/);
    const key = await handed("Holm", "HOL", [TURN]);
    const [phone, desk] = [
      await open(`/issues/${key}`, mika, PHONE),
      await open(`/issues/${key}`, await elsewhere(mika), DESK),
    ];
    for (const page of [phone, desk]) {
      await wrong(one(page, TURN.title)).click();
      await field(one(page, TURN.title)).fill(page === phone ? "Black." : "Only the left half.");
    }
    await press(one(phone, TURN.title), "Send");
    await expect(one(phone, TURN.title)).toContainText("Not right Black.");
    await press(one(desk, TURN.title), "Send");
    await expect(said(desk)).toContainText("You have said already how that was.");
    await expect(centre(desk).getByRole("textbox", { name: /comment/i })).toHaveValue("Only the left half.");
  });
});

describe("all that is left to try", () => {
  it("goes from one to the next on a phone, with the line that takes it back", async () => {
    const key = await handed("Reef", "REE", [TURN, SHAKE, PRINT]);
    await changed(key, { state: "done" });
    const page = await open("/p/Reef", mika, PHONE);
    await follow(dock(page), "Menu");
    await follow(left(page), /To try/);
    await expect(centre(page).locator(".q")).toHaveCount(2);
    await expect(inList(page, SHAKE.title).getByText(SHAKE.expect)).toBeHidden();
    await right(inList(page, TURN.title)).click();
    await expect(said(page)).toContainText("You said that it is right");
    await expect(inList(page, TURN.title)).toHaveCount(0);
    await expect(inList(page, SHAKE.title).getByText(SHAKE.expect), "the next one is open").toBeVisible();
    await press(said(page), "Undo");
    await expect(inList(page, TURN.title)).toBeVisible();

    await follow(centre(page), /On any device/);
    await wrong(inList(page, PRINT.title)).click();
    await field(inList(page, PRINT.title)).fill("Two sheets.");
    await press(inList(page, PRINT.title), "Send");
    await expect(said(page)).toContainText(`${key} is given back`);
    await expect(centre(page)).toContainText("There is nothing for you to try.");
  });

  it("does not answer the next one with the second tap of two", async () => {
    await handed("Slip", "SLI", [TURN, SHAKE]);
    const page = await open("/p/Slip/try", mika, PHONE);
    await page.clock.pauseAt(Date.now() + 1000);
    const { x, y } = await place(right(inList(page, TURN.title)));
    const sent: string[] = [];
    page.on("request", (request) => request.method() === "POST" && sent.push(request.url()));
    await page.mouse.click(x, y);
    await expect(inList(page, TURN.title)).toHaveCount(0);
    await page.mouse.click(x, y);
    await page.clock.runFor(2000);
    expect(sent).toHaveLength(1);
    await page.mouse.click(x, y);
    await expect(centre(page)).toContainText("There is nothing for you to try.");
  });

  it("is told when there are other things to try by then", async () => {
    mayLog(/404/);
    const key = await handed("Lock", "LOC", [TURN]);
    const page = await open("/p/Lock/try", mika);
    await expect(places(page).getByRole("link", { name: /To try/ })).toContainText("1");
    await changed(key, { tries: [PRINT] });
    await right(inList(page, TURN.title)).click();
    await expect(said(page)).toContainText(`${key} has other things to try now.`);
  });
});
