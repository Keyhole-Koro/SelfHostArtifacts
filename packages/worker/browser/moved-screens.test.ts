/**
 * The screens that only a site has which has moved: each at every size, in both languages, can be read and used. With
 * LOOK_AT=<folder> there is a picture of each in light and in dark, as in every-screen.test.ts.
 */
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "@rolltop/testing";
import type { BrowserContext, BrowserContextOptions, Page } from "playwright";
import { expect as playwrightExpect } from "playwright/test";
import { env } from "../test/support/runtime.ts";
import { answerLikeCdn } from "./cdn.ts";
import { problems, settled } from "./checks.ts";
import { elsewhere, issue, type Person, person, published } from "./seed.ts";
import { BEFORE, inChromium, move, NOW, openTwoHosts, stay, type TwoHosts } from "./two-hosts.ts";

const expect = playwrightExpect.configure({ timeout: 20_000 });
const { LOOK_AT, LOOK_ONLY = "." } = process.env;

/** As in browser.ts, which has a site of its own. */
const TOUCH = { hasTouch: true, isMobile: true };
const SIZES: Record<string, BrowserContextOptions> = {
  "a desk": { viewport: { width: 1440, height: 900 } },
  "an upright tablet": { viewport: { width: 834, height: 1194 }, ...TOUCH },
  "a phone": { viewport: { width: 390, height: 844 }, ...TOUCH },
};

let hosts: TwoHosts;
let window: BrowserContext;
let mika: Person;
let tides: string;
let map: string;
let mend: string;

beforeAll(async () => {
  if (inChromium.skip) return;
  hosts = await openTwoHosts();
  mika = await person("Mika", "root");
  tides = await published("Tides", "# Tides\n\nHigh water is at noon.", { project: "Harbor" });
  map = await published("Map", `The [tides](${tides}).`, { project: "Harbor" });
  mend = await issue("Mend the pier");
});
afterAll(() => hosts?.close());
beforeEach(() => {
  if (!inChromium.skip) stay();
});
afterEach(() => window?.close());

/** Somebody who has a passkey of each of these hosts, in the order in which they were made. */
async function withPasskeys(...hosts: (string | null)[]): Promise<void> {
  await env.DB.prepare("delete from passkeys").run();
  for (const [i, host] of hosts.entries())
    await env.DB.prepare(
      `insert into passkeys (id, user_id, public_key, counter, label, created_at, last_used_at, rp_id)
        values (?, ?, 'x', 0, ?, '2999-01-01T00:00:00.000Z', '2999-01-01T00:00:00.000Z', ?)`,
    )
      .bind(`key-${i}`, mika.userId, ["Mac · Safari", "iPhone / iPad · Safari", "Windows · Chrome"][i], host)
      .run();
}

async function signIn(host: string): Promise<void> {
  const [name, value] = (await elsewhere(mika)).cookie.split("=") as [string, string];
  await window.addCookies([{ name, value, domain: host, path: "/", httpOnly: true, secure: true, sameSite: "Strict" }]);
}

/** Each screen: how one comes to it from a page that is empty, as somebody who is signed in at both addresses. */
const SCREENS: Record<string, (page: Page) => Promise<unknown>> = {
  "Signing in": async (page) => {
    await window.clearCookies();
    await withPasskeys(BEFORE);
    move();
    await page.goto(`https://${NOW}/auth/login`);
  },
  "Signing in, no passkey found": async (page) => {
    await SCREENS["Signing in"]!(page);
    await page.locator("#no-passkey summary").click();
  },
  "Signing in, the old address is silent": async (page) => {
    await window.clearCookies();
    await withPasskeys("older.example.com");
    move();
    env.FORMER_HOSTS = `${BEFORE}, older.example.com`; // of which the browser finds nothing
    await page.goto(`https://${NOW}/auth/login`);
    await page.locator("form[data-passkey] button").first().click();
    await expect(page.locator(".trouble").first()).not.toBeEmpty();
  },
  "Signing in with a new passkey": async (page) => {
    await window.clearCookies();
    await withPasskeys(BEFORE, NOW);
    move();
    await page.goto(`https://${NOW}/auth/login`);
  },
  "Signing in out of a public page": async (page) => {
    await window.clearCookies();
    await withPasskeys(BEFORE);
    move();
    await page.goto(`https://${NOW}/auth/login?from=public`);
  },
  "Signing in at the old address": (page) => {
    move();
    return page.goto(`https://${BEFORE}/auth/former`);
  },
  "Told of a new passkey": async (page) => {
    await withPasskeys(BEFORE);
    move();
    await page.goto(`https://${NOW}/auth/passkey-here?next=/`);
  },
  "The account": async (page) => {
    await withPasskeys(BEFORE, NOW, "older.example.com");
    move();
    await page.goto(`https://${NOW}/account`);
  },
  "What was sent": (page) =>
    sendTo(page, `${tides}/comments`, { title: "The tide", body: "By which clock?\nMine is late." }),
  "Nothing was sent": (page) => sendTo(page, `/issues/${mend}`, {}),
  "A comment in the tab": async (page) => {
    await page.goto(`https://${BEFORE}${tides}?comments=1`);
    const field = page.locator(".write textarea").filter({ visible: true }).first();
    await field.fill("By which clock?");
    move();
    await field.press("Control+Enter");
    await expect(page.locator("form > .trouble")).toContainText(NOW);
  },
  "Leaving a comment": async (page) => {
    await page.goto(`https://${BEFORE}/issues/${mend}`);
    await page.locator("form[action$='/comments'] textarea").last().fill("By which clock?");
    move();
    await page.locator('a[href="/"]').filter({ visible: true }).first().click();
    await expect(page.locator(".toast")).toContainText(NOW);
  },
  "A state in the tab": async (page) => {
    await page.goto(`https://${BEFORE}/issues/${mend}`);
    await page.getByRole("main").locator("summary[aria-label^='State'], summary[aria-label^='状態']").click();
    move();
    await page.getByRole("main").locator('details[open] button[value="in_progress"]').click();
    await expect(page.locator(".toast")).toContainText(NOW);
  },
  "An editor in the tab": async (page) => {
    await page.goto(`https://${BEFORE}${tides}/edit`);
    await page.locator(".ProseMirror, textarea").filter({ visible: true }).first().click();
    await page.keyboard.type("Late. ");
    move();
    await page.keyboard.press("Control+S");
    await expect(page.locator(".strip")).toContainText(NOW);
  },
  "A paper in the tab": async (page) => {
    await page.goto(`https://${BEFORE}${map}`);
    const link = page.frameLocator('iframe[title="Map"]').getByRole("link");
    await link.waitFor();
    move();
    await link.click();
    await expect(page.locator(".pp")).toContainText(NOW);
  },
  "A frame in the tab": async (page) => {
    await page.goto(`https://${BEFORE}${tides}`);
    await page.frameLocator('iframe[title="Tides"]').getByText("noon").waitFor();
    move();
    await page.evaluate(() => {
      const frame = document.querySelector<HTMLIFrameElement>(".stage iframe")!;
      frame.src = `${frame.src.split("?")[0]}?again`;
    });
    await expect(page.frameLocator('iframe[title="Tides"]').getByRole("link")).toBeVisible();
  },
};

/** As a form of an older version of the site did, which loads. */
async function sendTo(page: Page, path: string, fields: Record<string, string>): Promise<void> {
  await page.goto(`https://${BEFORE}${tides}`);
  move();
  const sent = page.waitForURL(`**${path}`);
  await page.evaluate(
    ({ path, fields }) => {
      const form = document.createElement("form");
      [form.method, form.action] = ["post", path];
      for (const [name, value] of Object.entries(fields)) {
        const field = document.createElement("textarea");
        [field.name, field.value] = [name, value];
        form.insertAdjacentElement("beforeend", field);
      }
      document.body.insertAdjacentElement("beforeend", form);
      form.submit();
    },
    { path, fields },
  );
  await sent;
}

describe("every screen of a site that has moved", () => {
  for (const [size, screen] of Object.entries(SIZES))
    for (const [language, locale] of [
      ["English", "en"],
      ["Japanese", "ja"],
    ] as const)
      it(`fits on ${size} in ${language}, and can be read and used there`, inChromium, async () => {
        const wrong: string[] = [];
        for (const [name, comeTo] of Object.entries(SCREENS)) {
          if (!name.match(LOOK_ONLY)) continue;
          stay();
          window = await hosts.browser.newContext({
            ...screen,
            locale,
            deviceScaleFactor: LOOK_AT ? 2 : 1,
            reducedMotion: "reduce",
          });
          await window.route((url) => !url.host.endsWith(".example.com"), answerLikeCdn);
          for (const host of [BEFORE, NOW]) await signIn(host);
          const page = await window.newPage();
          await comeTo(page);
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          await settled(page);
          if (LOOK_AT) await draw(page, `${name} ${size.replace(/^an? /, "")} ${locale}`);
          const found = await problems(page, { byFinger: !!screen.hasTouch });
          wrong.push(...found.map((problem) => `${name}: ${problem}`));
          await window.close();
        }
        expect(wrong).toEqual([]);
      });
});

async function draw(page: Page, name: string): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const file = `${name} ${colorScheme}.png`.replaceAll(/[ ,]+/g, "-");
    await page.screenshot({ path: resolve(LOOK_AT!, file) });
  }
}
