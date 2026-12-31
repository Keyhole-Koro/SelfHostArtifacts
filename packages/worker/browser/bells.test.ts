/** A browser rings for what is urgent: how the owner lets it, and what it does with what it is sent. */
import { afterAll, beforeAll, describe, it } from "@codesk/testing";
import type { Page } from "playwright";
import { browserPost } from "../test/support/helpers.ts";
import { ORIGIN } from "../test/support/runtime.ts";
import { BROWSER, DESK, expect, open, PHONE } from "./browser.ts";
import { issue, type Person, person } from "./seed.ts";

let mika: Person;
const PUSH = "https://updates.push.services.mozilla.com/wpush/v2/desk";
const real = globalThis.fetch;
let rang = 0;

beforeAll(async () => {
  mika = await person("Mika", "root");
  globalThis.fetch = async (address, what) => {
    if (String(address) !== PUSH) return real(address, what);
    rang++;
    return new Response(null, { status: 201 });
  };
});
afterAll(() => {
  globalThis.fetch = real;
});

const bells = (page: Page) => page.locator("#bells");
const ringHere = (page: Page) => bells(page).getByRole("button", { name: "Ring here" });

/** No browser of a test reaches a push service. What one would say of itself is made here, with keys as they are. */
async function withPushService(page: Page): Promise<void> {
  await page.addInitScript((endpoint) => {
    const KEYS = "the keys of the test"; // which outlive the page, as those of a browser do
    const made = () => {
      const keys = sessionStorage.getItem(KEYS);
      if (!keys) return null;
      const unsubscribe = async () => {
        sessionStorage.removeItem(KEYS);
        return true;
      };
      return {
        endpoint,
        unsubscribe,
        toJSON: () => ({ endpoint, keys: JSON.parse(keys) }),
      } as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async () => made();
    PushManager.prototype.subscribe = async (options) => {
      const key = new Uint8Array(options!.applicationServerKey as ArrayBuffer);
      if (key.length !== 65 || !options!.userVisibleOnly) throw new Error("That is no key of a site.");
      const text = (bytes: Uint8Array) =>
        btoa(String.fromCharCode(...bytes))
          .replaceAll("+", "-")
          .replaceAll("/", "_")
          .replaceAll("=", "");
      const keys = { p256dh: text(key), auth: text(new Uint8Array(16)) }; // the site's own point is one as well
      sessionStorage.setItem(KEYS, JSON.stringify(keys));
      return made()!;
    };
  }, PUSH);
  await page.reload();
}

describe("a browser that rings", () => {
  // The others let no test say yes for the reader.
  if (BROWSER === "chromium")
    it("is let ring at the account, is the one of the list that is meant, and is stopped there", async () => {
      const page = await open("/account", mika);
      await page.context().grantPermissions(["notifications"]);
      await withPushService(page);
      await expect(bells(page)).toContainText("Nothing rings yet.");
      await ringHere(page).click();
      await expect(page.getByRole("status")).toContainText("This browser rings from now on");
      const own = bells(page).getByRole("listitem");
      await expect(own).toContainText("this one");
      await expect(ringHere(page)).toBeHidden();

      await bells(page).getByRole("button", { name: "Try it" }).click();
      await expect(page.getByRole("status")).toContainText("Rang in 1 browser");
      expect(rang).toBe(1);
      await expect(own).toContainText("this one"); // though the list has come anew

      await own.locator("summary").click();
      await own.getByRole("button", { name: "Stop", exact: true }).click();
      await expect(bells(page)).toContainText("Nothing rings yet.");
      await expect(ringHere(page)).toBeVisible();
    });

  it("says why it does not, when the reader or the browser does not let it", async () => {
    const page = await open("/account", mika);
    await page.addInitScript(() => {
      Notification.requestPermission = async () => "denied";
    });
    await page.reload();
    await ringHere(page).click();
    await expect(bells(page).getByRole("alert")).toContainText(/does not let CoDesk tell you|cannot do that/);
    await expect(ringHere(page)).toBeEnabled();
  });

  it("is an iPhone only from its home screen, and says how it comes there", async () => {
    const userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1";
    const page = await open("/account", mika, { ...PHONE, userAgent });
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, "PushManager");
    });
    await page.reload();
    await ringHere(page).click();
    await expect(bells(page).getByRole("alert")).toContainText("Add to Home Screen");
  });

  if (BROWSER === "chromium")
    it("shows what it is sent, and a tap on it opens the issue", async () => {
      const key = await issue("The pier sinks", { decision: "Pump it out?" });
      await browserPost(`/issues/${key}`, mika.cookie, { csrf: mika.csrf, priority: "urgent" });
      const page = await open("/search", mika, DESK);
      await page.context().grantPermissions(["notifications"]);
      const cdp = await page.context().newCDPSession(page);
      const id = new Promise<string>((found) =>
        cdp.on(
          "ServiceWorker.workerRegistrationUpdated",
          ({ registrations: [one] }) => one && found(one.registrationId),
        ),
      );
      await cdp.send("ServiceWorker.enable");
      await page.evaluate(async () => {
        await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;
      });
      const registrationId = await id;
      // No browser of a test shows a notification: what the script would have shown is kept, and is told to be tapped.
      const [worker] = page.context().serviceWorkers();
      await worker!.evaluate(() => {
        const { registration } = self as unknown as { registration: ServiceWorkerRegistration };
        registration.showNotification = async (title, how) =>
          void Object.assign(self, { shown: { title, ...how, close: () => {} } });
        // Only a real tap lets a script bring a window to the front.
        const { WindowClient } = self as unknown as { WindowClient: { prototype: { focus: () => Promise<void> } } };
        WindowClient.prototype.focus = async () => {};
      });
      const shown = () =>
        worker!.evaluate(() => (self as unknown as { shown?: { title: string; body: string; tag: string } }).shown);
      const notice = { title: "Urgent: your turn", body: "Harbor: The pier sinks", url: `/issues/${key}`, tag: key };
      await cdp.send("ServiceWorker.deliverPushMessage", {
        origin: ORIGIN,
        registrationId,
        data: JSON.stringify(notice),
      });
      const { url, ...seen } = notice;
      await expect.poll(shown).toMatchObject({ ...seen, renotify: true });

      await worker!.evaluate(() => {
        const { shown: notification } = self as unknown as { shown: object };
        const tap = Reflect.construct(ExtendableEvent, ["notificationclick"]) as Event;
        self.dispatchEvent(Object.assign(tap, { notification }));
      });
      await expect
        .poll(() =>
          page
            .context()
            .pages()
            .map((one) => new URL(one.url()).pathname),
        )
        .toContain(url);
    });
});
