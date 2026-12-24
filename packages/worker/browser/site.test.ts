/** That a browser gets the site as it is meant: its cookies, its pages, and what an agent wrote kept apart from it. */
import { describe, expect, it } from "@artifact/testing";
import { ORIGIN, createDevice, publish, sessionCookie } from "../test/support/helpers.ts";
import { useBrowser } from "./browser.ts";

const { open } = useBrowser();

describe("the site in a browser", () => {
  it("signs in with its own cookie, and out again", async () => {
    const page = await open("/auth/login?next=/account");
    expect(page.url()).toBe(`${ORIGIN}/account`);
    const [cookie] = await page.context().cookies();
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/" });
    await page.goto("/settings");
    expect(page.url()).toBe(`${ORIGIN}/settings`);
    await page.context().clearCookies();
    const response = await page.request.get("/settings", { maxRedirects: 0 });
    expect(response.status()).toBe(302);
  });

  it("opens as the person that a test chooses", async () => {
    const viewer = await open("/account", await sessionCookie("viewer"));
    expect(await viewer.title()).toContain("Account");
    expect((await viewer.goto("/settings"))!.status()).toBe(403);
    expect((await (await open("/account", await sessionCookie("root"))).goto("/settings"))!.status()).toBe(200);
  });

  it("shows a page in a frame that can run scripts, but does not reach the site", async () => {
    const script = `
      document.querySelector("h1").textContent = "Drawn by a script, from " + origin;
      fetch("${ORIGIN}/api/v1/artifacts").then(() => "reached it", () => "was kept out").then((how) => (document.querySelector("p").textContent = how));`;
    const { body } = await publish(await createDevice(), {
      "index.html": `<!doctype html><h1></h1><p></p><script src="draw.js"></script>`,
      "draw.js": script,
    });
    const page = await open(`/a/${body.id}`, await sessionCookie("root"));
    const frame = page.frameLocator("#frame");
    await frame.locator("p:not(:empty)").waitFor();
    expect(await frame.locator("h1").textContent()).toBe("Drawn by a script, from null");
    expect(await frame.locator("p").textContent()).toBe("was kept out");
  });
});
