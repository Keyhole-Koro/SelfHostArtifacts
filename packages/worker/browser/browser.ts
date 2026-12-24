import { afterAll, beforeAll } from "@artifact/testing";
import playwright, { type Browser, type BrowserContextOptions, type Page } from "playwright";
import { ORIGIN, serve } from "../test/support/runtime.ts";

const NAME = (process.env.TEST_BROWSER ?? "chromium") as "chromium" | "webkit" | "firefox";

/** Lets the tests of this file see the site in a real browser: Chromium, or with TEST_BROWSER=webkit that one. */
export function useBrowser() {
  let browser: Browser;
  let close: () => void;
  beforeAll(async () => {
    close = await serve();
    browser = await playwright[NAME].launch();
  });
  afterAll(async () => {
    await browser?.close();
    close?.();
  });

  return {
    /** Opens a page of the site in a window of its own, signed in as `who`: a result of sessionCookie() in helpers.ts. */
    async open(path: string, who?: { cookie: string }, options: BrowserContextOptions = {}): Promise<Page> {
      const context = await browser.newContext({ baseURL: ORIGIN, ...options });
      if (who) {
        const [name, value] = who.cookie.replace("__Host-", "").split("=") as [string, string];
        await context.addCookies([{ name, value, url: ORIGIN, httpOnly: true, sameSite: "Strict" }]);
      }
      const page = await context.newPage();
      await page.goto(path);
      return page;
    },
  };
}
