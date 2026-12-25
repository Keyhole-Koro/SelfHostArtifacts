/** Settings: the people and computers of the site, the members of a project, and one's own account. */
import { beforeAll, describe, it } from "@artifact/testing";
import { signedFetch, signedJson } from "../test/support/helpers.ts";
import { expect, inside, mayLog, open, PHONE } from "./browser.ts";
import { agent, asksToPublish, elsewhere, issue, type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

describe("the settings of the site", () => {
  it("take somebody off, who is then signed out", async () => {
    const noa = await person("Noa");
    const hers = await open("/", noa);
    const page = await open("/settings", mika);
    await page.getByRole("listitem").filter({ hasText: /^Noa/ }).getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: /^Noa/ })).toHaveCount(0);
    await hers.reload();
    await expect(hers.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();
  });

  it("bring a deleted page back", async () => {
    const boat = await published("Boat", "Red.");
    await signedFetch(await agent(), "DELETE", boat.replace("/a/", "/api/v1/artifacts/"));
    const page = await open("/settings", mika);
    const deleted = page.getByRole("listitem").filter({ hasText: "Boat" });
    await deleted.getByRole("button", { name: "Restore" }).click();
    await expect(deleted).toHaveCount(0);
    await page.goto(boat);
    await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
  });

  it("hold the instructions for agents about how pages look", async () => {
    const page = await open("/settings", mika);
    await expect(page.getByText(/^None yet: agents follow/)).toBeVisible();
    await page.getByRole("button", { name: "Write instructions for every page" }).click();
    await inside(page, "Editor").locator("[contenteditable]:visible").fill("Use calm colours.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(inside(page, "Design instructions").getByText("Use calm colours.")).toBeVisible();
    await page.goto("/settings");
    await expect(page.getByRole("link", { name: "Design instructions" })).toBeVisible();
  });

  it("let a new computer publish until it is taken off", async () => {
    const page = await open(await asksToPublish("studio"), mika);
    await expect(page.getByRole("main")).toContainText("studio");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByRole("heading", { name: "studio is connected" })).toBeVisible();
    await page.goto("/settings");
    const studio = page.getByRole("listitem").filter({ hasText: /^studio/ });
    await studio.getByRole("button", { name: "Revoke" }).click();
    await expect(studio).toHaveCount(0);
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
    await page.goto("/settings");
    await page.getByRole("button", { name: "Remove access" }).click();
    await expect(page.getByText("No artifact talks to other hosts.")).toBeVisible();
    await page.goto(weather);
    await expect(inside(page, "Weather").getByText("No idea")).toBeVisible();
  });
});

describe("the settings of a project", () => {
  it("say what it is about and who may see it", async () => {
    const noa = await person("Noa");
    const plan = await published("Plan", "Sail on Monday.", { project: "Harbor" });
    const page = await open("/?project=Harbor", mika);
    await page.getByRole("link", { name: /Settings$/ }).click();
    const about = page.getByRole("textbox", { name: "What this project is about" });
    await about.fill("Everything about the boats.");
    await page.getByRole("radio", { name: /^Members only/ }).check();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Only you and these people see this project's pages.")).toBeVisible();
    await expect(about).toHaveValue("Everything about the boats.");
    await page.getByRole("combobox", { name: "Person" }).selectOption("Noa");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Noa" })).toBeVisible();
    const hers = await open(plan, noa);
    await expect(inside(hers, "Plan").getByText("Sail on Monday.")).toBeVisible();
    await expect(hers.getByRole("link", { name: "Edit" })).toHaveCount(0);

    await page.getByRole("button", { name: "Make editor" }).click();
    await expect(page.getByRole("button", { name: "Make viewer" })).toBeVisible();
    await hers.reload();
    await expect(hers.getByRole("link", { name: "Edit" })).toBeVisible();
    await page.getByRole("listitem").filter({ hasText: "Noa" }).getByRole("button", { name: "Remove" }).click();
    await expect(page.getByText("No members yet.")).toBeVisible();
    await hers.goto("/");
    await expect(hers.getByRole("main")).not.toContainText("Harbor");
  });
});

describe("one's own account", () => {
  it("changes the name, and signs other browsers out", async () => {
    const ria = await person("Ria");
    const page = await open("/account", ria);
    const phone = await open("/", await elsewhere(ria), PHONE);
    await page.getByRole("textbox", { name: "Name" }).fill("Maria");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("banner").getByText("Maria")).toBeVisible();
    await page.getByRole("button", { name: "Sign out other browsers" }).click();
    await expect(page).toHaveURL(/#sessions$/);
    await phone.reload();
    await expect(phone.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
  });
});

describe("the settings of the issues", () => {
  it("add a milestone, which issues then lead to", async () => {
    const key = await issue("Mend the sail");
    const page = await open("/issues/settings", mika);
    await page.getByRole("textbox", { name: "A new milestone" }).fill("Summer trip");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Summer trip" })).toBeVisible();
    await page.goto(`/issues/${key}`);
    await page.getByRole("combobox", { name: "Milestone" }).selectOption("Summer trip");
    await expect(page.getByText(/^Mika .* Summer trip/)).toBeVisible();
    await page.goto("/issues/settings");
    const trip = page.getByRole("listitem").filter({ hasText: "Summer trip" });
    await expect(trip).toContainText("0 of 1 done");
    await trip.getByRole("button", { name: "Close" }).click();
    await expect(trip.getByText("closed")).toBeVisible();
    page.once("dialog", (question) => question.accept());
    await trip.getByRole("button", { name: "Delete" }).click();
    await expect(trip).toHaveCount(0);
  });

  it("connect a repository on GitHub, also when an agent asks for it", async () => {
    await issue("Mend the sail");
    const page = await open("/issues/settings", mika);
    const row = (repository: string) => page.getByRole("listitem").filter({ hasText: repository });
    await page.getByRole("textbox", { name: "The repository, or whose repositories" }).fill("harbor/boat");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(row("harbor/boat").getByText(/\/hooks\/github\//)).toBeVisible();
    page.once("dialog", (question) => question.accept());
    await row("harbor/boat").getByRole("button", { name: "Remove" }).click();
    await expect(row("harbor/boat")).toHaveCount(0);

    await signedJson(await agent(), "POST", "/api/v1/issues/hooks", { source: "harbor/anchor", project: "Harbor" });
    await page.reload();
    await row("harbor/anchor").getByRole("button", { name: "Connect" }).click();
    await expect(row("harbor/anchor")).toContainText("Not heard from yet");
  });
});
