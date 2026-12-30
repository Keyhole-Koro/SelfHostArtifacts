import { type Context, Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { AppEnv, SessionKind, Viewer } from "../../core/app.ts";
import { audit } from "../../core/audit.ts";
import { isFormer } from "../../core/env.ts";
import { safeNext } from "../../core/internal-path.ts";
import { forScript, Refusal } from "../../core/refusal.ts";
import { formFields, jsonBody } from "../../core/request.ts";
import { aloneScreen } from "../../ui/alone.ts";
import { field } from "../../ui/forms.ts";
import { type Html, html } from "../../ui/html.ts";
import { title, withCommand } from "../../ui/parts.ts";
import { inTheirWords } from "../../ui/refused.ts";
import { type Visit, visitOf } from "../../ui/screen.ts";
import { FROM_PUBLIC, signInAddress } from "../../ui/sign-in-address.ts";
import { beginCeremony, takeCeremony } from "../ceremony.ts";
import { acceptInvite, inviteBehind } from "../invites.ts";
import { notedHost, noteHost } from "../last-passkey.ts";
import { linkBehind, linkToPresent, useLink } from "../login-links.ts";
import {
  authenticationOptions,
  authenticationSchema,
  NOT_VERIFIED,
  registrationOptions,
  registrationSchema,
  verifyAuthentication,
  verifyRegistration,
} from "../passkeys.ts";
import { currentViewer, endSession, fromForm, sameOrigin, signedIn, startSession } from "../session.ts";
import { firstOwner } from "../store.ts";
import { makeOwner, nameFrom, newUserId } from "../users.ts";
import { ACCOUNT_REFUSED, COMING_IN } from "../words.ts";
import { formerScreens, passkeyButtons } from "./former.ts";
import { noPasskey, PASSKEY_SCRIPT, passkeyForm } from "./passkey-form.ts";

/**
 * How somebody comes in: with a passkey, or with a link (login-links.ts), at /auth. Whoever has an invite makes an
 * account with a passkey first, at /invite.
 */
export const auth = new Hono<AppEnv>();
export const invites = new Hono<AppEnv>();
auth.onError(inTheirWords(ACCOUNT_REFUSED));
invites.onError(inTheirWords(ACCOUNT_REFUSED));

async function signIn(
  c: Context<AppEnv>,
  userId: string,
  sessionKind: SessionKind,
  method: "passkey" | "development" | "device_link" | "phone_link",
): Promise<void> {
  await startSession(c, userId, sessionKind);
  await audit(c.var.work, "auth.login", { type: "session" }, { metadata: { method } });
}

/** A screen that leads on by itself. */
const goingOn = (visit: Visit, heading: string, goesOn: string): Html =>
  aloneScreen(visit, {
    heading,
    inner: html`<p class="acts"><a class="btn go" href="${goesOn}">${COMING_IN[visit.lang].goOn}</a></p>`,
    goesOn,
  });

/**
 * Another site led here, or a page of ours in its sandbox. Then the browser keeps our SameSite=Strict cookie back, and
 * nobody seems to be signed in.
 */
const ledByAnotherSite = (c: Context<AppEnv>): boolean =>
  c.req.header("sec-fetch-site") === "cross-site" && c.req.header("sec-fetch-dest") === "document";

/**
 * An address that somebody has typed, or kept as a bookmark, may have led here from a former host of the site. Safari keeps
 * the cookie back then as well, and does not say that another host was on the way. When a page of ours goes on by itself,
 * it says that: so this is done once.
 */
const mayComeFromFormer = (c: Context<AppEnv>): boolean =>
  c.var.config.origins.length > 1 &&
  c.req.header("sec-fetch-site") === "none" &&
  c.req.header("sec-fetch-dest") === "document";

/** For a screen that says another thing to whoever is signed in: a page of ours asks for it once more then, with the cookie. */
const againFromHere: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!mayComeFromFormer(c)) return next();
  const visit = visitOf(c);
  return c.html(goingOn(visit, COMING_IN[visit.lang].opening, c.req.path));
};

/** A link that does not work any more. Whoever has a passkey can still come in. */
const ended = (visit: Visit, heading: string, why: string): Html =>
  aloneScreen(visit, {
    heading,
    inner: html`<p>${title(why)}</p><p class="acts"><a class="btn" href="/auth/login" autofocus>${COMING_IN[visit.lang].signIn}</a></p>`,
  });

// --- With a passkey ---

auth.get("/login", async (c) => {
  const { config, work } = c.var;
  const next = safeNext(c.req.query("next"), config.origin);
  // A link of a public page led here (ui/sign-in-address.ts): its reader may be nobody whom the site knows.
  const fromPublic = c.req.query("from") === FROM_PUBLIC;
  const visit = visitOf(c);
  const t = COMING_IN[visit.lang];
  // It sends the cookie when a page of ours goes on by itself.
  if (ledByAnotherSite(c) || (!fromPublic && mayComeFromFormer(c))) return c.html(goingOn(visit, t.opening, next));
  // Whoever is signed in has nothing to do here: they come by the way back, or in a tab that was left open. From a public
  // page also whoever may only look: where they are led asks for the passkey itself, if it needs one.
  const viewer = await currentViewer(c);
  if (viewer && (viewer.sessionKind === "full" || fromPublic)) return c.redirect(next);
  if (config.devLogin) await makeOwner(work, null);
  const owner = await firstOwner(c.env.DB);
  if (config.devLogin && owner) {
    await signIn(c, owner.id, "full", "development");
    return c.redirect(next);
  }
  if (!owner) {
    const inner = html`<p>${withCommand("pnpm run deploy", t.noOwner)}</p>`;
    return c.html(aloneScreen(visit, { heading: t.signIn, inner }));
  }
  const looking = viewer?.sessionKind === "device";
  // Most readers of a public page have nothing to sign in with: for them the button is there, and no more. For all others
  // it is what the screen is for, and has the keys.
  const buttons = await passkeyButtons(work, visit, { next, isQuiet: fromPublic, noted: notedHost(c) });
  c.set("reaches", buttons.reaches);
  const why = fromPublic
    ? html`<p>${title(t.ledInside)}</p><p class="soft">${title(t.ifAccount)}</p>`
    : looking && html`<p>${title(t.onlyLooking)}</p>`;
  return c.html(
    aloneScreen(visit, {
      heading: fromPublic ? t.notPublic : t.signIn,
      inner: html`${why}${buttons.first}`,
      under: noPasskey(
        visit,
        html`${buttons.others}<p>${title(t.ifInvited)}</p><p>${title(t.ifKnown)}</p>${buttons.elsewhere}`,
      ),
      scripts: [PASSKEY_SCRIPT],
    }),
  );
});

// A link of a public page that leads on into the site (ui/sign-in-address.ts). It comes out of the sandbox of the page, so the
// browser keeps the cookie back here too: whether the reader is signed in shows at the address that this goes on to.
auth.get("/from-public", (c) => {
  const visit = visitOf(c);
  const next = safeNext(c.req.query("next"), c.var.config.origin);
  return c.html(goingOn(visit, COMING_IN[visit.lang].opening, signInAddress(next, FROM_PUBLIC)));
});

auth.post("/passkey/login/options", forScript, sameOrigin, async (c) => {
  const options = await authenticationOptions(c.var.work, c.req.query("of"));
  await beginCeremony(c, { kind: "login" }, options.challenge);
  return c.json(options);
});

auth.post("/passkey/login/verify", forScript, sameOrigin, async (c) => {
  const ceremony = await takeCeremony(c);
  if (ceremony?.kind !== "login") throw new Refusal(400, "too_late", "The sign-in took too long. Try again.");
  const { response } = await jsonBody(c, authenticationSchema, NOT_VERIFIED);
  const { work, config } = c.var;
  const passkey = await verifyAuthentication(work, ceremony, response);
  const next = safeNext(c.req.query("next"), config.origin);
  // Nobody is signed in at a former host: a link leads them to the present one.
  if (isFormer(config)) return c.json({ next: await linkToPresent(work, passkey, next) });
  noteHost(c, passkey);
  await signIn(c, passkey.user_id, "full", "passkey");
  return c.json({ next });
});

auth.route("/", formerScreens);

// --- Out again ---

function saysSignedOut(c: Context<AppEnv>) {
  const visit = visitOf(c);
  const t = COMING_IN[visit.lang];
  const inner = html`<p class="acts"><a class="btn go" href="/auth/login" autofocus>${t.signInAgain}</a></p>`;
  return c.html(aloneScreen(visit, { heading: t.signedOut, inner }));
}

/**
 * Whoever is signed out already reads so again: a browser that loads the screen anew sends its form once more, and one
 * that brings its tabs back asks for the address. Neither is sent to sign in, from where the way would lead back here.
 * Of whoever another site led here it is not known, and they go the way of all who are asked to sign in.
 */
const unlessSignedOut: MiddlewareHandler<AppEnv> = async (c, next) => {
  const isOurs = c.req.method === "GET" ? !ledByAnotherSite(c) : c.req.header("origin") === c.var.config.origin;
  return isOurs && !(await currentViewer(c)) ? saysSignedOut(c) : next();
};

auth.post("/logout", unlessSignedOut, signedIn, fromForm, async (c) => {
  await endSession(c);
  await audit(c.var.work, "auth.logout", { type: "session" });
  return saysSignedOut(c);
});

// Only the form signs out. Whoever is signed in and asks for the address has signed in again elsewhere meanwhile.
auth.get("/logout", againFromHere, unlessSignedOut, (c) => {
  const visit = visitOf(c);
  return ledByAnotherSite(c) ? c.html(goingOn(visit, COMING_IN[visit.lang].opening, "/")) : c.redirect("/");
});

// --- With a link that a computer or another browser made ---

/**
 * Follows the link behind a token, or asks first: whoever makes a link could send it to somebody else, who would then do
 * things in the name of the first without knowing it. `agreed` is the token of the session that is to give way.
 */
async function follow(c: Context<AppEnv>, token: string, { asks, agreed }: { asks?: boolean; agreed?: string }) {
  const { work, config } = c.var;
  const visit = visitOf(c);
  const t = COMING_IN[visit.lang];
  const link = await linkBehind(work, token);
  if (!link) return c.html(ended(visit, t.linkEnded, t.linkLasts), 403);
  const goesOn = safeNext(link.next, config.origin);
  const here = await currentViewer(c);
  const isOther = here !== undefined && here.userId !== link.user_id;
  if (asks || (isOther && here.csrf !== agreed)) {
    const called = ({ name, role }: Pick<Viewer, "name" | "role">) => (role === "root" ? t.owner(name) : t.guest(name));
    const [says, stays, csrf] = isOther
      ? [t.switches(called(here), called(link)), html`<a class="btn" href="${goesOn}">${t.stay}</a>`, here.csrf]
      : [t.ledHere, null, ""];
    const inner = html`<p>${title(says)}</p>
<form class="acts" method="post" action="${c.req.path}"><input type="hidden" name="csrf" value="${csrf}">${stays}<button class="btn go">${isOther ? t.switch : t.signIn}</button></form>`;
    return c.html(aloneScreen(visit, { heading: t.signInAs(link.name), inner }));
  }
  if (!(await useLink(work, link))) return c.html(ended(visit, t.linkEnded, t.linkLasts), 403);
  // Whoever is signed in already, and may do as much, stays so: a link of a computer is only for looking.
  if (!here || isOther || (here.sessionKind === "device" && link.session_kind === "full"))
    await signIn(c, link.user_id, link.session_kind, link.session_kind === "device" ? "device_link" : "phone_link");
  // They come from the terminal, or with a QR code. On a redirect the browser would keep the new cookie back, as above.
  return c.html(goingOn(visit, t.signedIn, goesOn));
}

// When another site led here, the browser keeps the cookie of its session back, and we do not know who is signed in.
auth.get("/link/:token", againFromHere, (c) =>
  follow(c, c.req.param("token"), {
    asks: !["none", "same-origin", "same-site"].includes(c.req.header("sec-fetch-site") ?? ""),
  }),
);

auth.post("/link/:token", sameOrigin, async (c) =>
  follow(c, c.req.param("token"), { agreed: (await formFields(c)).one("csrf") }),
);

// --- With an invite ---

invites.get("/:token", async (c) => {
  const visit = visitOf(c);
  const t = COMING_IN[visit.lang];
  const token = c.req.param("token");
  const invite = await inviteBehind(c.var.work, token);
  if (!invite) return c.html(ended(visit, t.inviteEnded, t.inviteLasts), 404);
  const [heading, may] = invite.role === "root" ? [t.becomeOwner, t.ownerMay] : [t.invited, t.guestMay];
  const more = { required: true, maxlength: 64, autocomplete: "name", autofocus: true };
  const form = passkeyForm(
    "register",
    { options: `/invite/${token}/options`, verify: `/invite/${token}/verify` },
    html`${field({ name: "name", label: t.yourName, hint: t.nameSeen, more })}<button class="btn go">${t.createPasskey}</button>`,
  );
  return c.html(
    aloneScreen(visit, {
      heading,
      inner: html`<p>${title(may)}</p>${form}`,
      under: html`<p>${title(t.howUsed)}</p>`,
      scripts: [PASSKEY_SCRIPT],
    }),
  );
});

const inviteeSchema = z.object({ name: z.string().optional() });

invites.post("/:token/options", forScript, sameOrigin, async (c) => {
  const invite = await inviteBehind(c.var.work, c.req.param("token"));
  if (!invite) throw new Refusal(404, "invite_ended", "This invite link has expired. Ask for a new one.");
  const user = { id: newUserId(), name: nameFrom((await jsonBody(c, inviteeSchema)).name) };
  const options = await registrationOptions(c.var.work, user);
  const task = { kind: "register" as const, userId: user.id, name: user.name, inviteHash: invite.token_hash };
  await beginCeremony(c, task, options.challenge);
  return c.json(options);
});

invites.post("/:token/verify", forScript, sameOrigin, async (c) => {
  const ceremony = await takeCeremony(c);
  const invite = await inviteBehind(c.var.work, c.req.param("token"));
  if (!invite) throw new Refusal(404, "invite_ended", "This invite link has expired. Ask for a new one.");
  if (ceremony?.kind !== "register" || ceremony.inviteHash !== invite.token_hash)
    throw new Refusal(400, "too_late", "That took too long. Try again.");
  const { response } = await jsonBody(c, registrationSchema, NOT_VERIFIED);
  const passkey = await verifyRegistration(c.var.work, ceremony, response);
  await acceptInvite(c.var.work, invite, ceremony.name, passkey);
  noteHost(c, passkey);
  await startSession(c, ceremony.userId, "full");
  return c.json({ next: "/" });
});
