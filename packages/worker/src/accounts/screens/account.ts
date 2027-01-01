import { Hono } from "hono";
import { renderSVG } from "uqr";
import { bellsOf } from "../../alarms/bells.ts";
import { BELL_SCRIPT, bellSection } from "../../alarms/settings.ts";
import { ALARM_WORDS } from "../../alarms/words.ts";
import type { AppEnv, Viewer } from "../../core/app.ts";
import { rpIdsOf } from "../../core/env.ts";
import { Refusal } from "../../core/refusal.ts";
import { formFields, jsonBody } from "../../core/request.ts";
import { all } from "../../core/sql.ts";
import type { Work } from "../../core/work.ts";
import { addressIn, backTo, type Settings, settings } from "../../settings/frame.ts";
import { copyLine, field, item, items, sure } from "../../ui/forms.ts";
import { type Html, html, raw } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { form, saysDone, time, title } from "../../ui/parts.ts";
import { inTheirWords } from "../../ui/refused.ts";
import type { Screen } from "../../ui/screen.ts";
import { FRAME_WORDS } from "../../ui/words.ts";
import { beginCeremony, takeCeremony } from "../ceremony.ts";
import { noteHost } from "../last-passkey.ts";
import { linkBehind, linkForPhone, signInLink } from "../login-links.ts";
import {
  addPasskey,
  NOT_VERIFIED,
  registrationOptions,
  registrationSchema,
  removePasskey,
  verifyRegistration,
} from "../passkeys.ts";
import { endOtherSessions, fromForm, fromScript, passkeyed, stillPasskeyed } from "../session.ts";
import { sealedFor, tokenIn } from "../shown.ts";
import { countOtherSessions, listPasskeys, type PasskeyRow } from "../store.ts";
import { changeName, nameFrom } from "../users.ts";
import { ACCOUNT_REFUSED, ACCOUNT_WORDS } from "../words.ts";
import { PASSKEY_SCRIPT, passkeyForm } from "./passkey-form.ts";

/**
 * What people see and change of their own account, the first part of the settings: only whoever came in with a passkey,
 * not a browser that a computer signed in. On a phone /settings is the list of all parts, of which others have only this.
 */
export const accountScreen = new Hono<AppEnv>();
accountScreen.onError(inTheirWords(ACCOUNT_REFUSED));

const HERE = "/account";

accountScreen.get("/settings", passkeyed, (c) =>
  settings(c, "account", (screen) => account(c.var.work, screen), { list: true }),
);
accountScreen.get(HERE, passkeyed, (c) => settings(c, "account", (screen) => account(c.var.work, screen)));

async function account({ db, config }: Work, screen: Screen): Promise<Settings> {
  const { viewer, lang } = screen;
  const isOwner = viewer.role === "root";
  const [passkeys, others, bells] = await Promise.all([
    listPasskeys(db, viewer.userId),
    countOtherSessions(db, viewer, new Date().toISOString()),
    isOwner ? all(db, bellsOf(viewer.userId)) : [],
  ]);
  return {
    body: [
      nameSection(screen),
      passkeysSection(screen, passkeys, rpIdsOf(config)),
      browsersSection(screen, others),
      phoneSection(screen),
      isOwner && (await bellSection(screen, bells)),
    ],
    toast: saysDone(screen, { ...ACCOUNT_WORDS[lang].did, ...ALARM_WORDS[lang].did }),
    scripts: [PASSKEY_SCRIPT, ...(isOwner ? [BELL_SCRIPT] : [])],
  };
}

// --- The name ---

function nameSection(screen: Screen): Html {
  const t = ACCOUNT_WORDS[screen.lang];
  const more = { required: true, maxlength: 64, autocomplete: "name", "aria-label": t.name };
  const line = html`<div class="inline">${field({ name: "name", value: screen.viewer.name, more })}<button class="btn">${t.save}</button></div>`;
  return html`<section><h3>${t.name}</h3><p>${title(t.nameStands)}</p>${form(screen, `${HERE}/name`, {}, line)}</section>`;
}

accountScreen.post("/account/name", passkeyed, fromForm, async (c) => {
  await changeName(c.var.work, c.var.viewer.userId, nameFrom((await formFields(c)).one("name")));
  return backTo(c, HERE, "renamed");
});

// --- Passkeys ---

function passkeysSection(screen: Screen, passkeys: readonly PasskeyRow[], [own, ...former]: readonly string[]): Html {
  const { lang, clock } = screen;
  const t = ACCOUNT_WORDS[lang];
  const signsIn = (host: string | null) => host === null || host === own || former.includes(host);
  const lines = passkeys.map(({ id, label, created_at, last_used_at, rp_id }) =>
    item({
      sign: icon("key", 18),
      title: label,
      under: [
        html`${t.added} ${time(created_at, clock)}`,
        last_used_at ? html`${t.lastUsed} ${time(last_used_at, clock)}` : t.notUsed,
        rp_id && rp_id !== own && title(signsIn(rp_id) ? t.madeAt(rp_id) : t.madeElsewhere(rp_id)),
      ],
      // The last one that signs in stays: without any there is no way back in.
      acts:
        passkeys.some((other) => other.id !== id && signsIn(other.rp_id)) &&
        sure(screen, {
          does: t.remove,
          to: label,
          says: t.removesPasskey,
          action: `${HERE}/passkeys/${encodeURIComponent(id)}/remove`,
        }),
    }),
  );
  const add = passkeyForm(
    "register",
    { options: `${HERE}/passkeys/options`, verify: `${HERE}/passkeys/verify` },
    html`<button class="btn">${icon("plus", 18)}${t.addPasskey}</button>`,
  );
  return html`<section id="passkeys"><h3>${t.passkeys}</h3><p>${title(t.passkeysAre)}</p>${items(lines, t.noPasskeys)}${add}</section>`;
}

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
  const passkey = await verifyRegistration(c.var.work, ceremony, response);
  await addPasskey(c.var.work, c.var.viewer, passkey);
  noteHost(c, passkey);
  return c.json({ next: addressIn(c, HERE, "added") });
});

accountScreen.post("/account/passkeys/:id/remove", passkeyed, fromForm, async (c) => {
  await removePasskey(c.var.work, c.var.viewer, c.req.param("id"));
  return backTo(c, HERE, "removed");
});

// --- The browsers that are signed in ---

function browsersSection(screen: Screen, others: number): Html {
  const t = ACCOUNT_WORDS[screen.lang];
  const signOut = html`<button class="btn flat">${t.signOut}</button>`;
  const signOutOthers = html`<button class="btn flat">${t.signOutOthers}</button>`;
  return html`<section id="sessions"><h3>${t.signedIn}</h3>${items([
    // The answer is a screen for whoever is out.
    item({ title: t.thisBrowser, acts: form(screen, "/auth/logout", {}, signOut, { loads: true }) }),
    ...(others > 0
      ? [item({ title: t.others(others), acts: form(screen, `${HERE}/sessions/revoke-others`, {}, signOutOthers) })]
      : []),
  ])}</section>`;
}

accountScreen.post("/account/sessions/revoke-others", passkeyed, fromForm, async (c) => {
  await endOtherSessions(c.var.work, c.var.viewer);
  return backTo(c, HERE, "ended");
});

// --- A phone ---

const codeForm = (screen: Screen, says: string): Html =>
  form(screen, `${HERE}/phone-link`, {}, html`<button class="btn">${icon("phone", 18)}${says}</button>`, {
    loads: true,
  });

function phoneSection(screen: Screen): Html {
  const t = ACCOUNT_WORDS[screen.lang];
  return html`<section id="phone"><h3>${t.onPhone}</h3><p>${title(t.phoneReads)}</p>${codeForm(screen, t.showCode)}</section>`;
}

accountScreen.post("/account/phone-link", passkeyed, fromForm, async (c) => {
  const { work, viewer } = c.var;
  const token = await linkForPhone(work, viewer);
  return c.redirect(`${HERE}/phone-link/${await sealedFor(work, viewer, "phone", token)}`, 303);
});

/** The link that a code at such an address stands for, as long as it works. */
async function codeAt(work: Work, viewer: Viewer, sealed: string): Promise<string | undefined> {
  const token = await tokenIn(work, viewer, "phone", sealed);
  return token && (await linkBehind(work, token)) ? token : undefined;
}

/** The words by which the screen of a code notices that it is over (frame/fresh.browser.ts), and then says so. */
const WORKS = "works";
accountScreen.get("/account/phone-link/:sealed/pulse", stillPasskeyed, async (c) =>
  c.json({ pulse: (await codeAt(c.var.work, c.var.viewer, c.req.param("sealed"))) ? WORKS : "over" }),
);

/**
 * The screen with the code, at an address of its own (shown.ts): the browser that asked for the code finds it there again
 * for as long as it works, which is two minutes or until a phone has read it. Any other address here, and that one
 * afterwards, says that the code is over, and makes a new one. It says so by itself too, while it stays open.
 */
for (const at of ["/account/phone-link", "/account/phone-link/:sealed"])
  accountScreen.get(at, passkeyed, async (c) => {
    const { work, viewer } = c.var;
    const sealed = c.req.param("sealed") ?? "";
    const token = await codeAt(work, viewer, sealed);
    return settings(c, "account", (screen) => {
      const t = ACCOUNT_WORDS[screen.lang];
      const back = html`<p class="ways"><a class="more" href="${HERE}">${icon("back", 16)}${t.back}</a></p>`;
      if (!token)
        return {
          title: t.codeOver,
          lead: title(t.codeLasts),
          body: html`<section>${codeForm(screen, t.newCode)}${back}</section>`,
        };
      const url = signInLink(work, token);
      // Dark modules on white whatever the theme: phone cameras read that most reliably.
      const drawn = renderSVG(url, { border: 2, pixelSize: 6, whiteColor: "#ffffff", blackColor: "#000000" });
      // What is around it has the name, so that a screen reader says it once.
      const qr = drawn.replace("<svg ", '<svg aria-hidden="true" ');
      return {
        title: t.scan,
        lead: title(t.signsIn(viewer.name)),
        // A phone has read it, or its time is up: the screen shows no code that is dead.
        pulse: { now: WORKS, at: `${HERE}/phone-link/${sealed}/pulse` },
        body: html`<section><div class="qr" role="img" aria-label="${t.codeIs}">${raw(qr)}</div><details class="fold"><summary>${t.linkInstead}${icon("down", 16)}</summary>${copyLine(url, FRAME_WORDS[screen.lang])}</details>${back}</section>`,
      };
    });
  });
