/**
 * The site at two made-up names, as a site that has moved from one to the other: with https, which passkeys need. Its browser
 * finds both on this computer, and no other name at all. Only Chromium can be told so.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import playwright, { type Browser } from "playwright";
import { env, serveSecurely, siteAt } from "../test/support/runtime.ts";

export const NOW = "rolltop.example.com";
export const BEFORE = "pages.example.com";
export const inChromium = { skip: (process.env.TEST_BROWSER ?? "chromium") !== "chromium" };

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

export interface TwoHosts {
  browser: Browser;
  /** The old address says that its passkeys may be used at the new one, as the site does. */
  isRelated: boolean;
  close(): Promise<void>;
}

/** Nothing has moved yet: the site is at BEFORE. */
export async function openTwoHosts(): Promise<TwoHosts> {
  env.DEV_LOGIN = "false";
  const site = await serveSecurely(BEFORE, certificate(), ({ url }) =>
    !hosts.isRelated && url.endsWith("/.well-known/webauthn") ? new Response(null, { status: 404 }) : undefined,
  );
  const finds = [NOW, BEFORE].map((host) => `MAP ${host}:443 127.0.0.1:${site.port}`).join(", ");
  const args = [`--host-resolver-rules=${finds}, MAP * ~NOTFOUND`, "--ignore-certificate-errors"];
  const browser = await playwright.chromium.launch({ handleSIGTERM: false, args });
  const hosts: TwoHosts = {
    browser,
    isRelated: true,
    async close() {
      await browser.close();
      site.close();
    },
  };
  return hosts;
}

export const stay = (): void => siteAt(BEFORE, "", "https");
export const move = (): void => siteAt(NOW, BEFORE, "https");
