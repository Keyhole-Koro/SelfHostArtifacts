/**
 * Signing in after the site has moved, with a passkey that was made at the address where it was before. Passkeys belong to a
 * host and need https, so this has the site at two made-up names (two-hosts.ts).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "@codesk/testing";
import type { BrowserContext, Page } from "playwright";
import { expect as playwrightExpect } from "playwright/test";
import { createInvite } from "../src/accounts/invites.ts";
import { env } from "../test/support/runtime.ts";
import { published } from "./seed.ts";
import { BEFORE, inChromium, move, NOW, openTwoHosts, stay, type TwoHosts } from "./two-hosts.ts";

const expect = playwrightExpect.configure({ timeout: 20_000 });

let hosts: TwoHosts;
let window: BrowserContext;
let page: Page;

beforeAll(async () => {
  if (!inChromium.skip) hosts = await openTwoHosts();
});
afterAll(() => hosts?.close());
beforeEach(async () => {
  if (inChromium.skip) return;
  hosts.isRelated = true;
  stay();
  await env.DB.prepare("delete from users").run();
  window = await hosts.browser.newContext({ reducedMotion: "reduce" });
  page = await window.newPage();
  const devtools = await window.newCDPSession(page);
  await devtools.send("WebAuthn.enable");
  await devtools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
});
afterEach(() => window?.close());

const button = (name: string) => page.getByRole("button", { name, exact: true });
const heading = (name: string) => page.getByRole("heading", { name });

/** The owner makes a passkey while the site is at its old address. Returns the address of a page there. */
async function joinBefore(): Promise<string> {
  await page.goto(`https://${BEFORE}/invite/${await createInvite(env.DB, "root", null)}`);
  await page.getByRole("textbox", { name: "Your name" }).fill("Mika");
  await button("Create a passkey").click();
  await expect(page).toHaveURL(`https://${BEFORE}/`);
  const tides = await published("Tides", "# Tides\n\nHigh water is at noon.\n\n## Low water");
  // As a passkey from before the site has noted hosts.
  await env.DB.prepare("update passkeys set rp_id = null").run();
  return tides;
}

/** Then it moves, and nobody is signed in any more. */
async function moveWithPasskey(): Promise<string> {
  const tides = await joinBefore();
  await window.clearCookies();
  move();
  return tides;
}

/** For which hosts the screen asks: with its one button first, then with those that stand below. */
const asksFor = () =>
  page
    .locator("form[data-passkey]")
    .evaluateAll((forms) => forms.map((form) => new URLSearchParams(form.dataset.options!.split("?")[1]).get("of")));

async function signOut(): Promise<void> {
  await page.goto(`https://${NOW}/account`);
  await button("Sign out").click();
  await expect(heading("Signed out")).toBeVisible();
}

/** What a browser of its own accord notes of the last passkey, as the site does (accounts/last-passkey.ts). */
const note = (host: string) =>
  window.addCookies([{ name: "__Host-codesk_passkey_of", value: host, url: `https://${NOW}/`, secure: true }]);

describe("a passkey from before the site moved", () => {
  it("signs in at the new address with the one button, until there is a new one", inChromium, async () => {
    const tides = await moveWithPasskey();
    // An old link leads there, and the passkey is asked for in one step.
    await page.goto(`https://${BEFORE}${tides}#low-water`);
    await expect(page).toHaveURL(`https://${NOW}/auth/login?next=${encodeURIComponent(tides)}#low-water`);
    await expect(button("Sign in with a passkey")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`https://${NOW}${tides}#low-water`);

    await page.goto(`https://${NOW}/account`);
    await expect(page.locator("#passkeys")).toContainText(`Made at ${BEFORE}`);
    await button("Add a passkey").click();
    await expect(page.locator("#passkeys li")).toHaveCount(2);
    await signOut();

    // This browser is asked for the new one now.
    await page.goto(`https://${NOW}${tides}`);
    expect(await asksFor()).toEqual([null, BEFORE]);
    await expect(button("Sign in with a passkey")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`https://${NOW}${tides}`);
  });

  it("is used at the old address where the browser cannot, which leads back signed in", inChromium, async () => {
    const tides = await moveWithPasskey();
    // This is what a browser finds that knows nothing of related origins: no word that the two belong together. The
    // request is the browser's own, and no route of the page sees it.
    hosts.isRelated = false;
    await page.goto(`https://${NOW}${tides}#low-water`);
    await button("Sign in with a passkey").click();
    await expect(page).toHaveURL(`https://${BEFORE}/auth/former?next=${encodeURIComponent(tides)}#low-water`);
    await button("Sign in with a passkey").click();
    await expect(page).toHaveURL(`https://${NOW}${tides}#low-water`);
    // Nobody is signed in at the old one.
    expect((await window.cookies(`https://${BEFORE}`)).map(({ name }) => name)).not.toContain(
      "__Host-artifact_session",
    );
  });

  it(
    "is found below when the button has looked at another address, and with the button after that",
    inChromium,
    async () => {
      const tides = await moveWithPasskey();
      await note(NOW);
      await page.goto(`https://${NOW}${tides}#low-water`);
      expect(await asksFor()).toEqual([null, BEFORE]);
      await expect(button(`Use a passkey of ${BEFORE}`)).toBeHidden();
      await button("Sign in with a passkey").click();
      await expect(page.getByRole("alert").filter({ hasText: "No passkey was used." })).toBeVisible();
      // Whoever has only closed what the browser showed presses the same again, and is asked for the same.
      await expect(button("Sign in with a passkey")).toBeFocused();
      await button(`Use a passkey of ${BEFORE}`).click();
      await expect(page).toHaveURL(`https://${NOW}${tides}#low-water`);
      await signOut();

      await page.goto(`https://${NOW}${tides}`);
      expect(await asksFor()).toEqual([BEFORE]); // of which it is, the site has learned meanwhile
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(`https://${NOW}${tides}`);
    },
  );

  it("leads nowhere when nothing answers at the address that it is of, and names the others", inChromium, async () => {
    const tides = await moveWithPasskey();
    env.FORMER_HOSTS = `${BEFORE}, older.example.com`; // of which the browser finds nothing
    await note("older.example.com");
    await page.goto(`https://${NOW}${tides}`);
    await button("Sign in with a passkey").click();
    await expect(page.getByRole("alert").filter({ hasText: "older.example.com" })).toHaveText(
      "This browser uses a passkey of older.example.com only at that address, and it does not answer now. Try again later, or sign in with another passkey.",
    );
    expect(new URL(page.url()).host).toBe(NOW);
    await button(`Use a passkey of ${BEFORE}`).click();
    await expect(page).toHaveURL(`https://${NOW}${tides}`);
  });

  it("can be used at its address when no button finds it, and a way leads back from there", inChromium, async () => {
    const tides = await moveWithPasskey();
    await page.goto(`https://${NOW}${tides}#low-water`);
    await page.getByText("Passkey not found?").click();
    await page.getByRole("link", { name: `Sign in at ${BEFORE}` }).click();
    await expect(page).toHaveURL(`https://${BEFORE}/auth/former?next=${encodeURIComponent(tides)}#low-water`);
    await page.getByText("Passkey not found?").click();
    await page.getByRole("link", { name: `Sign in at ${NOW}` }).click();
    await expect(page).toHaveURL(`https://${NOW}/auth/login?next=${encodeURIComponent(tides)}#low-water`);
  });
});

describe("a tab from before the site moved to another name of the same domain", () => {
  it("downloads a PDF from the new address", inChromium, async () => {
    await joinBefore();
    const file = { "sails.pdf": "%PDF-1.4\n%%EOF\n" };
    const plans = await published("Plans", '<!doctype html><a href="sails.pdf">Sails</a>', { files: file });
    await page.goto(`https://${BEFORE}${plans}`);
    const [session] = (await window.cookies()).filter(({ name }) => name === "__Host-artifact_session");
    move();
    await window.addCookies([{ ...session!, domain: NOW }]);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.evaluate((address) => {
        const link = document.createElement("a");
        [link.href, link.download] = [address, "sails.pdf"];
        link.click();
      }, `${plans}/file?v=1&path=sails.pdf`),
    ]);
    expect(new URL(download.url()).host).toBe(NOW);
    expect(await download.failure()).toBeNull();
    await expect(page).toHaveURL(`https://${BEFORE}${plans}`);
  });
});
