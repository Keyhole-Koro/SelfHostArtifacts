/**
 * What the tests in this folder have in common. Importing this gives a test file a site of its own, empty at first,
 * and a browser. A test opens windows and does what a person does: it finds things by the words on them, and waits for
 * what the person would wait for (Playwright's `expect` does that by itself), never for a number of seconds.
 *
 * After each test its windows are closed, and it fails if one of them has written an error to its console.
 */
import { afterAll, afterEach, beforeAll } from "@rolltop/testing";
import playwright, {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type FrameLocator,
  type Locator,
  type Page,
} from "playwright";
import { expect as playwrightExpect } from "playwright/test";
import { env, ORIGIN, serve } from "../test/support/runtime.ts";
import { answerLikeCdn } from "./cdn.ts";
import type { Person } from "./seed.ts";

/** How long to wait for what has to come. Much longer than it takes, for a computer that is busy with other things. */
const PATIENCE = 20_000;
export const expect = playwrightExpect.configure({ timeout: PATIENCE });

/** `pnpm test:browser` uses Chromium, with --webkit WebKit. */
export const BROWSER = (process.env.TEST_BROWSER ?? "chromium") as "chromium" | "webkit";

/** The screens the site is made for. */
export const DESK = { viewport: { width: 1440, height: 900 } };
export const TABLET = { viewport: { width: 1194, height: 834 }, hasTouch: true, isMobile: true };
export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

let browser: Browser;
let closeSite: () => void;
let windows: BrowserContext[] = [];
let errors: string[] = [];
let foreseen: RegExp[] = [];

beforeAll(async () => {
  env.DEV_LOGIN = "false"; // which would sign everybody in as the owner
  closeSite = await serve();
  // Playwright would keep the process alive when the runner stops a file that takes too long.
  browser = await playwright[BROWSER].launch({ handleSIGTERM: false });
});

afterAll(async () => {
  await browser?.close();
  closeSite?.();
});

afterEach(async () => {
  await Promise.all(windows.map((window) => window.close()));
  const unforeseen = errors.filter((error) => !foreseen.some((pattern) => pattern.test(error)));
  [windows, errors, foreseen] = [[], [], []];
  expect(unforeseen, "errors in the console").toEqual([]);
});

/**
 * Opens an address of the site in a new window, which knows nothing of other windows: signed in as `who`, or as
 * nobody. `screen` is one of the three above; it takes all options of Playwright's browser contexts.
 */
export async function open(path: string, who?: Person, screen: BrowserContextOptions = DESK): Promise<Page> {
  // A person who copies something is not asked; without a screen Chromium says no to it by itself.
  const permissions = BROWSER === "chromium" ? ["clipboard-read", "clipboard-write"] : [];
  // With "reduce", papers are at once where they go, and a test need not wait until they have glided there.
  const window = await browser.newContext({ baseURL: ORIGIN, permissions, reducedMotion: "reduce", ...screen });
  windows.push(window);
  window.setDefaultTimeout(PATIENCE);
  window.on("console", (message) => {
    if (message.type() === "error") errors.push(`${message.text()} (${message.location().url})`);
  });
  window.on("weberror", (error) => errors.push(String(error.error())));
  await window.route((url) => url.origin !== ORIGIN, answerLikeCdn);
  if (who) await signIn(window, who);
  const page = await window.newPage();
  await page.goto(path);
  return page;
}

/** Whatever this window asks for from now on, it asks for as `who`. */
export async function signIn(window: BrowserContext, { cookie }: Person): Promise<void> {
  const [name, value] = cookie.replace("__Host-", "").split("=") as [string, string];
  await window.addCookies([{ name, value, url: ORIGIN, httpOnly: true, sameSite: "Strict" }]);
}

/** For a test in which something has to go wrong: an error in the console that matches does not fail it. */
export function mayLog(error: RegExp): void {
  foreseen.push(error);
}

/** Holds back what the page asks for at this address, until the function that this returns is called. */
export async function hold(page: Page, address: RegExp): Promise<() => void> {
  let goOn = () => {};
  const later = new Promise<void>((done) => (goOn = done));
  await page.route(address, (route) => later.then(() => route.continue()));
  return goOn;
}

/**
 * Holds back what the site answers at this address to a page that asks for it with `ask`. Resolves when the site has made
 * that answer, to the function that lets it go.
 */
export async function holdAnswer(page: Page, address: RegExp, ask: () => Promise<unknown>): Promise<() => void> {
  let goOn = () => {};
  const later = new Promise<void>((done) => (goOn = done));
  const isMade = new Promise<void>((done) =>
    page.route(address, async (route) => {
      const response = await route.fetch();
      done();
      await later;
      await route.fulfill({ response });
    }),
  );
  await ask();
  await isMade;
  return goOn;
}

/** Resolves when the page has got so many answers from this address, and has done with them what it does. */
export async function answered(page: Page, address: RegExp, times = 1): Promise<void> {
  let missing = times;
  const last = await page.waitForResponse((answer) => address.test(answer.url()) && --missing === 0);
  await last.finished();
  await page.evaluate(() => new Promise((done) => setTimeout(done)));
}

/** What is in the frame of this title: a page that an agent wrote, a paper, an editor. */
export function inside(where: Page | Locator, title: string): FrameLocator {
  return where.frameLocator(`iframe[title="${title}"]`);
}

/** A paper is a page that a link has opened inside the page: its frame with the bar, and what is written on it. */
export const papers = (page: Page): Locator => page.getByRole("main").getByRole("region");
export const paper = (page: Page, title: string): Locator =>
  page.getByRole("main").getByRole("region", { name: title });
export const onPaper = (page: Page, title: string): FrameLocator => paper(page, title).frameLocator("iframe");
/** All that are open: also the papers that are folded away where there is no room for them, which nobody sees. */
export const openPapers = (page: Page): Locator => page.locator(".desk > .pp");

/** What the site has kept in the browser, such as the papers that are open: it does that a moment after each change. */
export const kept = (page: Page): Promise<string> => page.evaluate(() => Object.values(localStorage).join());

/** The person looks at this window again after another one: the page asks at once for what is new. */
export async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
}
