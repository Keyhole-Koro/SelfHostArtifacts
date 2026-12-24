import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { type Context, Hono } from "hono";
import type { AppEnv, SessionKind } from "../../core/app.ts";
import { audit } from "../../core/audit.ts";
import { safeNext } from "../../core/internal-path.ts";
import { forScript, Refusal } from "../../core/refusal.ts";
import { Page } from "../../ui/layout.tsx";
import { beginCeremony, takeCeremony } from "../ceremony.ts";
import { acceptInvite, INVITE_DAYS, inviteBehind } from "../invites.ts";
import { openLink } from "../login-links.ts";
import { authenticationOptions, registrationOptions, verifyAuthentication, verifyRegistration } from "../passkeys.ts";
import { endSession, fromForm, sameOrigin, signedIn, startSession } from "../session.ts";
import { firstOwner } from "../store.ts";
import { cleanName, makeOwner, newUserId } from "../users.ts";

/**
 * How somebody comes in: with a passkey, or with a link (login-links.ts), at /auth. Whoever has an invite makes an
 * account with a passkey first, at /invite. The buttons for passkeys work by passkey-client.ts.
 */
export const auth = new Hono<AppEnv>();
export const invites = new Hono<AppEnv>();

async function signIn(
  c: Context<AppEnv>,
  userId: string,
  sessionKind: SessionKind,
  method: "passkey" | "development" | "device_link" | "phone_link",
): Promise<void> {
  await startSession(c, userId, sessionKind);
  await audit(c.var.work, "auth.login", { type: "session" }, { metadata: { method } });
}

const Expired = ({ what, children }: { what: string; children: string }) => (
  <Page title={`This ${what} link has expired`} narrow>
    <h1>This {what} link has expired</h1>
    <p>{children}</p>
    <p>
      <a href="/auth/login">Sign in</a>
    </p>
  </Page>
);

// --- With a passkey ---

auth.get("/login", async (c) => {
  const { config, work } = c.var;
  const next = safeNext(c.req.query("next"), config.origin);
  if (config.devLogin) await makeOwner(work, null);
  const owner = await firstOwner(c.env.DB);
  if (config.devLogin && owner) {
    await signIn(c, owner.id, "full", "development");
    return c.redirect(next);
  }
  return c.html(
    <Page title="Sign in" passkeys narrow>
      <h1>Sign in</h1>
      {!owner && (
        <p class="card">
          This deployment has no owner yet. Open the owner link that <code>pnpm run deploy</code> printed.
        </p>
      )}
      <div class="stack">
        <button
          class="primary"
          type="button"
          data-passkey="login"
          data-options="/auth/passkey/login/options"
          data-verify={`/auth/passkey/login/verify?next=${encodeURIComponent(next)}`}
        >
          Sign in with a passkey
        </button>
      </div>
      <p class="muted" style="margin-top:24px">
        No passkey here yet? Open the invite link you were sent; it creates one. If you already have an account, use a
        synced passkey or a QR code from your account on another signed-in device, then add a passkey under your name.
      </p>
    </Page>,
  );
});

auth.post("/passkey/login/options", forScript, sameOrigin, async (c) => {
  const options = await authenticationOptions(c.var.work);
  await beginCeremony(c, { kind: "login" }, options.challenge);
  return c.json(options);
});

auth.post("/passkey/login/verify", forScript, sameOrigin, async (c) => {
  const ceremony = await takeCeremony(c);
  if (ceremony?.kind !== "login") throw new Refusal(400, "too_late", "The sign-in took too long. Try again.");
  const { response } = (await c.req.json()) as { response: AuthenticationResponseJSON };
  const { user_id } = await verifyAuthentication(c.var.work, ceremony, response);
  await signIn(c, user_id, "full", "passkey");
  return c.json({ next: safeNext(c.req.query("next"), c.var.config.origin) });
});

auth.post("/logout", signedIn, fromForm, async (c) => {
  await endSession(c);
  await audit(c.var.work, "auth.logout", { type: "session", id: c.var.viewer.sessionId });
  return c.html(
    <Page title="Signed out" narrow>
      <h1>Signed out</h1>
      <p>
        <a href="/auth/login">Sign in again</a>
      </p>
    </Page>,
  );
});

// --- With a link that a computer or another browser made ---

auth.get("/link/:token", async (c) => {
  const link = await openLink(c.var.work, c.req.param("token"));
  if (!link)
    return c.html(<Expired what="sign-in">Links work once, for two minutes. Run artifact open again.</Expired>, 403);
  await signIn(c, link.user_id, link.session_kind, link.session_kind === "device" ? "device_link" : "phone_link");
  const next = safeNext(link.next, c.var.config.origin);
  // Whoever follows a link comes from outside the site (the terminal, a QR code), and then the browser does not send our
  // SameSite=Strict cookie on a redirect. It does when a page of ours goes on by itself.
  return c.html(
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta http-equiv="refresh" content={`0;url=${next}`} />
        <title>Signing in</title>
      </head>
      <body>
        <p>
          Signed in. <a href={next}>Continue</a>
        </p>
      </body>
    </html>,
  );
});

// --- With an invite ---

invites.get("/:token", async (c) => {
  const token = c.req.param("token");
  const invite = await inviteBehind(c.var.work, token);
  if (!invite)
    return c.html(
      <Expired what="invite">
        {`Invite links work once and expire after ${INVITE_DAYS} days. Ask for a new one.`}
      </Expired>,
      404,
    );
  const owner = invite.role === "root";
  return c.html(
    <Page title="Create your passkey" passkeys narrow>
      <h1>{owner ? "Become the owner" : "You're invited to view Artifacts"}</h1>
      <p class="muted">
        {owner
          ? "Create a passkey to sign in. As the owner you approve computers, invite people and manage everything."
          : "Create a passkey to sign in. You will be able to open every artifact here."}
      </p>
      <div class="stack">
        <label for="name">Your name</label>
        <input id="name" type="text" maxlength={64} required placeholder="e.g. Sam" autocomplete="name" />
        <button
          class="primary"
          type="button"
          data-passkey="register"
          data-name-input="#name"
          data-options={`/invite/${token}/options`}
          data-verify={`/invite/${token}/verify`}
        >
          Create passkey
        </button>
      </div>
      <p class="muted" style="margin-top:24px">
        Your device asks for a fingerprint, face or screen lock. Nothing else is needed, and no password is stored.
      </p>
    </Page>,
  );
});

invites.post("/:token/options", forScript, sameOrigin, async (c) => {
  const invite = await inviteBehind(c.var.work, c.req.param("token"));
  if (!invite) throw new Refusal(404, "not_found", "This invite link has expired.");
  const asked = ((await c.req.json()) as { name?: unknown }).name;
  const name = cleanName(typeof asked === "string" ? asked : "");
  if (!name) throw new Refusal(400, "bad_request", "Enter your name first.");
  const user = { id: newUserId(), name };
  const options = await registrationOptions(c.var.work, user);
  await beginCeremony(c, { kind: "register", userId: user.id, name, inviteHash: invite.token_hash }, options.challenge);
  return c.json(options);
});

invites.post("/:token/verify", forScript, sameOrigin, async (c) => {
  const ceremony = await takeCeremony(c);
  const invite = await inviteBehind(c.var.work, c.req.param("token"));
  if (ceremony?.kind !== "register" || !invite || ceremony.inviteHash !== invite.token_hash)
    throw new Refusal(400, "too_late", "The invite expired or the request took too long. Reload and try again.");
  const { response } = (await c.req.json()) as { response: RegistrationResponseJSON };
  const passkey = await verifyRegistration(c.var.work, ceremony, response);
  await acceptInvite(c.var.work, invite, ceremony.name, passkey);
  await startSession(c, ceremony.userId, "full");
  return c.json({ next: "/" });
});
