/** Coming in: with an invite and a passkey, by a link to one's phone, and out again. */
import { describe, it } from "@rolltop/testing";
import type { Page } from "playwright";
import { sha256Hex } from "../src/core/encoding.ts";
import { signedJson } from "../test/support/helpers.ts";
import { env, ORIGIN } from "../test/support/runtime.ts";
import { BROWSER, DESK, expect, inside, mayLog, open, PHONE, signIn } from "./browser.ts";
import { agent, asksToPublish, elsewhere, issue, type Person, person, published } from "./seed.ts";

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

/**
 * For the other browsers, where the screen and its script are the same: the device answers with a passkey that is none,
 * and the site's answer to it is stood in for. It signs `who` in and leads on to where the screen asked, as the site does.
 */
async function passkeyOf(page: Page, who: Person): Promise<void> {
  await page.addInitScript(() => {
    const bytes = new ArrayBuffer(4);
    const passkey = {
      id: "AAAA",
      rawId: bytes,
      type: "public-key",
      authenticatorAttachment: "platform",
      getClientExtensionResults: () => ({}),
      response: { clientDataJSON: bytes, authenticatorData: bytes, signature: bytes, userHandle: bytes },
    };
    Object.defineProperty(window, "PublicKeyCredential", { value: class {}, configurable: true });
    Object.defineProperty(navigator, "credentials", { value: { get: async () => passkey }, configurable: true });
  });
  await page.route("**/auth/passkey/login/verify**", async (route) => {
    await signIn(page.context(), who);
    await route.fulfill({ json: { next: new URL(route.request().url()).searchParams.get("next") } });
  });
}

const LONG = Array.from({ length: 60 }, (_, line) => `A line about the tide, number ${line + 1}.`).join("\n\n");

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
    // Each invite that waits has a line of its own, which knows it by the hash of its token. Others stay as they are.
    const hash = await sha256Hex(invite.split("/invite/")[1]!);
    const line = page.getByRole("listitem").filter({ has: page.locator(`form[action$="/${hash}/revoke"]`) });
    await line.locator("summary").click();
    await line.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("The link does not work any more");
    await expect(line).toHaveCount(0);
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

  it("ends at the heading or the comment that it names", async () => {
    const mika = await person("Mika", "root");
    const boat = await published("Boat", `# Boat\n\n${LONG}\n\n## Sails\n\nRed.\n\n${LONG}`);
    const key = await issue("Repair the pier", { body: LONG });
    const laptop = await agent();
    const says = (body: string) => signedJson(laptop, "POST", `/api/v1/issues/${key}/comments`, { body });
    for (let remark = 1; remark <= 12; remark++) await says(`Remark ${remark} about the pier.\n\nIt is long.`);
    // What the site tells an agent, who hands it on in a chat.
    const { url } = (await (await says("The crane is back.")).json()) as { url: string };
    expect(url).toMatch(/\/issues\/HAR-\d+#c-\w+$/);
    const page = await open("about:blank", mika);
    const follows = async (link: string) => {
      await page.goto("about:blank");
      await page.setContent(`<a href="${link}">Look at this</a>`);
      await page.getByRole("link").click();
    };
    await follows(`${ORIGIN}${boat}#sails`);
    await expect(page).toHaveURL(`${boat}#sails`);
    await expect(inside(page, "Boat").getByRole("heading", { name: "Sails" })).toBeInViewport();
    await follows(url);
    await expect(page).toHaveURL(url);
    await expect(page.getByText("The crane is back.")).toBeInViewport();
    await page.goBack();
    await expect(page).toHaveURL("about:blank");
  });

  it("leads on in a browser that runs no scripts, to the top of the screen", async () => {
    const key = await issue("Repair the pier");
    const page = await open("about:blank", await person("Mika", "root"), { ...DESK, javaScriptEnabled: false });
    await page.setContent(`<a href="${ORIGIN}/issues/${key}#activity">Closes ${key}</a>`);
    await page.getByRole("link").click();
    await expect(page).toHaveTitle(/Repair the pier/);
    await expect(page).toHaveURL(`/issues/${key}`);
  });
});

describe("the screen for signing in", () => {
  it("is no step of the way: Back from where a passkey led goes to what was before it", inChromium, async () => {
    const boat = await published("Boat", "Red.");
    const page = await open("about:blank");
    await passkeysOn(page);
    await page.goto(await ownerInvite());
    await page.getByRole("textbox", { name: "Your name" }).fill("Mika");
    await page.getByRole("button", { name: "Create a passkey" }).click();
    await expect(page).toHaveURL("/");
    await page.goBack(); // not to the invite, which is used up
    await expect(page).toHaveURL("about:blank");
    await page.context().clearCookies();
    await page.goto(boat);
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL("about:blank");
  });

  it("is no step of the way in any browser, and leads on whoever is signed in already", async () => {
    const boat = await published("Boat", "Red.");
    const page = await open("about:blank");
    await passkeyOf(page, await person("Mika", "root"));
    await page.goto(boat);
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
    await page.goto(`/auth/login?next=${encodeURIComponent("/pages")}`); // as from a bookmark, or a tab that was left open
    await expect(page).toHaveURL("/pages");
    await page.goBack();
    await expect(inside(page, "Boat").getByText("Red.")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL("about:blank");
  });
});

describe("before the site, the first key", () => {
  it("is for the one thing on the screen: Enter signs in, and the name of an invite is typed at once", async () => {
    const mika = await person("Mika", "root");
    const boat = await published("Boat", `# Boat\n\n${LONG}\n\n## Sails\n\nRed.`);
    const page = await open("about:blank");
    await passkeyOf(page, mika);
    const button = page.getByRole("button", { name: "Sign in with a passkey" });
    await page.goto("/auth/login");
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/");
    // Also when the address names a part of the screen that was asked for: a browser gives the keys to nothing then.
    await page.context().clearCookies();
    await page.goto(`${boat}#sails`);
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`${boat}#sails`);

    const invite = await open(await ownerInvite());
    await expect(invite.getByRole("textbox", { name: "Your name" })).toBeFocused();
    await invite.keyboard.type("Noa");
    await expect(invite.getByRole("textbox", { name: "Your name" })).toHaveValue("Noa");
  });

  it("leads on from a screen that has one way on: back in after signing out, and from a link that has ended", async () => {
    mayLog(/403|404/);
    await person("Noa", "root");
    const mika = await person("Mika");
    const page = await open("/account", mika);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.getByRole("link", { name: "Sign in again" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toBeFocused();
    for (const ended of ["/auth/link/none", "/invite/none"]) {
      await page.goto(ended);
      await expect(page.getByRole("link", { name: "Sign in" })).toBeFocused();
    }
  });

  it("is not for a screen that asks: nothing there is answered by a key that was pressed for another screen", async () => {
    const mika = await person("Mika", "root");
    const page = await open("/account", mika);
    await page.getByRole("button", { name: "Show the QR code" }).click();
    await page.getByText("Show the link instead").click();
    const link = await page.getByText("/auth/link/").innerText();
    const other = await open("about:blank");
    await other.setContent(`<a href="${link}">Look at this</a>`);
    await other.getByRole("link").click();
    await expect(other.getByRole("heading", { name: "Sign in as Mika?" })).toBeVisible();
    await expect(other.getByRole("button", { name: "Sign in" })).not.toBeFocused();
    const asks = await open(await asksToPublish("studio"), mika);
    await expect(asks.getByRole("button", { name: "Connect" })).toBeVisible();
    await expect(asks.getByRole("button", { name: "Connect" })).not.toBeFocused();
  });
});

describe("signing out", () => {
  it("leaves a screen that says so when it is loaded anew, and from which one signs in to home", async () => {
    await published("Boat", "Red.");
    const mika = await person("Mika", "root");
    const page = await open("/account", mika);
    await passkeyOf(page, await elsewhere(mika)); // the session that the passkey will open
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Signed out" })).toBeVisible();
    await page.reload(); // as a browser does that brings its tabs back
    await expect(page.getByRole("heading", { name: "Signed out" })).toBeVisible();
    await page.goto("/auth/logout"); // as from the address bar, which remembers it
    await expect(page.getByRole("heading", { name: "Signed out" })).toBeVisible();
    await page.getByRole("link", { name: "Sign in again" }).click();
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("link", { name: "Boat" }).first()).toBeVisible();
    await page.goto("/auth/logout"); // signs nobody out
    await expect(page).toHaveURL("/");
  });
});

describe("an address with a heading after its #", () => {
  const boatWithSails = () => published("Boat", `# Boat\n\n${LONG}\n\n## Sails\n\nRed.\n\n${LONG}`);

  it("is where a passkey leads whoever was asked to sign in on the way", inChromium, async () => {
    const boat = await boatWithSails();
    const page = await join(await ownerInvite(), "Mika");
    await page.context().clearCookies();
    await page.goto(`${boat}?panel=comments#sails`);
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page).toHaveURL(`${boat}?panel=comments#sails`);
    await expect(inside(page, "Boat").getByRole("heading", { name: "Sails" })).toBeInViewport();
  });

  it("is where the script of the screen goes on to, in every browser", async () => {
    const boat = await boatWithSails();
    const page = await open("about:blank");
    await passkeyOf(page, await person("Mika", "root"));
    await page.goto(`${boat}?panel=comments#sails`);
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page).toHaveURL(`${boat}?panel=comments#sails`);
    await expect(inside(page, "Boat").getByRole("heading", { name: "Sails" })).toBeInViewport();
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
