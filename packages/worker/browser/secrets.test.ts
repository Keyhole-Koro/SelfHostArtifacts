/** A secret on its way from an agent's computer to one browser, and to no other. */
import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { SECRET_INFO, SECRET_SHARE_INFO } from "@rolltop/shared";
import { describe, it } from "@rolltop/testing";
import type { Page, Route } from "playwright";
import { base64url, fromBase64url } from "../src/core/encoding.ts";
import { signedFetch, signedJson } from "../test/support/helpers.ts";
import { expect, hold, mayLog, open, PHONE } from "./browser.ts";
import { agent, person } from "./seed.ts";

const GATE = { items: [{ name: "Gate", value: "4711 0815" }] };

/** Encrypts it as the CLI does, which cannot be used here: its types and Cloudflare's do not go together. */
function sealed(secret: Uint8Array, salt: Uint8Array, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", new Uint8Array(hkdfSync("sha256", secret, salt, context, 32)), iv);
  cipher.setAAD(Buffer.from(context));
  const parts = [cipher.update(JSON.stringify(GATE)), cipher.final(), cipher.getAuthTag()];
  return { v: 1, iv: base64url(iv), ct: base64url(Buffer.concat(parts)) };
}

interface Handover {
  id: string;
  url: string;
}
async function handOver(more: object = {}): Promise<Handover> {
  const made = await signedJson(await agent(), "POST", "/api/v1/secrets", { label: "The harbor's gate", ...more });
  return (await made.json()) as Handover;
}

/** A link that has the secret's key after its "#". */
async function shared(): Promise<Handover & { link: string }> {
  const key = randomBytes(32);
  const made = await handOver({ share: sealed(key, new Uint8Array(), SECRET_SHARE_INFO) });
  return { ...made, link: `${made.url}#${base64url(key)}` };
}

/** What the agent learns of a secret on its way. */
async function standing(id: string): Promise<{ status: string; public_key: string }> {
  const answer = await signedFetch(await agent(), "GET", `/api/v1/secrets/${id}`);
  return (await answer.json()) as { status: string; public_key: string };
}

/** The agent encrypts the secret for the browser that has opened the link. */
async function send(id: string): Promise<void> {
  const recipient = fromBase64url((await standing(id)).public_key);
  const sender = createECDH("prime256v1");
  const epk = sender.generateKeys();
  const salt = Buffer.concat([epk, recipient]);
  const envelope = { epk: base64url(epk), ...sealed(sender.computeSecret(recipient), salt, `${SECRET_INFO}\0${id}`) };
  await signedJson(await agent(), "PUT", `/api/v1/secrets/${id}/sealed`, { envelope });
}

/** All that this window's browser keeps. */
const keptBy = async (page: Page) => JSON.stringify(await page.context().storageState({ indexedDB: true }));
const show = (page: Page) => page.getByRole("button", { name: "Show" }).click();

/** After something that did not work. */
const again = (page: Page) => page.getByRole("button", { name: "Try again" }).click();

/** What the sender can ask for. */
const DIGITS = /^\d{4} \d{4} \d{4}$/;

describe("a secret", () => {
  it("that is shared by a link is shown to the first browser alone, until it is deleted", async () => {
    const { url, link } = await shared();
    const phone = await open(link, undefined, PHONE);
    await show(phone);
    const gate = phone.getByRole("listitem").filter({ hasText: "Gate" });
    await expect(gate).not.toContainText("4711 0815");
    await gate.getByRole("button", { name: "Copy" }).click();
    await expect(gate.getByRole("button", { name: "Copied" })).toBeVisible();
    await phone.evaluate(() => void document.body.appendChild(document.createElement("textarea"))); // to paste it
    await phone.getByRole("textbox").focus();
    await phone.keyboard.press("ControlOrMeta+V");
    await expect(phone.getByRole("textbox")).toHaveValue("4711 0815");
    await gate.getByRole("button", { name: "Show" }).click();
    await expect(gate).toContainText("4711 0815");
    await gate.getByRole("button", { name: "Hide" }).click();
    await expect(gate).not.toContainText("4711 0815");
    await expect(phone).toHaveURL(url); // without the key, which would stay in the history

    await expect((await open(link)).getByText(/^This link was opened in another browser/)).toBeVisible();

    await phone.reload();
    await phone.getByRole("button", { name: "It is saved: delete it" }).click();
    await expect(phone.getByText("Deleted. You can close this page.")).toBeVisible();
    await expect(phone.getByText(/^The link works until/)).toBeHidden();
    expect(await keptBy(phone)).toContain('"records":[]'); // the browser has thrown its key away
  });

  it("is shown by the first key: Show has the keys, though the address has the key of the link after its #", async () => {
    const page = await open((await shared()).link);
    await expect(page.getByRole("button", { name: "Show" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listitem").filter({ hasText: "Gate" })).toBeVisible();
  });

  it("that is shared by a link is nobody's until somebody presses Show, whoever looks at the link", async () => {
    const { id, url, link } = await shared();
    const page = await open(url);
    await expect(page.getByText(/^The link is incomplete\./)).toBeVisible();
    await page.goto(link); // in the same window, where only what stands after the "#" is another
    await expect(page.getByRole("button", { name: "Show" })).toBeVisible();
    expect((await standing(id)).status).toBe("waiting");
  });

  it("cannot be read with another key than that of its link", async () => {
    const { url } = await shared();
    const page = await open(`${url}#${base64url(randomBytes(32))}`);
    await show(page);
    await expect(page.getByText(/^This browser could not open the secret\./)).toBeVisible();
  });

  it("can still be read when the first try fails, even if only its answer was lost", async () => {
    mayLog(/Failed to load resource/);
    const page = await open((await shared()).link);
    await page.route(/\/claim$/, (route) => route.fulfill({ status: 500, json: {} }), { times: 1 });
    await show(page);
    await again(page);
    const lost = async (route: Route) => {
      await route.fetch();
      await route.abort();
    };
    await page.route(/\/claim$/, lost, { times: 1 });
    await show(page);
    await again(page); // the site knows this browser's key now, which was kept before it was sent
    await expect(page.getByText(/^Here is the secret\./)).toBeVisible();
    await show(page);
    await expect(page.getByText("4711 0815")).toBeVisible();
  });

  it("is not said to be gone when the site only has a moment of trouble", async () => {
    mayLog(/500/);
    const trouble = (route: Route) => route.fulfill({ status: 500, json: {} });
    const page = await open((await shared()).link);
    await page.route(/\/state$/, trouble, { times: 1 });
    await show(page);
    await page.route(/\/sealed$/, trouble, { times: 1 });
    await again(page);
    await again(page);
    await expect(page.getByText(/^Here is the secret\./)).toBeVisible();
  });

  it("is not taken by a browser that cannot keep its key", async () => {
    const { id, link } = await shared();
    const page = await open("about:blank");
    await page.addInitScript(() => {
      IDBObjectStore.prototype.put = () => {
        throw new DOMException("There is no room.", "QuotaExceededError");
      };
    });
    await page.goto(link);
    await show(page);
    await expect(page.getByText(/^This browser cannot keep the key/)).toBeVisible();
    await expect(page).toHaveURL(link); // to open it elsewhere
    expect((await standing(id)).status).toBe("waiting");

    const asked = await handOver();
    await page.goto(asked.url);
    await expect(page.getByText(/^This browser cannot keep the key/)).toBeVisible();
    expect((await standing(asked.id)).status).toBe("waiting");
  });

  it("cannot be received where a site may keep nothing", async () => {
    const page = await open("about:blank");
    await page.addInitScript(() => {
      IDBFactory.prototype.open = () => {
        throw new DOMException("The person said no.", "SecurityError");
      };
    });
    for (const { id, url } of [await shared(), await handOver()]) {
      await page.goto(url);
      await expect(page.getByText(/^This browser cannot keep the key/)).toBeVisible();
      expect((await standing(id)).status).toBe("waiting");
    }
  });

  it("is shown when it cannot be copied, and can be deleted at another try", async () => {
    mayLog(/Failed to load resource/);
    const page = await open((await shared()).link);
    await show(page);
    await page.evaluate(() => (navigator.clipboard.writeText = () => Promise.reject(new Error("Not allowed."))));
    await page.getByRole("button", { name: "Copy" }).click();
    await expect(page.getByText("4711 0815")).toBeVisible();
    await expect(page.getByRole("button", { name: "Hide" })).toBeVisible();
    await page.route(/\/received$/, (route) => route.fulfill({ status: 500, json: {} }), { times: 1 });
    const done = page.getByRole("button", { name: "It is saved: delete it" });
    await done.click();
    await expect(page.getByRole("alert")).toHaveText(/^It is not deleted yet\./);
    await expect(done).toBeFocused();
    await page.context().setOffline(true);
    await done.click();
    await expect(done).toBeEnabled();
    await page.context().setOffline(false);
    await done.click();
    await expect(page.getByText("Deleted. You can close this page.")).toBeVisible();
  });

  it("that is asked for arrives by itself in the browser that waits for it", async () => {
    const { id, url } = await handOver();
    const page = await open("about:blank");
    await page.clock.install(); // the page asks every five seconds
    await page.goto(url);
    const fingerprint = page.getByText(DIGITS);
    const digits = await fingerprint.innerText();
    await page.reload();
    await expect(fingerprint).toHaveText(digits); // the key is that of the first visit
    await expect((await open(url)).getByText(/^This link was opened in another browser/)).toBeVisible();

    mayLog(/ERR_FAILED/);
    await page.route(/\/state$/, (route) => route.abort(), { times: 1 });
    await page.clock.runFor(5_000); // without the network for a moment, which ends nothing
    await send(id);
    await page.clock.runFor(5_000);
    await show(page);
    await expect(page.getByText("4711 0815")).toBeVisible();
  });

  it("that is asked for goes to one of two browsers that open the link together", async () => {
    mayLog(/409/);
    const { url } = await handOver();
    const late = await open("about:blank");
    const goOn = await hold(late, /\/claim$/);
    await late.goto(url);
    await expect.poll(() => keptBy(late)).toContain("publicKey");
    await expect((await open(url)).getByText(DIGITS)).toBeVisible();
    goOn();
    await expect(late.getByText(/^This link was opened in another browser/)).toBeVisible();
    expect(await keptBy(late)).toContain('"records":[]');
  });

  it("that is taken back is gone for the browser that waits for it", async () => {
    mayLog(/404/);
    const { id, url } = await handOver();
    const page = await open("about:blank");
    await page.clock.install();
    await page.goto(url);
    await expect(page.getByText(DIGITS)).toBeVisible();
    await signedFetch(await agent(), "DELETE", `/api/v1/secrets/${id}`);
    await page.clock.runFor(5_000);
    await expect(page.getByText(/^This link has expired or was already used/)).toBeVisible();
  });

  it("is received in Japanese by who reads Japanese, with the time where they are", async () => {
    const page = await open((await shared()).link, undefined, { locale: "ja-JP", timezoneId: "Asia/Tokyo" });
    await expect(page.getByText(/^このリンクは、\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2}まで使えます。$/)).toBeVisible();
    await page.getByRole("button", { name: "表示する" }).click();
    await page.getByRole("button", { name: "表示" }).click();
    await expect(page.getByText("4711 0815")).toBeVisible();
  });

  it("that nobody has opened yet can be taken back", async () => {
    mayLog(/404/);
    const { url } = await handOver({ label: "The shed's key" });
    const page = await open("/settings/secrets", await person("Mika", "root"));
    const shed = page.getByRole("listitem").filter({ hasText: "The shed's key" });
    await shed.getByText("Delete The shed's key").click();
    await shed.getByRole("button", { name: "Delete" }).click();
    await expect(shed).toContainText("Deleted");
    await expect((await open(url)).getByText(/^This link has expired or was already used/)).toBeVisible();
  });
});
