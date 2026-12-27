/**
 * Signing in after the site has moved, with a passkey that was made at the address where it was before. Passkeys belong to a
 * host and need https, so this has a site of its own at two made-up names, which its browser finds on this computer. Only
 * Chromium can pretend to have a place for passkeys.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "@rolltop/testing";
import playwright, { type Browser, type BrowserContext, type Page } from "playwright";
import { expect as playwrightExpect } from "playwright/test";
import { createInvite } from "../src/accounts/invites.ts";
import { env, serveSecurely, siteAt } from "../test/support/runtime.ts";
import { published } from "./seed.ts";

const NOW = "rolltop.example.com";
const BEFORE = "pages.example.com";
const expect = playwrightExpect.configure({ timeout: 20_000 });
const inChromium = { skip: (process.env.TEST_BROWSER ?? "chromium") !== "chromium" };

/** A key and a certificate for both names, which nobody keeps. */
function certificate(): { key: string; cert: string } {
  const folder = mkdtempSync(join(tmpdir(), "rolltop-certificate-"));
  try {
    const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
    const names = `subjectAltName=DNS:${NOW},DNS:${BEFORE}`;
    const asked = ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2"];
    const args = [...asked, "-subj", `/CN=${NOW}`, "-addext", names, "-keyout", key, "-out", cert];
    execFileSync("openssl", args, { stdio: "ignore" });
    return { key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") };
  } finally {
    rmSync(folder, { recursive: true });
  }
}

let browser: Browser;
let close: () => void;
/** The old address says that its passkeys may be used at the new one. */
let isRelated = true;
let window: BrowserContext;
let page: Page;

beforeAll(async () => {
  if (inChromium.skip) return;
  env.DEV_LOGIN = "false";
  const site = await serveSecurely(BEFORE, certificate(), ({ url }) =>
    !isRelated && url.endsWith("/.well-known/webauthn") ? new Response(null, { status: 404 }) : undefined,
  );
  close = site.close;
  const finds = [NOW, BEFORE].map((host) => `MAP ${host}:443 127.0.0.1:${site.port}`).join(", ");
  // The browser looks for the names of other sites nowhere, so that nothing leaves this computer.
  const args = [`--host-resolver-rules=${finds}, MAP * ~NOTFOUND`, "--ignore-certificate-errors"];
  browser = await playwright.chromium.launch({ handleSIGTERM: false, args });
});
afterAll(async () => {
  await browser?.close();
  close?.();
});
beforeEach(async () => {
  if (inChromium.skip) return;
  isRelated = true;
  siteAt(BEFORE, "", "https");
  await env.DB.prepare("delete from users").run();
  window = await browser.newContext({ reducedMotion: "reduce" });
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
  siteAt(NOW, BEFORE, "https");
  return tides;
}

describe("a passkey from before the site moved", () => {
  it("signs in at the new address at once, is told of once, and gives way to a new one", inChromium, async () => {
    const tides = await moveWithPasskey();
    // An old link leads there, and the passkey is asked for in one step.
    await page.goto(`https://${BEFORE}${tides}#low-water`);
    await expect(page).toHaveURL(`https://${NOW}/auth/login?next=${encodeURIComponent(tides)}#low-water`);
    await expect(button(`Use a passkey of ${BEFORE}`)).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(heading("Create a passkey for the new address")).toBeVisible();
    await button("Create a passkey").click();
    await expect(page).toHaveURL(`https://${NOW}${tides}#low-water`);

    await page.goto(`https://${NOW}/account`);
    await expect(page.locator("#passkeys")).toContainText(`Made at ${BEFORE}`);
    await expect(page.locator("#passkeys li")).toHaveCount(2);
    await button("Sign out").click();
    await expect(heading("Signed out")).toBeVisible();

    // Now the new one comes first.
    await page.goto(`https://${NOW}${tides}`);
    await expect(button(`Use a passkey of ${NOW}`)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`https://${NOW}${tides}`);
  });

  it("is used at the old address where the browser cannot, which leads back signed in", inChromium, async () => {
    const tides = await moveWithPasskey();
    // This is what a browser finds that knows nothing of related origins: no word that the two belong together. The
    // request is the browser's own, and no route of the page sees it.
    isRelated = false;
    await page.goto(`https://${NOW}${tides}#low-water`);
    await button(`Use a passkey of ${BEFORE}`).click();
    await expect(page).toHaveURL(`https://${BEFORE}/auth/former?next=${encodeURIComponent(tides)}#low-water`);
    await button("Sign in with a passkey").click();

    await expect(heading("Create a passkey for the new address")).toBeVisible();
    expect(new URL(page.url()).host).toBe(NOW);
    await page.getByRole("link", { name: "Later" }).click();
    await expect(page).toHaveURL(`https://${NOW}${tides}#low-water`);
    // Nobody is signed in at the old one.
    expect((await window.cookies(`https://${BEFORE}`)).map(({ name }) => name)).not.toContain(
      "__Host-artifact_session",
    );
  });

  it("is found by the link below when the button has found none", inChromium, async () => {
    const tides = await moveWithPasskey();
    await page.goto(`https://${NOW}${tides}#low-water`);
    await button(`Use a passkey of ${NOW}`).click();
    await expect(page.getByRole("alert").filter({ hasText: "No passkey was used." })).toBeVisible();
    await page.getByRole("link", { name: `Sign in at ${BEFORE}` }).click();
    await expect(page).toHaveURL(`https://${BEFORE}/auth/former?next=${encodeURIComponent(tides)}#low-water`);
  });
});

describe("a tab from before the site moved to another name of the same domain", () => {
  it("downloads a PDF from the new address", inChromium, async () => {
    await joinBefore();
    const file = { "sails.pdf": "%PDF-1.4\n%%EOF\n" };
    const plans = await published("Plans", '<!doctype html><a href="sails.pdf">Sails</a>', { files: file });
    await page.goto(`https://${BEFORE}${plans}`);
    const [session] = (await window.cookies()).filter(({ name }) => name === "__Host-artifact_session");
    siteAt(NOW, BEFORE, "https");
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
