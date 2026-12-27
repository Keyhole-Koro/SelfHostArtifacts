/** Filling in a page where it is read: its fields and ticks are saved by themselves, whoever else fills it in too. */
import { beforeAll, describe, it } from "@rolltop/testing";
import { expect, hold, inside, mayLog, open, signIn } from "./browser.ts";
import { strip } from "./page.ts";
import { left, said } from "./project.ts";
import { elsewhere, type Person, person, published, stored } from "./seed.ts";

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

  it("has a box to tick for a task that has no words yet, and not the letters of one", async () => {
    const address = await published("Notes", "Things to do:\n\n- [ ] Oil\n- [ ]\n");
    const page = await open(address, mika);
    const boxes = inside(page, "Notes").getByRole("checkbox");
    await expect(boxes).toHaveCount(2);
    await expect(inside(page, "Notes").getByRole("list")).toHaveText("Oil");
    await boxes.nth(1).check();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await expect.poll(() => stored(address), { timeout: 10_000 }).toBe("Things to do:\n\n- [ ] Oil\n- [x]\n");
  });

  it("goes to the next box with Enter, but not with the one that ends a word", async () => {
    const page = await open(await list(), mika);
    const [bread, salt] = ["Bread", "Salt"].map((name) => inside(page, "Trip").getByRole("textbox", { name }));
    await bread!.fill("Mika");
    await bread!.dispatchEvent("keydown", { key: "Enter", keyCode: 229 });
    await expect(bread!).toBeFocused();
    await bread!.press("Enter");
    await expect(salt!).toBeFocused();
  });

  it("keeps a value whatever is in it, on one line, and its box grows with it", async () => {
    const address = await list();
    const page = await open(address, mika);
    const bread = inside(page, "Trip").getByRole("textbox", { name: "Bread" });
    const low = (await bread.boundingBox())!.height;
    await bread.fill("a|b } c\\d `e` {{field}}");
    await bread.press("Home");
    await bread.evaluate(() => document.execCommand("insertText", false, "two\r\nlines ")); // as a paste does
    await expect(bread).toHaveValue("two lines a|b } c\\d `e` {{field}}");
    await bread.press("X"); // the caret is where the paste has ended
    await expect(bread).toHaveValue("two lines Xa|b } c\\d `e` {{field}}");
    await bread.press("End");
    await bread.pressSequentially(" and so on".repeat(20));
    expect((await bread.boundingBox())!.height).toBeGreaterThan(low);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    const value = await bread.inputValue();
    await page.reload();
    await expect(bread).toHaveValue(value);
    await expect(inside(page, "Trip").getByRole("textbox", { name: "Salt" })).toHaveValue("");
  });

  it("is possible in a sentence, too, where the box is as wide as what is in it", async () => {
    const page = await open(await published("Trip", "On {{field}} we leave.\n"), mika);
    const day = inside(page, "Trip").getByRole("textbox", { name: "On we leave." });
    const narrow = (await day.boundingBox())!.width;
    await day.fill("the first day after the storm that has no rain");
    await expect.poll(async () => (await day.boundingBox())!.width).toBeGreaterThan(narrow);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  });

  it("changes only what the text of the page has to fill in, whatever else looks like that", async () => {
    const theirs = await published("Theirs", "Theirs: {{field: x}}\n\n- [x] their box\n", { project: "Harbor" });
    // What our script writes in place of a field and beside a box, as far as a text can know it.
    const forged = "\ue0000\ue001 &#xe000;0&#xe001; \ue0021\ue003";
    const words = `Name: {{field}}

- [ ] pay the bill
- [ ] water the plants

${forged} <input type="checkbox" data-fill="1" title="Forged"> <span class="fill" data-fill="0">mine</span>

{{include ${theirs}}}
`;
    const address = await published("Tasks", words, { project: "Harbor" });
    const page = await open(address, mika);
    const tasks = inside(page, "Tasks");
    const box = (item: string) => tasks.getByRole("listitem").filter({ hasText: item }).getByRole("checkbox");
    await expect(tasks.getByRole("textbox")).toHaveCount(1);
    await expect(box("their box")).toBeDisabled();
    await expect(tasks.getByText("Theirs: x")).toBeVisible();
    await tasks.getByTitle("Forged").check();
    await box("water the plants").check();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await expect(box("pay the bill")).not.toBeChecked();
    expect(await stored(address)).toBe(words.replace("[ ] water", "[x] water"));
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
      Object.defineProperty(document, "hidden", { value: true });
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    });
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  });

  it("puts together what two people fill in at once, in rows that are neighbours too", async () => {
    const address = await list();
    const [hers, his] = [await open(address, mika), await open(address, noa)];
    await inside(hers, "Trip").getByRole("textbox", { name: "Salt" }).fill("Mika");
    await expect(hers.getByText("Saved", { exact: true })).toBeVisible();
    await inside(his, "Trip").getByRole("textbox", { name: "Bread" }).fill("Noa");
    await inside(his, "Trip").getByRole("listitem").filter({ hasText: "Lamp" }).getByRole("checkbox").check();
    await expect(his.getByText("Saved, together with what others have changed")).toBeVisible();
    await expect(inside(his, "Trip").getByRole("textbox", { name: "Salt" })).toHaveValue("Mika");
    // She goes on in her row, on the page as she opened it, and gets what he has filled in.
    await inside(hers, "Trip").getByRole("textbox", { name: "Salt" }).pressSequentially(" too");
    await expect(hers.getByText("Saved, together with what others have changed")).toBeVisible();
    await expect(inside(hers, "Trip").getByRole("textbox", { name: "Bread" })).toHaveValue("Noa");
    await expect(inside(hers, "Trip").getByRole("textbox", { name: "Salt" })).toHaveValue("Mika too");
    expect(await stored(address)).toContain(
      "| Bread | {{field: Noa}} |\n| Salt | {{field: Mika too}} |\n\n- [ ] Rope\n- [x] Lamp",
    );
  });

  it("asks nothing of whoever writes on in a field while their own save of it is on its way", async () => {
    const address = await list();
    const page = await open(address, mika);
    const bread = inside(page, "Trip").getByRole("textbox", { name: "Bread" });
    const goOn = await hold(page, /\/edit$/);
    const isSent = page.waitForRequest(/\/edit$/);
    await bread.pressSequentially("Mi");
    await isSent;
    await bread.pressSequentially("ka");
    goOn();
    await expect.poll(() => stored(address)).toContain("| Bread | {{field: Mika}} |");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await expect(strip(page)).not.toContainText("Which one stays?");
    await expect(bread).toHaveValue("Mika");
    await expect(bread).not.toHaveClass(/clash/);
  });

  it("saves what was written on while a save was on its way, for whoever has left, with what others filled in", async () => {
    await published("Charts", "The depths.");
    const address = await list();
    const [hers, his] = [await open(address, mika), await open(address, noa)];
    const bread = inside(his, "Trip").getByRole("textbox", { name: "Bread" });
    const goOn = await hold(his, /\/edit$/);
    const isSent = his.waitForRequest(/\/edit$/);
    await bread.pressSequentially("No");
    await isSent;
    await inside(hers, "Trip").getByRole("textbox", { name: "Salt" }).fill("Rock salt");
    await expect.poll(() => stored(address)).toContain("| Salt | {{field: Rock salt}} |");
    await bread.pressSequentially("a");
    await left(his).getByRole("link", { name: "Charts", exact: true }).click();
    await expect(inside(his, "Charts").getByText("The depths.")).toBeVisible();
    goOn();
    await expect.poll(() => stored(address)).toContain("| Bread | {{field: Noa}} |\n| Salt | {{field: Rock salt}} |");
    await expect(said(his)).toBeHidden();
  });

  it("asks which one stays when two have filled in the same field, and loses nothing meanwhile", async () => {
    mayLog(/409/);
    const address = await list();
    const [hers, his] = [await open(address, mika), await open(address, noa)];
    const bread = inside(his, "Trip").getByRole("textbox", { name: "Bread" });
    await inside(hers, "Trip").getByRole("textbox", { name: "Bread" }).fill("Mika");
    await expect(hers.getByText("Saved", { exact: true })).toBeVisible();
    await bread.fill("Noa");
    const asks = "Not saved yet: Mika filled in “Bread” at the same time, with “Mika”. Which one stays?";
    await expect(strip(his)).toContainText(asks);
    await expect(bread).toHaveValue("Noa");
    await expect(bread).toHaveClass(/clash/);
    // What he fills in elsewhere is saved as ever, and nothing is saved over hers before he has said so.
    await inside(his, "Trip").getByRole("textbox", { name: "Salt" }).fill("Sea salt");
    await expect.poll(() => stored(address)).toContain("| Bread | {{field: Mika}} |\n| Salt | {{field: Sea salt}} |");
    await expect(strip(his)).toContainText(asks);
    await expect(bread).toHaveValue("Noa");
    await strip(his).getByRole("button", { name: "Keep mine" }).click();
    await expect(his.getByText("Saved", { exact: true })).toBeVisible();
    await expect(bread).not.toHaveClass(/clash/);
    expect(await stored(address)).toContain("| Bread | {{field: Noa}} |\n| Salt | {{field: Sea salt}} |");

    // The other way round, she takes his.
    await inside(hers, "Trip").getByRole("textbox", { name: "Bread" }).fill("Mika and Rin");
    await expect(strip(hers)).toContainText("Noa filled in “Bread” at the same time, with “Noa”.");
    // What he has filled in elsewhere shows already, and she writes over it knowingly.
    await expect(inside(hers, "Trip").getByRole("textbox", { name: "Salt" })).toHaveValue("Sea salt");
    await inside(hers, "Trip").getByRole("textbox", { name: "Salt" }).fill("Rock salt");
    await strip(hers).getByRole("button", { name: "Take Noa’s" }).click();
    await expect(inside(hers, "Trip").getByRole("textbox", { name: "Bread" })).toHaveValue("Noa");
    await expect(hers.getByText("Saved", { exact: true })).toBeVisible();
    expect(await stored(address)).toContain("| Bread | {{field: Noa}} |\n| Salt | {{field: Rock salt}} |");

    // Whoever takes the other one's and has nothing else to save is told that, too.
    await inside(hers, "Trip").getByRole("textbox", { name: "Bread" }).fill("Mika again");
    await expect.poll(() => stored(address)).toContain("{{field: Mika again}}");
    await bread.fill("Noa again");
    await strip(his).getByRole("button", { name: "Take Mika’s" }).click();
    await expect(strip(his)).toHaveText("It stays as Mika filled it in.");
    await expect(bread).toHaveValue("Mika again");
    await expect(bread).not.toHaveClass(/clash/);
  });

  it("tells whoever leaves without saying which one stays what is not saved, to take along", async () => {
    mayLog(/409/);
    await published("Tides", "High at noon.");
    const address = await list();
    const [hers, his] = [await open(address, mika), await open(address, noa)];
    await inside(hers, "Trip").getByRole("textbox", { name: "Salt" }).fill("Rock salt");
    await expect(hers.getByText("Saved", { exact: true })).toBeVisible();
    await inside(his, "Trip").getByRole("textbox", { name: "Salt" }).fill("Sea salt");
    await inside(his, "Trip").getByRole("textbox", { name: "Bread" }).fill("Noa");
    await expect(strip(his)).toContainText("Mika filled in “Salt” at the same time, with “Rock salt”.");
    await left(his).getByRole("link", { name: "Tides", exact: true }).click();
    const told = "What you wrote for “Salt” on “Trip” is not saved: someone else filled in the same at the same time.";
    await expect(said(his)).toContainText(told);
    await expect(said(his).getByRole("button", { name: "Copy the text" })).toHaveAttribute(
      "data-copy",
      "Salt: Sea salt",
    );
    expect(await stored(address)).toContain("| Bread | {{field: Noa}} |\n| Salt | {{field: Rock salt}} |");
  });

  it("names a field by the words around it, never by what is in it, and one without words not at all", async () => {
    mayLog(/409/);
    await published("Swell", "Long, from the west.");
    const address = await published("Log", "{{field: Calm}}\n\nWind: {{field: North}} and sea: {{field: Flat}}\n");
    const [hers, his] = [await open(address, mika), await open(address, noa)];
    const boxes = (page: typeof hers) => inside(page, "Log").getByRole("textbox");
    await expect(boxes(his)).toHaveCount(3);
    expect(await boxes(his).evaluateAll((all) => all.map((box) => box.ariaLabel))).toEqual([
      "Fill in",
      "Wind: and sea:",
      "Wind: and sea:",
    ]);
    await boxes(hers).first().fill("Mika");
    await expect(hers.getByText("Saved", { exact: true })).toBeVisible();
    await boxes(his).first().fill("Noa");
    await expect(strip(his)).toContainText(
      "Not saved yet: Mika filled in the same field at the same time, with “Mika”. Which one stays?",
    );
    await left(his).getByRole("link", { name: "Swell", exact: true }).click();
    await expect(said(his)).toContainText(
      "What you wrote in a field on “Log” is not saved: someone else filled in the same at the same time.",
    );
    await expect(said(his).getByRole("button", { name: "Copy the text" })).toHaveAttribute("data-copy", "Noa");
  });

  it("asks for a reload when somebody else has changed what there is to fill in", async () => {
    const address = await published("Shopping", "- [ ] milk\n- [ ] rice\n- [ ] eggs\n- [ ] salt\n- [ ] tea\n");
    const page = await open(address, mika);
    const eggs = inside(page, "Shopping").getByRole("listitem").filter({ hasText: "eggs" }).getByRole("checkbox");
    await expect(eggs).toBeEnabled();
    const theirs = "- [ ] bread\n- [ ] milk\n- [ ] rice\n- [ ] eggs\n- [ ] salt\n";
    await published("Shopping", theirs, { over: address, base_version: 1 });
    await eggs.check();
    await expect(page.getByText(/^Someone else changed this page while you filled it in/)).toBeVisible();
    expect(await stored(address)).toBe(theirs.replace("[ ] eggs", "[x] eggs"));
    await page.getByRole("button", { name: "Reload" }).click();
    await expect(inside(page, "Shopping").getByRole("listitem")).toHaveCount(5);
    await expect(eggs).toBeChecked();
  });

  it("keeps what was filled in while the site cannot be reached", async () => {
    mayLog(/Failed to load resource/);
    const page = await open(await list(), mika);
    const bread = inside(page, "Trip").getByRole("textbox", { name: "Bread" });
    await expect(bread).toBeVisible();
    await page.context().setOffline(true);
    await bread.fill("Mika");
    await expect(page.getByText("Not saved yet: the site could not be reached.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await page.context().setOffline(false);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  });

  it("keeps what was filled in when the person is signed out, and saves it once they have signed in, here or in another tab", async () => {
    mayLog(/Failed to load resource/);
    const address = await list();
    const page = await open(address, mika);
    const [bread, salt] = ["Bread", "Salt"].map((name) => inside(page, "Trip").getByRole("textbox", { name }));
    await expect(bread!).toBeVisible();
    await page.context().unrouteAll(); // or Playwright would hold back a request that outlives the page and is redirected
    await page.context().clearCookies();
    await bread!.fill("Mio");
    const kept =
      "Not saved: you are signed out. What you filled in is kept on this device, and is saved once you have signed in.";
    await expect(strip(page)).toHaveText(`${kept}Sign inTry again`);
    // What is written afterwards is kept as well: nothing has stopped.
    await salt!.fill("Rin");
    await expect(strip(page)).toHaveText(`${kept}Sign inTry again`);
    // Signing in here leads away from the page, and back to it.
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/auth\/login\?next=/);
    await signIn(page.context(), await elsewhere(mika));
    await page.goto(address);
    await expect(bread!).toHaveValue("Mio");
    await expect(salt!).toHaveValue("Rin");
    await expect(strip(page)).toHaveText("Saved");
    expect(await stored(address)).toContain("| Bread | {{field: Mio}} |\n| Salt | {{field: Rin}} |");
    // It is saved once: the next time that the page is opened, nothing of it is sent again.
    await page.reload();
    await expect(bread!).toHaveValue("Mio");
    await expect(strip(page)).toHaveText("");

    // Whoever signs in in another tab goes on where they are.
    await page.context().clearCookies();
    await bread!.fill("Mio and Noa");
    await expect(strip(page)).toHaveText(`${kept}Sign inTry again`);
    await signIn(page.context(), await elsewhere(mika));
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(strip(page)).toHaveText("Saved");
    await expect.poll(() => stored(address)).toContain("| Bread | {{field: Mio and Noa}} |");
  });

  it("is for who may change the page; others see what was filled in", async () => {
    const address = await published("Prices", "Bread: {{field: 3 coins}}");
    const page = await open(address, await person("Sam"));
    await expect(inside(page, "Prices").getByText("Bread: 3 coins")).toBeVisible();
    await expect(inside(page, "Prices").getByRole("textbox")).toHaveCount(0);
  });
});
