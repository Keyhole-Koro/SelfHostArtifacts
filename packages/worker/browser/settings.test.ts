/** Settings: the people and computers of the site, what a project is, and one's own account. */
import { afterEach, beforeAll, describe, it, mock } from "@rolltop/testing";
import type { Page } from "playwright";
import { signedFetch, signedJson } from "../test/support/helpers.ts";
import { comeBack, expect, inside, mayLog, open, PHONE } from "./browser.ts";
import { textOf } from "./page.ts";
import { right } from "./project.ts";
import { agent, asksToPublish, elsewhere, issue, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

afterEach(() => mock.timers.reset());

const line = (page: Page, about: string | RegExp) => page.getByRole("listitem").filter({ hasText: about });
/** The line at the lower edge that says what was done. */
const said = (page: Page) => page.getByRole("status");
/** Presses what opens a card beside a line, and then the button of that card. */
async function sure(page: Page, does: string, to: string): Promise<void> {
  await page.locator("summary", { hasText: `${does} ${to}`.trim() }).click();
  await page.getByRole("button", { name: does, exact: true }).click();
}

describe("the settings of the site", () => {
  it("have a list of their parts, which is a screen of its own on a phone", async () => {
    const page = await open("/", mika, PHONE);
    await page.getByRole("navigation", { name: "Main places" }).getByRole("link", { name: "Settings" }).click();
    const parts = page.getByRole("navigation", { name: "Settings" });
    await expect(parts.getByRole("link", { name: "Account" })).toBeVisible();
    await expect(page.getByRole("main")).toBeHidden();
    await parts.getByRole("link", { name: "People" }).click();
    await expect(page.getByRole("heading", { name: "People" })).toBeVisible();
    await expect(parts).toBeHidden();
    await page.getByRole("banner").getByRole("link", { name: "Settings" }).click();
    await expect(parts).toBeVisible();
  });

  it("take somebody off, who is then signed out", async () => {
    const noa = await person("Noa");
    const hers = await open("/", noa);
    const page = await open("/settings/people", mika);
    await line(page, /^Noa/).getByText("Remove Noa").click();
    await expect(page.getByText("Noa cannot open this site any more")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Noa cannot open this site any more")).toBeHidden();
    await sure(page, "Remove", "Noa");
    await expect(said(page)).toHaveText("Noa was removed");
    await expect(line(page, /^Noa/)).toHaveCount(0);
    await hers.reload();
    await expect(hers.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();
  });

  it("make an invite, whose link is there to be copied", async () => {
    const page = await open("/settings/people", mika);
    await page.getByRole("button", { name: "Create an invite link" }).click();
    await expect(page.getByRole("heading", { name: "Invite link" })).toBeVisible();
    const link = await page.getByText(/\/invite\//).textContent();
    // The one thing to do with it is to take it along: Enter copies.
    await expect(page.getByRole("button", { name: "Copy" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Copied" })).toBeFocused();
    await page.getByRole("link", { name: "Back to the people" }).click();
    await expect(line(page, "Invite link")).toContainText("Not used yet");
    // A second one is cancelled alone, by the button in its line: the first one still works.
    await page.getByRole("button", { name: "Create an invite link" }).click();
    await page.getByRole("link", { name: "Back to the people" }).click();
    await expect(line(page, "Invite link")).toHaveCount(2);
    await line(page, "Invite link").last().locator("summary").click();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(said(page)).toHaveText("The link does not work any more");
    await expect(line(page, "Invite link")).toHaveCount(1);
    const robin = await open(new URL(link!).pathname);
    await expect(robin.getByRole("textbox", { name: "Your name" })).toBeVisible();
    await sure(page, "Cancel", "");
    await expect(line(page, "Invite link")).toHaveCount(0);
  });

  it("show a new invite link again when its screen is loaded anew, or come back to", async () => {
    const page = await open("/settings/people", mika);
    await page.getByRole("button", { name: "Create an invite link" }).click();
    const shown = page.getByText(/\/invite\//);
    const link = await shown.textContent();
    // A phone does this by itself when one comes back from another app.
    await page.reload();
    await expect(shown).toHaveText(link!);
    await page.goBack();
    await expect(line(page, "Invite link")).toContainText("Not used yet");
    await page.goForward();
    await expect(shown).toHaveText(link!);
    // Another browser of the owner has the address, and not the link.
    const other = await open(new URL(page.url()).pathname, await elsewhere(mika));
    await expect(other.getByText(/^This link cannot be shown any more/)).toBeVisible();
    await expect(other.getByText(/\/invite\//)).toHaveCount(0);
    // When it is cancelled, its screen says so, and makes the next one.
    await page.getByRole("link", { name: "Back to the people" }).click();
    await sure(page, "Cancel", "");
    await expect(said(page)).toHaveText("The link does not work any more");
    await page.goBack();
    await expect(page.getByText(/^This link cannot be shown any more/)).toBeVisible();
    await page.getByRole("button", { name: "Create an invite link" }).click();
    await expect(shown).not.toHaveText(link!);
  });

  it("bring a deleted page back", async () => {
    const boat = await published("Boat", "Red.");
    await signedFetch(await agent(), "DELETE", boat.replace("/a/", "/api/v1/artifacts/"));
    const page = await open("/settings/trash", mika);
    await line(page, "Boat").getByRole("button", { name: "Bring back Boat" }).click();
    await expect(line(page, "Boat")).toHaveCount(0);
    await said(page).getByRole("link", { name: "Open" }).click();
    await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
  });

  it("hold the instructions for agents about how pages look", async () => {
    const page = await open("/settings/design", mika);
    await expect(page.getByText(/^Nothing written yet: agents go by/)).toBeVisible();
    await page.getByRole("button", { name: "Write instructions for every page" }).click();
    await textOf(page).fill("Use calm colours.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(inside(page, "Design instructions").getByText("Use calm colours.")).toBeVisible();
    await page.goto("/settings/design");
    await expect(line(page, "Design instructions")).toContainText("Every page");
  });

  it("let a new computer publish until it is taken off", async () => {
    const page = await open(await asksToPublish("studio"), mika);
    await expect(page.getByRole("main")).toContainText("studio");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByRole("heading", { name: "studio is connected" })).toBeVisible();
    await page.goto("/settings/devices");
    await sure(page, "Remove", "studio");
    await expect(line(page, /^studio/)).toHaveCount(0);
  });

  it("take away from a page that it may ask another host", async () => {
    mayLog(/Content Security Policy|weather\.example/);
    const script = `fetch("https://weather.example").then(() => "Sunny", () => "No idea").then((x) => document.body.append(x))`;
    const today = `<p>Today:</p><script>${script}</script>`;
    const weather = await published("Weather", today, { allow_connect: ["weather.example"] });
    const page = await open("about:blank", mika);
    const headers = { "access-control-allow-origin": "*" };
    await page.route("https://weather.example/", (route) => route.fulfill({ headers }));
    await page.goto(weather);
    await expect(inside(page, "Weather").getByText("Sunny")).toBeVisible();
    await page.goto("/settings/external");
    await sure(page, "Stop it", "Weather");
    await expect(page.getByText("No page talks to other sites.")).toBeVisible();
    await page.goto(weather);
    await expect(inside(page, "Weather").getByText("No idea")).toBeVisible();
  });
});

describe("the settings of a project", () => {
  it("say what it is about and who may see it", async () => {
    const noa = await person("Noa");
    const plan = await published("Plan", "Sail on Monday.", { project: "Harbor" });
    const page = await open("/settings", mika);
    await page.getByRole("navigation", { name: "Projects" }).last().getByRole("link", { name: "Harbor" }).click();
    const about = page.getByRole("textbox", { name: "What it is about" });
    const save = (field: string) =>
      page
        .locator("form")
        .filter({ has: page.locator(field) })
        .getByRole("button");
    await about.fill("Everything about the boats.");
    await save("textarea").click();
    await expect(said(page)).toHaveText("Saved");
    await page.getByRole("radio", { name: /^Members only/ }).check();
    await save("[type=radio]").click();
    await expect(said(page)).toHaveText("Only its members see it now");
    await expect(page.getByText(/^Besides you, only these people see it/)).toBeVisible();
    await expect(about).toHaveValue("Everything about the boats.");
    await page.getByRole("combobox", { name: "Who" }).selectOption("Noa");
    await page.getByRole("button", { name: "Add" }).first().click();
    await expect(line(page, /^Noa/)).toBeVisible();
    const hers = await open(plan, noa);
    await expect(inside(hers, "Plan").getByText("Sail on Monday.")).toBeVisible();
    await expect(hers.getByRole("link", { name: "Edit" })).toHaveCount(0);

    await page.getByText("Change Noa").click();
    await page.getByRole("button", { name: "Let them edit" }).click();
    await expect(line(page, /^Noa/)).toContainText("Reads and edits");
    await hers.reload();
    await expect(hers.getByRole("link", { name: "Edit" })).toBeVisible();
    await page.getByText("Change Noa").click();
    await page.getByRole("button", { name: "Remove from the members" }).click();
    await expect(page.getByText("No members yet.")).toBeVisible();
    await hers.goto("/");
    await expect(hers.getByRole("main")).not.toContainText("Harbor");
  });

  it("add a milestone, which issues then lead to", async () => {
    const key = await issue("Mend the sail");
    const page = await open("/p/Harbor", mika);
    await page.getByRole("link", { name: "Change this screen" }).click();
    await page.getByRole("link", { name: /other settings$/ }).click();
    const milestones = page.locator("#milestones");
    await milestones.getByRole("textbox", { name: "Name" }).fill("Summer trip");
    await milestones.getByRole("button", { name: "Add" }).click();
    await expect(line(page, /^Summer trip/)).toBeVisible();
    await page.goto(`/issues/${key}`);
    await right(page)
      .getByLabel(/^Milestone: /)
      .click();
    await right(page).getByRole("button", { name: "Summer trip" }).click();
    await expect(page.getByText(/You put it in .Summer trip/)).toBeVisible();
    await page.goto("/projects/Harbor");
    const trip = line(page, /^Summer trip/);
    await expect(trip).toContainText("0 of 1 done");
    await page.getByText("Change Summer trip").click();
    await trip.getByRole("button", { name: "Close it" }).click();
    await expect(trip.getByText("Closed")).toBeVisible();
    await page.getByText("Change Summer trip").click();
    await trip.getByRole("button", { name: "Delete" }).click();
    await expect(trip).toHaveCount(0);
  });

  it("add one milestone after the other, the caret in the name each time", async () => {
    await issue("Mend the sail");
    const page = await open("/projects/Harbor", mika);
    const milestones = page.locator("#milestones");
    const name = milestones.getByRole("textbox", { name: "Name" });
    await name.click();
    for (const trip of ["Summer trip", "Winter trip", "Spring trip"]) {
      await page.keyboard.type(trip);
      await page.keyboard.press("Enter");
      await expect(line(page, new RegExp(`^${trip}`))).toBeVisible();
      await expect(name).toBeFocused();
      await expect(name).toHaveValue("");
    }
    // Whoever presses the button goes on in the name as well, and the day of the one before is not that of the next.
    await name.fill("Autumn trip");
    await milestones.getByRole("textbox", { name: "Due" }).last().fill("2031-10-01");
    await milestones.getByRole("button", { name: "Add" }).click();
    await expect(line(page, /^Autumn trip/)).toBeVisible();
    await expect(name).toBeFocused();
    await expect(milestones.getByRole("textbox", { name: "Due" }).last()).toHaveValue("");
  });

  it("add one member after the other without looking for the form again", async () => {
    await Promise.all([person("Noa"), person("Rin"), person("Mio")]);
    await published("Plan", "Sail on Monday.", { project: "Harbor" });
    const page = await open("/projects/Harbor", mika);
    const who = page.getByRole("combobox", { name: "Who" });
    await who.selectOption("Rin");
    await page.locator("#members").getByRole("button", { name: "Add" }).click();
    await expect(line(page, /^Rin/)).toBeVisible();
    await expect(who).toBeFocused();
    // The next one with the keys alone: the role, the button.
    for (const key of ["Tab", "Tab", "Enter"]) await page.keyboard.press(key);
    await expect(page.locator("#members").getByRole("listitem")).toHaveCount(2);
    await expect(who).toBeFocused();
  });

  it("connect a repository on GitHub, also when an agent asks for it", async () => {
    await issue("Mend the sail");
    const page = await open("/projects/Harbor", mika);
    await page.getByRole("textbox", { name: "Repository" }).fill("harbor/boat");
    await page.locator("#github").getByRole("button", { name: "Connect" }).click();
    await expect(line(page, /^harbor\/boat/).getByText(/\/hooks\/github\//)).toBeVisible();
    await sure(page, "Disconnect", "harbor/boat");
    await expect(line(page, /^harbor\/boat/)).toHaveCount(0);

    await signedJson(await agent(), "POST", "/api/v1/issues/hooks", { source: "harbor/anchor", project: "Harbor" });
    await page.reload();
    await line(page, /^harbor\/anchor/)
      .getByRole("button", { name: "Connect" })
      .click();
    await expect(line(page, /^harbor\/anchor/)).toContainText("Nothing heard from GitHub yet");

    const rule = { run_name: "alert {id} | {title}", question: "What now?", choices: ["Mend it", "Wait"] };
    const wanted = { project: "Harbor", source: "harbor/anchor", workflow: "alerts.yml", ...rule };
    await signedJson(await agent(), "POST", "/api/v1/issues/runs", wanted);
    await page.reload();
    const runs = line(page, /^\.github\/workflows\/alerts\.yml/);
    await expect(runs).toContainText("“What now?” (Mend it / Wait)");
    await runs.getByRole("button", { name: "Allow" }).click();
    await expect(said(page)).toHaveText("Runs of .github/workflows/alerts.yml make issues now");
    await sure(page, "Stop", ".github/workflows/alerts.yml");
    await expect(said(page)).toHaveText("Its runs make no more issues");
    await expect(runs).toHaveCount(0);
  });
});

describe("one's own account", () => {
  it("shows the code for a phone again when its screen is loaded anew, and another one when that is over", async () => {
    const page = await open("/account", mika);
    await page.getByRole("button", { name: "Show the QR code" }).click();
    const code = page.getByRole("img", { name: "QR code with a link that signs in once" });
    await expect(code).toBeVisible();
    await page.getByText("Show the link instead").click();
    const link = await page.getByText(/\/auth\/link\//).textContent();
    await page.reload();
    await expect(code).toBeVisible();
    await page.getByText("Show the link instead").click();
    await expect(page.getByText(/\/auth\/link\//)).toHaveText(link!);
    await page.goBack();
    await expect(page.getByRole("button", { name: "Show the QR code" })).toBeVisible();
    await page.goForward();
    await expect(code).toBeVisible();
    // A phone reads it, and is signed in.
    const phone = await open(new URL(link!).pathname, undefined, PHONE);
    await expect(phone.getByRole("heading", { name: "Passkeys" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "This code does not work any more" })).toBeVisible();
    await expect(code).toHaveCount(0);
    await page.getByRole("button", { name: "Show a new QR code" }).click();
    await expect(code).toBeVisible();
    await page.getByRole("link", { name: "Back to the account" }).click();
    await expect(page.getByRole("button", { name: "Show the QR code" })).toBeVisible();
  });

  it("says by itself that the code for a phone is over: once a phone has read it, and when its time is up", async () => {
    const page = await open("/account", mika);
    await page.getByRole("button", { name: "Show the QR code" }).click();
    const code = page.getByRole("img", { name: "QR code with a link that signs in once" });
    const over = page.getByRole("heading", { name: "This code does not work any more" });
    await page.getByText("Show the link instead").click();
    const link = await page.getByText(/\/auth\/link\//).textContent();
    const phone = await open(new URL(link!).pathname, undefined, PHONE);
    await expect(phone.getByRole("heading", { name: "Passkeys" })).toBeVisible();
    await comeBack(page); // the person looks up from the phone
    await expect(over).toBeVisible();
    await expect(code).toHaveCount(0);

    await page.clock.install(); // before the screen is there that asks twice a minute
    await page.getByRole("button", { name: "Show a new QR code" }).click();
    await expect(code).toBeVisible();
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 121_000 }); // for the site, which runs in this process
    await page.clock.fastForward(31_000);
    await expect(over).toBeVisible();
    await expect(page).toHaveURL(/\/account\/phone-link\//);
  });

  it("changes the name, and signs other browsers out", async () => {
    const ria = await person("Ria");
    const page = await open("/account", ria);
    const phone = await open("/", await elsewhere(ria), PHONE);
    await page.getByRole("textbox", { name: "Name" }).fill("Maria");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(said(page)).toHaveText("Name saved");
    await line(page, "1 other browser").getByRole("button", { name: "Sign out there" }).click();
    await expect(line(page, "other browser")).toHaveCount(0);
    await phone.reload();
    await expect(phone.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Maria");
  });
});
