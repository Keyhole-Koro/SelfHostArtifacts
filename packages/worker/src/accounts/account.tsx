import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { Hono } from "hono";
import { raw } from "hono/html";
import { renderSVG } from "uqr";
import type { AppEnv } from "../core/app.ts";
import { audit } from "../core/audit.ts";
import { formFields } from "../core/request.ts";
import { CsrfField, Page, Time } from "../ui/layout.tsx";
import { passkeyLabel, registrationOptions, takeCeremony, verifyRegistration } from "./passkeys.ts";
import { fromForm, fromScript, passkeyed } from "./session.ts";
import { createLoginLink, insertPasskey, listPasskeys } from "./users.ts";

export const accountScreen = new Hono<AppEnv>();

// A paired-device login may browse artifacts, but account changes require a passkey-backed session.

accountScreen.get("/account", passkeyed, async (c) => {
  const viewer = c.get("viewer");
  const passkeys = await listPasskeys(c.env.DB, viewer.userId);
  return c.html(
    <Page title="Account" viewer={viewer} passkeys>
      <div class="page-head">
        <div>
          <h1>Account</h1>
          <p class="lead">{viewer.role === "root" ? "Owner of this site" : "Viewer"}</p>
        </div>
      </div>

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

      <section class="section" id="sessions">
        <div class="section-head">
          <div>
            <h2>Signed-in browsers</h2>
            <p>End every other browser session if a device was lost or an account may have been accessed.</p>
          </div>
          <form method="post" action="/account/sessions/revoke-others">
            <CsrfField token={viewer.csrf} />
            <button class="danger" type="submit">
              Sign out other browsers
            </button>
          </form>
        </div>
      </section>

      <section class="section" id="passkeys">
        <div class="section-head">
          <div>
            <h2>Passkeys</h2>
            <p>
              Each passkey signs you in from the device or password manager that holds it. Synced passkeys follow you to
              your other devices.
            </p>
          </div>
          <button
            type="button"
            data-passkey="register"
            data-options="/account/passkeys/options"
            data-verify="/account/passkeys/verify"
          >
            Add a passkey
          </button>
        </div>
        <ul class="rows">
          {passkeys.length === 0 && <li class="empty">No passkeys yet. Add one to sign in without the CLI.</li>}
          {passkeys.map((p) => (
            <li>
              <div class="main">
                <div class="title">{p.label}</div>
                <div class="desc">
                  Added <Time iso={p.created_at} />
                  {p.last_used_at && (
                    <>
                      {" · last used "}
                      <Time iso={p.last_used_at} />
                    </>
                  )}
                </div>
              </div>
              <div class="side">
                {passkeys.length > 1 && (
                  <form class="inline" method="post" action={`/account/passkeys/${encodeURIComponent(p.id)}/remove`}>
                    <CsrfField token={viewer.csrf} />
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
            <CsrfField token={viewer.csrf} />
            <button type="submit">Show QR code</button>
          </form>
        </div>
      </section>
    </Page>,
  );
});

accountScreen.post("/account/passkeys/options", passkeyed, fromScript, async (c) => {
  const viewer = c.get("viewer");
  return c.json(await registrationOptions(c, { id: viewer.userId, name: viewer.name }));
});

accountScreen.post("/account/passkeys/verify", passkeyed, fromScript, async (c) => {
  const viewer = c.get("viewer");
  const ceremony = await takeCeremony(c);
  if (ceremony?.kind !== "register" || ceremony.userId !== viewer.userId || ceremony.inviteHash) {
    return c.json({ error: "The request took too long. Try again." }, 400);
  }
  const { response } = (await c.req.json()) as { response: RegistrationResponseJSON };
  const passkey = await verifyRegistration(c, ceremony, response);
  if (!passkey) return c.json({ error: "The passkey could not be verified." }, 400);
  await insertPasskey(c.env.DB, {
    id: passkey.id,
    userId: viewer.userId,
    publicKey: passkey.publicKey,
    counter: passkey.counter,
    transports: passkey.transports,
    label: passkeyLabel(c.req.header("user-agent")),
  }).run();
  await audit(
    c.var.work,
    "passkey.add",
    { type: "user", id: viewer.userId },
    {
      metadata: {
        label: passkeyLabel(c.req.header("user-agent")),
      },
    },
  );
  return c.json({ next: "/account#passkeys" });
});

accountScreen.post("/account/phone-link", passkeyed, fromForm, async (c) => {
  const viewer = c.get("viewer");
  const token = await createLoginLink(c.env.DB, viewer.userId, "/account#passkeys", "full");
  await audit(c.var.work, "auth.phone_link_create", { type: "user", id: viewer.userId });
  const url = `${c.get("config").origin}/auth/link/${token}`;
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

accountScreen.post("/account/name", passkeyed, fromForm, async (c) => {
  const name = ((await formFields(c)).one("name") ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 64) return c.text("A name is 1 to 64 characters.", 400);
  await c.env.DB.prepare("update users set name = ? where id = ?").bind(name, c.get("viewer").userId).run();
  await audit(c.var.work, "user.name_update", { type: "user", id: c.get("viewer").userId });
  return c.redirect("/account", 303);
});

accountScreen.post("/account/passkeys/:id/remove", passkeyed, fromForm, async (c) => {
  const viewer = c.get("viewer");
  const passkeys = await listPasskeys(c.env.DB, viewer.userId);
  if (passkeys.length <= 1) return c.text("Add another passkey before removing your last one.", 400);
  await c.env.DB.batch([
    c.env.DB.prepare("delete from passkeys where id = ? and user_id = ?").bind(c.req.param("id"), viewer.userId),
    // Sessions are not tied to a particular credential. Keep this verified browser and end every
    // other session so removing a compromised passkey also removes sessions it may have created.
    c.env.DB.prepare("delete from sessions where user_id = ? and id <> ?").bind(viewer.userId, viewer.sessionId),
  ]);
  await audit(
    c.var.work,
    "passkey.remove",
    { type: "user", id: viewer.userId },
    { metadata: { otherSessionsRevoked: true } },
  );
  return c.redirect("/account#passkeys", 303);
});

accountScreen.post("/account/sessions/revoke-others", passkeyed, fromForm, async (c) => {
  const viewer = c.get("viewer");
  const revoked = await c.env.DB.prepare("delete from sessions where user_id = ? and id <> ?")
    .bind(viewer.userId, viewer.sessionId)
    .run();
  await audit(
    c.var.work,
    "session.revoke_others",
    { type: "user", id: viewer.userId },
    { metadata: { count: revoked.meta.changes ?? 0 } },
  );
  return c.redirect("/account#sessions", 303);
});
