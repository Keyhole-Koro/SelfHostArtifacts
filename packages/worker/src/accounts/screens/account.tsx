import { Hono } from "hono";
import { raw } from "hono/html";
import { renderSVG } from "uqr";
import type { AppEnv, Viewer } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { formFields, jsonBody } from "../../core/request.ts";
import { html } from "../../ui/html.ts";
import { CsrfField, Page, Time } from "../../ui/layout.tsx";
import { inTheirWords } from "../../ui/refused.ts";
import { beginCeremony, takeCeremony } from "../ceremony.ts";
import { linkForPhone } from "../login-links.ts";
import {
  addPasskey,
  NOT_VERIFIED,
  registrationOptions,
  registrationSchema,
  removePasskey,
  verifyRegistration,
} from "../passkeys.ts";
import { endOtherSessions, fromForm, fromScript, passkeyed } from "../session.ts";
import { listPasskeys, type PasskeyRow } from "../store.ts";
import { changeName, nameFrom } from "../users.ts";
import { ACCOUNT_REFUSED } from "../words.ts";
import { PASSKEY_SCRIPT, passkeyForm } from "./passkey-form.ts";

/**
 * What people see and change of their own account, at /account: only whoever came in with a passkey, not a browser that a
 * computer signed in.
 */
export const accountScreen = new Hono<AppEnv>();
accountScreen.onError(inTheirWords(ACCOUNT_REFUSED));

accountScreen.get("/account", passkeyed, async (c) => {
  const { viewer } = c.var;
  const passkeys = await listPasskeys(c.env.DB, viewer.userId);
  return c.html(
    <Page title="Account" viewer={viewer} scripts={[PASSKEY_SCRIPT.url]}>
      <div class="page-head">
        <div>
          <h1>Account</h1>
          <p class="lead">{viewer.role === "root" ? "Owner of this site" : "Viewer"}</p>
        </div>
      </div>
      <NameSection viewer={viewer} />
      <BrowsersSection csrf={viewer.csrf} />
      <PasskeysSection passkeys={passkeys} csrf={viewer.csrf} />
      <PhoneSection csrf={viewer.csrf} />
    </Page>,
  );
});

const NameSection = ({ viewer }: { viewer: Viewer }) => (
  <section class="section" id="name">
    <div class="section-head">
      <div>
        <h2>Name</h2>
        <p>Shown in the menu and to the owner in Settings.</p>
      </div>
    </div>
    <form method="post" action="/account/name" class="field-row">
      <CsrfField token={viewer.csrf} />
      <input
        type="text"
        name="name"
        required
        maxlength={64}
        value={viewer.name}
        aria-label="Name"
        autocomplete="name"
      />
      <button type="submit">Save</button>
    </form>
  </section>
);

accountScreen.post("/account/name", passkeyed, fromForm, async (c) => {
  await changeName(c.var.work, c.var.viewer.userId, nameFrom((await formFields(c)).one("name")));
  return c.redirect("/account", 303);
});

const BrowsersSection = ({ csrf }: { csrf: string }) => (
  <section class="section" id="sessions">
    <div class="section-head">
      <div>
        <h2>Signed-in browsers</h2>
        <p>End every other browser session if a device was lost or an account may have been accessed.</p>
      </div>
      <form method="post" action="/account/sessions/revoke-others">
        <CsrfField token={csrf} />
        <button class="danger" type="submit">
          Sign out other browsers
        </button>
      </form>
    </div>
  </section>
);

accountScreen.post("/account/sessions/revoke-others", passkeyed, fromForm, async (c) => {
  await endOtherSessions(c.var.work, c.var.viewer);
  return c.redirect("/account#sessions", 303);
});

const PasskeysSection = ({ passkeys, csrf }: { passkeys: PasskeyRow[]; csrf: string }) => (
  <section class="section" id="passkeys">
    <div class="section-head">
      <div>
        <h2>Passkeys</h2>
        <p>
          Each passkey signs you in from the device or password manager that holds it. Synced passkeys follow you to
          your other devices.
        </p>
      </div>
      {passkeyForm(
        "register",
        { options: "/account/passkeys/options", verify: "/account/passkeys/verify" },
        html`<button>Add a passkey</button>`,
      )}
    </div>
    <ul class="rows">
      {passkeys.length === 0 && <li class="empty">No passkeys yet. Add one to sign in without the CLI.</li>}
      {passkeys.map((passkey) => (
        <li>
          <div class="main">
            <div class="title">{passkey.label}</div>
            <div class="desc">
              Added <Time iso={passkey.created_at} />
              {passkey.last_used_at && (
                <>
                  {" · last used "}
                  <Time iso={passkey.last_used_at} />
                </>
              )}
            </div>
          </div>
          <div class="side">
            {passkeys.length > 1 && (
              <form class="inline" method="post" action={`/account/passkeys/${encodeURIComponent(passkey.id)}/remove`}>
                <CsrfField token={csrf} />
                <button class="danger" type="submit">
                  Remove
                </button>
              </form>
            )}
          </div>
        </li>
      ))}
    </ul>
  </section>
);

accountScreen.post("/account/passkeys/options", passkeyed, fromScript, async (c) => {
  const { userId, name } = c.var.viewer;
  const options = await registrationOptions(c.var.work, { id: userId, name });
  await beginCeremony(c, { kind: "register", userId, name }, options.challenge);
  return c.json(options);
});

accountScreen.post("/account/passkeys/verify", passkeyed, fromScript, async (c) => {
  const ceremony = await takeCeremony(c);
  if (ceremony?.kind !== "register" || ceremony.userId !== c.var.viewer.userId || ceremony.inviteHash)
    throw new Refusal(400, "too_late", "The request took too long. Try again.");
  const { response } = await jsonBody(c, registrationSchema, NOT_VERIFIED);
  await addPasskey(c.var.work, await verifyRegistration(c.var.work, ceremony, response));
  return c.json({ next: "/account#passkeys" });
});

accountScreen.post("/account/passkeys/:id/remove", passkeyed, fromForm, async (c) => {
  await removePasskey(c.var.work, c.var.viewer, c.req.param("id"));
  return c.redirect("/account#passkeys", 303);
});

const PhoneSection = ({ csrf }: { csrf: string }) => (
  <section class="section" id="phone">
    <div class="section-head">
      <div>
        <h2>Sign in on your phone</h2>
        <p>
          Shows a QR code that signs your phone in as you. It works once, for two minutes; then add a passkey on the
          phone.
        </p>
      </div>
      <form method="post" action="/account/phone-link">
        <CsrfField token={csrf} />
        <button type="submit">Show QR code</button>
      </form>
    </div>
  </section>
);

accountScreen.post("/account/phone-link", passkeyed, fromForm, async (c) => {
  const { viewer } = c.var;
  const url = await linkForPhone(c.var.work, viewer.userId);
  // Dark modules on white whatever the theme: phone cameras read that most reliably.
  const qr = renderSVG(url, { border: 2, pixelSize: 6, whiteColor: "#ffffff", blackColor: "#000000" });
  return c.html(
    <Page title="Sign in on your phone" viewer={viewer}>
      <div class="narrow">
        <h1>Scan with your phone</h1>
        <p class="muted small">
          Point the camera at the code and open the link. It signs in as {viewer.name}, works once and expires in two
          minutes.
        </p>
        <div class="qr" role="img" aria-label="QR code with a one-time sign-in link">
          {raw(qr)}
        </div>
        <details>
          <summary class="muted small">Show the link instead</summary>
          <p class="link-box">{url}</p>
        </details>
        <p style="margin-top:var(--space-5)">
          <a href="/account">← Back to your account</a>
        </p>
      </div>
    </Page>,
  );
});
