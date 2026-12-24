/** A secret on its way from an agent's computer to one browser, and to no other. */
import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { SECRET_INFO, SECRET_SHARE_INFO } from "@artifact/shared";
import { describe, it } from "@artifact/testing";
import { base64url, fromBase64url } from "../src/core/encoding.ts";
import { signedFetch, signedJson } from "../test/support/helpers.ts";
import { expect, mayLog, open, PHONE } from "./browser.ts";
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

async function handOver(more: object = {}): Promise<{ id: string; url: string }> {
  const made = await signedJson(await agent(), "POST", "/api/v1/secrets", { label: "The harbor's gate", ...more });
  return (await made.json()) as { id: string; url: string };
}

describe("a secret", () => {
  it("that is shared by a link is shown to the first browser alone, until it is deleted", async () => {
    const key = randomBytes(32);
    const { url } = await handOver({ share: sealed(key, new Uint8Array(), SECRET_SHARE_INFO) });
    const link = `${url}#${base64url(key)}`;
    const phone = await open(link, undefined, PHONE);
    await phone.getByRole("button", { name: "Show" }).click();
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
    await expect(phone).toHaveURL(url); // without the key, which would stay in the history

    await expect((await open(link)).getByText(/^This link was opened in another browser/)).toBeVisible();

    await phone.reload();
    await phone.getByRole("button", { name: /delete it from the server$/ }).click();
    await expect(phone.getByText("Deleted. You can close this page.")).toBeVisible();
    const left = JSON.stringify(await phone.context().storageState({ indexedDB: true }));
    expect(left).toContain('"records":[]'); // the browser has thrown its key away
  });

  it("that is asked for arrives by itself in the browser that waits for it", async () => {
    const { id, url } = await handOver();
    const page = await open("about:blank");
    await page.clock.install(); // the page asks every five seconds
    await page.goto(url);
    await expect(page.getByText(/^\d{4} \d{4} \d{4}$/)).toBeVisible();

    const state = await signedFetch(await agent(), "GET", `/api/v1/secrets/${id}`);
    const recipient = fromBase64url(((await state.json()) as { public_key: string }).public_key);
    const sender = createECDH("prime256v1");
    const epk = sender.generateKeys();
    const salt = Buffer.concat([epk, recipient]);
    const envelope = { epk: base64url(epk), ...sealed(sender.computeSecret(recipient), salt, `${SECRET_INFO}\0${id}`) };
    await signedJson(await agent(), "PUT", `/api/v1/secrets/${id}/sealed`, { envelope });

    await page.clock.runFor(5_000);
    await page.getByRole("button", { name: "Show" }).click();
    await expect(page.getByText("4711 0815")).toBeVisible();
  });

  it("that nobody has opened yet can be taken back", async () => {
    mayLog(/404/);
    const { url } = await handOver({ label: "The shed's key" });
    const page = await open("/settings", await person("Mika", "root"));
    const shed = page.getByRole("listitem").filter({ hasText: "The shed's key" });
    await shed.getByRole("button", { name: "Delete" }).click();
    await expect(shed.getByRole("button", { name: "Delete" })).toHaveCount(0);
    await expect((await open(url)).getByText(/^This link has expired or was already used/)).toBeVisible();
  });
});
