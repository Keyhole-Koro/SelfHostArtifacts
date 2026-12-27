/**
 * Signing in on a site that has moved. A passkey is made for one host. Browsers can use one of a former host at the present
 * one, since that host allows it (site/moved.ts). Where a browser cannot, the passkey is used at the former host itself, at
 * /auth/former, which leads back with a link. Whoever came in with such a passkey is told once that a new one is good.
 */
import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { atOrigin, type Config, isFormer } from "../../core/env.ts";
import { safeNext } from "../../core/internal-path.ts";
import type { Work } from "../../core/work.ts";
import { aloneScreen } from "../../ui/alone.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { title } from "../../ui/parts.ts";
import { type Visit, visitOf } from "../../ui/screen.ts";
import { signInAddress } from "../../ui/sign-in-address.ts";
import { passkeyed } from "../session.ts";
import { listPasskeys, markTold, type PasskeyRow, passkeyHosts } from "../store.ts";
import { COMING_IN } from "../words.ts";
import { PASSKEY_SCRIPT, passkeyForm } from "./passkey-form.ts";

const OPTIONS = "/auth/passkey/login/options";
const verifyAt = (next: string) => `/auth/passkey/login/verify?next=${encodeURIComponent(next)}`;

/** Where the passkeys of a former host are used at that host. */
const formerLogin = (origin: string, next: string) => `${origin}/auth/former?next=${encodeURIComponent(next)}`;

const hostOf = (origin: string): string => new URL(origin).host;

export interface PasskeyButtons {
  /** What has to be known before one of several is pressed. */
  says: Piece;
  forms: Piece;
  /** The ways to the former hosts, for whoever has pressed them in vain. */
  elsewhere: Piece;
  /** The former hosts that have a button: before the script leads to one, it asks whether that is there. */
  reaches: readonly string[];
}

/**
 * The buttons that ask for a passkey: one for each host of which there may be one, as a browser can be asked for those of one
 * host at a time. First stands the present one as soon as an owner has a passkey of it. `isQuiet`: none has the keys.
 */
export async function passkeyButtons(
  { db, config }: Work,
  { lang }: Visit,
  next: string,
  isQuiet: boolean,
): Promise<PasskeyButtons> {
  const t = COMING_IN[lang];
  const [, ...former] = config.signInOrigins;
  const there = former.length ? await passkeyHosts(db) : [];
  const has = former.filter((origin) =>
    there.some(({ rp_id }) => rp_id === null || rp_id === atOrigin(config, origin).rpId),
  );
  const ownFirst = there.some(({ rp_id, owner }) => owner && rp_id === config.rpId);
  const order = ownFirst ? [config.origin, ...has] : [...has, config.origin];

  const forms = order.map((origin, i) => {
    const isOwn = origin === config.origin;
    const says = has.length ? title(t.withPasskeyOf(hostOf(origin))) : t.withPasskey;
    const button =
      isQuiet || i > 0
        ? html`<button class="btn">${says}</button>`
        : html`<button class="btn go" autofocus>${says}</button>`;
    const options = isOwn ? OPTIONS : `${OPTIONS}?of=${encodeURIComponent(hostOf(origin))}`;
    const instead = isOwn ? undefined : formerLogin(origin, next);
    return passkeyForm("login", { options, verify: verifyAt(next), instead }, button);
  });
  return {
    says: has.length > 0 && html`<p>${title(t.alsoAt(has.map(hostOf)))}</p>`,
    forms,
    elsewhere: former.map(
      (origin) =>
        html`<p>${title(t.ifMadeAt(hostOf(origin)))}<br><a href="${formerLogin(origin, next)}" data-part>${t.signInAt(hostOf(origin))}</a></p>`,
    ),
    reaches: has,
  };
}

/** The host for which new passkeys are made, also when this is asked at a former one. */
const presentRpId = (config: Config): string => atOrigin(config, config.origins[0]!).rpId;

/** Where somebody goes on to who has signed in with this passkey: `next`, or first to what they are told once. */
export async function goingOnTo({ db, config }: Work, passkey: PasskeyRow, next: string): Promise<string> {
  if (config.signInOrigins.length === 1 || passkey.told_for === presentRpId(config)) return next;
  return (await usesFormer({ db, config }, passkey.user_id))
    ? `/auth/passkey-here?next=${encodeURIComponent(next)}`
    : next;
}

/** The former host whose passkey somebody has used last, while they have none of the present host. */
async function usesFormer({ db, config }: Pick<Work, "db" | "config">, userId: string): Promise<string | undefined> {
  const [, ...former] = config.signInOrigins;
  const theirs = await listPasskeys(db, userId);
  if (theirs.some(({ rp_id }) => rp_id === presentRpId(config))) return undefined;
  const [last] = theirs
    .filter(({ rp_id }) => rp_id !== null)
    .sort((a, b) => (b.last_used_at ?? "").localeCompare(a.last_used_at ?? ""));
  const origin = former.find((one) => atOrigin(config, one).rpId === last?.rp_id);
  return origin && hostOf(origin);
}

export const formerScreens = new Hono<AppEnv>();

formerScreens.get("/former", (c, goOn) => {
  const { config } = c.var;
  if (config.signInOrigins.length === 1) return goOn();
  const next = safeNext(c.req.query("next"), config.origin);
  if (!isFormer(config)) return c.redirect(signInAddress(next));
  const visit = visitOf(c);
  const t = COMING_IN[visit.lang];
  const button = html`<button class="btn go" autofocus>${t.withPasskey}</button>`;
  return c.html(
    aloneScreen(visit, {
      heading: t.signIn,
      inner: html`<p>${title(t.isFormer(hostOf(config.origins[0]!)))}</p>${passkeyForm("login", { options: OPTIONS, verify: verifyAt(next) }, button)}`,
      scripts: [PASSKEY_SCRIPT],
    }),
  );
});

formerScreens.get("/passkey-here", passkeyed, async (c) => {
  const { work, viewer, config } = c.var;
  if (config.signInOrigins.length === 1) return c.notFound();
  const next = safeNext(c.req.query("next"), config.origin);
  const isTold = (await listPasskeys(work.db, viewer.userId)).every(({ told_for }) => told_for === config.rpId);
  const host = isTold ? undefined : await usesFormer(work, viewer.userId);
  if (!host) return c.redirect(next);
  await markTold(work.db, viewer.userId, config.rpId);
  const visit = visitOf(c);
  const t = COMING_IN[visit.lang];
  const acts: Html = html`<p class="acts"><button class="btn go" autofocus>${t.createPasskey}</button><a class="btn" href="${next}" data-part>${t.later}</a></p>`;
  const verify = `/account/passkeys/verify?next=${encodeURIComponent(next)}`;
  return c.html(
    aloneScreen(visit, {
      heading: t.newPasskey(config.host),
      inner: html`<p>${title(t.usedFormer(host))}</p><p>${title(t.whyNew(config.host, host))}</p>${passkeyForm("register", { options: "/account/passkeys/options", verify }, acts)}`,
      csrf: viewer.csrf,
      scripts: [PASSKEY_SCRIPT],
    }),
  );
});
