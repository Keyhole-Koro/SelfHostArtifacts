/** Coming in: with an invite and a passkey, by a link to one's phone, and out again. */
import { describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { sha256Hex } from "../src/core/encoding.ts";
import { env, ORIGIN } from "../test/support/runtime.ts";
import { BROWSER, expect, inside, mayLog, open, PHONE } from "./browser.ts";
import { issue, person, published } from "./seed.ts";

/** The link that the deployment prints for whoever becomes the owner. */
async function ownerInvite(): Promise<string> {
  const token = crypto.randomUUID();
  await env.DB.prepare("insert into invites (token_hash, role, expires_at) values (?, 'root', '2999-01-01')")
    .bind(await sha256Hex(token))
    .run();
  return `/invite/${token}`;
}

/** Gives the computer of this window a place for passkeys, which does not ask for a finger before it opens. */
async function passkeysOn(page: Page, unlike: { isUserVerified?: false; transport?: "usb" } = {}): Promise<void> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("WebAuthn.enable");
  await devtools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      ...unlike,
    },
  });
}

/** Opens an invite, makes a passkey and is in. */
async function join(invite: string, name: string): Promise<Page> {
  const page = await open(invite);
  await passkeysOn(page);
  await page.getByRole("textbox", { name: "Your name" }).fill(name);
  await page.getByRole("button", { name: "Create a passkey" }).click();
  await expect(page).toHaveURL("/");
  return page;
}

/** Only Chromium can pretend to have a place for passkeys. */
const inChromium = { skip: BROWSER !== "chromium" };

describe("a passkey", () => {
  it("is made with an invite, and signs its owner in again", inChromium, async () => {
    const boat = await published("Boat", "Red.");
    const page = await join(await ownerInvite(), "Mika");
    // No script can read the session, and no other site can use it.
    expect(await page.context().cookies()).toMatchObject([{ httpOnly: true, sameSite: "Strict" }]);
    await page.goto("/account");
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.getByText("Signed out")).toBeVisible();

    await page.goto(boat);
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
  });

  it("lets in who the owner invites, once", inChromium, async () => {
    mayLog(/403|404/);
    const page = await open("/settings/people", await person("Mika", "root"));
    await page.getByRole("button", { name: "Create an invite link" }).click();
    const invite = await page.getByText("/invite/").innerText();
    const hers = await join(invite, "Noa");
    await hers.goto("/settings/people");
    await expect(hers.getByText("Only the owner can open this page.")).toBeVisible();
    await page.goto("/settings/people");
    await expect(page.getByRole("listitem").filter({ hasText: /^Noa/ })).toContainText("1 passkey");
    await expect((await open(invite)).getByText("This invite link has expired")).toBeVisible();
  });

  it("that is not used is no way in, and the page says how to get one", inChromium, async () => {
    await person("Mika", "root");
    const page = await open("/auth/login");
    await passkeysOn(page, { isUserVerified: false });
    const help = page.getByText("If you were invited, open the link that you were sent.");
    await expect(help).toBeHidden();
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page.getByRole("alert")).toHaveText("No passkey was used.");
    await expect(help).toBeVisible();
    // The next try needs no pointer.
    await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toBeFocused();
  });

  it("that was removed is none any more", inChromium, async () => {
    mayLog(/403/);
    const page = await join(await ownerInvite(), "Mika");
    await env.DB.prepare("delete from passkeys").run();
    await page.context().clearCookies();
    await page.goto("/auth/login");
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page.getByRole("alert")).toHaveText("This passkey is not registered here, or it was removed.");
  });

  it("needs a name, and can be tried again", inChromium, async () => {
    mayLog(/400/);
    const page = await open(await ownerInvite());
    await passkeysOn(page, { isUserVerified: false });
    const name = page.getByRole("textbox", { name: "Your name" });
    await page.getByRole("button", { name: "Create a passkey" }).click();
    await expect(name).toBeFocused(); // The browser says that something is missing there, and nothing was sent.
    expect((await page.requests()).filter((request) => request.method() === "POST")).toEqual([]);
    await name.fill("  ");
    await name.press("Enter");
    await expect(page.getByRole("alert")).toHaveText("A name is 1 to 64 characters.");
    await name.fill("Mika");
    await name.press("Enter");
    await expect(page.getByRole("alert")).toHaveText("Cancelled. Try again when you are ready.");
    await expect(page.getByRole("button", { name: "Create a passkey" })).toBeEnabled();
  });

  it("speaks the reader's language, also where only the browser knows what is wrong", async () => {
    mayLog(/ERR_|Failed to load|network|access control/i);
    await person("Mika", "root");
    const page = await open("/auth/login", undefined, { ...PHONE, locale: "ja" });
    await page.route("**/passkey/login/options", (route) => route.abort());
    await page.getByRole("button", { name: "パスキーでログイン" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      BROWSER === "chromium"
        ? "サイトにつながりません。通信を確かめて、もう一度お試しください。"
        : /サイトにつながりません|パスキーに対応していません/,
    );
  });

  it("needs a browser that knows passkeys", async () => {
    await person("Mika", "root");
    const page = await open("about:blank");
    await page.addInitScript(() => Reflect.deleteProperty(window, "PublicKeyCredential"));
    await page.goto("/auth/login");
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page.getByRole("alert")).toHaveText("This browser does not support passkeys.");
  });

  it("goes to the site as JSON, with its bytes in base64url", inChromium, async () => {
    const page = await join(await ownerInvite(), "Mika");
    await page.context().clearCookies();
    await page.goto("/auth/login");
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page).toHaveURL("/");
    const sent = (await page.requests()).filter((request) => request.method() === "POST");
    const bytes = expect.stringMatching(/^[\w-]+$/);
    const passkey = { id: bytes, rawId: bytes, type: "public-key", authenticatorAttachment: "platform" };
    expect(sent.map((request) => request.postDataJSON())).toEqual([
      { name: "Mika" },
      {
        name: "Mika",
        response: {
          ...passkey,
          clientExtensionResults: { credProps: { rk: true } },
          response: { clientDataJSON: bytes, attestationObject: bytes, transports: ["internal"] },
        },
      },
      {},
      {
        response: {
          ...passkey,
          clientExtensionResults: {},
          response: { clientDataJSON: bytes, authenticatorData: bytes, signature: bytes, userHandle: bytes },
        },
      },
    ]);
  });

  it("is added to an account, and removed when there is another", inChromium, async () => {
    const page = await join(await ownerInvite(), "Mika");
    await page.goto("/account");
    const passkeys = page.locator("#passkeys").getByText(/^Remove ./);
    await expect(passkeys).toHaveCount(0);
    await page.getByRole("button", { name: "Add a passkey" }).click();
    await expect(page.getByRole("alert")).toContainText("already holds a passkey for you");
    await passkeysOn(page, { transport: "usb" });
    await page.getByRole("button", { name: "Add a passkey" }).click();
    await expect(passkeys).toHaveCount(2);
    await passkeys.first().click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(passkeys).toHaveCount(0);
  });
});

describe("an invite", () => {
  it("lets nobody in once the owner has cancelled it", async () => {
    mayLog(/404/);
    const page = await open("/settings/people", await person("Mika", "root"));
    await page.getByRole("button", { name: "Create an invite link" }).click();
    const invite = await page.getByText("/invite/").innerText();
    await page.getByRole("link", { name: "Back to the people" }).click();
    await page.locator("summary", { hasText: "Cancel" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText("Not used yet")).toHaveCount(0);
    await expect((await open(invite)).getByText("This invite link has expired")).toBeVisible();
  });
});

describe("a link on another site", () => {
  it("leads whoever is signed in to where it goes, and asks others first who they are", async () => {
    const key = await issue("Repair the pier");
    for (const [who, title] of [
      [await person("Mika", "root"), /Repair the pier/],
      [undefined, /^Sign in/],
    ] as const) {
      const page = await open("about:blank", who);
      await page.setContent(`<a href="${ORIGIN}/issues/${key}?edit=1">Closes ${key}</a>`);
      await page.getByRole("link").click();
      await expect(page).toHaveTitle(title);
      await expect(page).toHaveURL(who ? `/issues/${key}?edit=1` : /\/auth\/login\?next=.*edit%3D1$/);
      await page.goBack(); // to the other site, and not to what lies between
      await expect(page).toHaveURL("about:blank");
    }
  });
});

describe("a phone", () => {
  it("is signed in by the link in a QR code, once", async () => {
    mayLog(/40\d/);
    const page = await open("/account", await person("Mika", "root"));
    await page.getByRole("button", { name: "Show the QR code" }).click();
    await expect(page.getByRole("img", { name: "QR code with a link that signs in once" })).toBeVisible();
    await page.getByText("Show the link instead").click();
    const link = await page.getByText("/auth/link/").innerText();
    const phone = await open(link, undefined, PHONE);
    await expect(phone.getByRole("heading", { name: "Account" })).toBeVisible();
    await expect(phone.getByRole("button", { name: "Add a passkey" })).toBeInViewport();
    const again = await open(link, undefined, PHONE);
    await expect(again.getByRole("heading", { name: "This sign-in link has expired" })).toBeVisible();
  });

  it(
    "asks when another site leads to such a link, and before one person gives way to another",
    inChromium,
    async () => {
      const linkOf = async (name: string, role?: "root") => {
        const page = await open("/account", await person(name, role));
        await page.getByRole("button", { name: "Show the QR code" }).click();
        await page.getByText("Show the link instead").click();
        return page.getByText("/auth/link/").innerText();
      };
      const page = await open("about:blank", undefined, PHONE);
      const isLedTo = async (link: string) => {
        await page.goto("about:blank");
        await page.setContent(`<a href="${link}">Look at this</a>`);
        await page.getByRole("link").click();
        await page.getByRole("button", { name: "Sign in" }).click();
      };
      const mika = await linkOf("Mika", "root");
      const noa = await linkOf("Noa");
      await isLedTo(mika);
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Mika");
      await isLedTo(noa);
      await expect(page.getByRole("heading", { name: "Sign in as Noa?" })).toBeVisible();
      await expect(page.getByText("You are signed in here as Mika (owner). The link is for Noa (guest)")).toBeVisible();
      await page.getByRole("link", { name: "Stay as you are" }).click();
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Mika");
      await isLedTo(noa);
      await page.getByRole("button", { name: "Switch" }).click();
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Noa");
    },
  );
});
