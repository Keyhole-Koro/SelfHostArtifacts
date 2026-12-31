/**
 * Signing in on a site that has moved. A passkey is made for one host. Browsers can use one of a former host at the present
 * one, since that host allows it (site/moved.ts). Where a browser cannot, the passkey is used at the former host itself, at
 * /auth/former, which leads back with a link.
 *
 * A browser can be asked for the passkeys of one host at a time. Nobody has to know at which they made theirs: the screen
 * for signing in has one button, and the site chooses the host.
 */
import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { atOrigin, isFormer } from "../../core/env.ts";
import { safeNext } from "../../core/internal-path.ts";
import type { Work } from "../../core/work.ts";
import { aloneScreen } from "../../ui/alone.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { title } from "../../ui/parts.ts";
import { type Visit, visitOf } from "../../ui/screen.ts";
import { signInAddress } from "../../ui/sign-in-address.ts";
import { likeness, passkeyLabel } from "../passkeys.ts";
import { passkeysMade } from "../store.ts";
import { COMING_IN } from "../words.ts";
import { noPasskey, PASSKEY_SCRIPT, passkeyForm } from "./passkey-form.ts";

const OPTIONS = "/auth/passkey/login/options";
const verifyAt = (next: string) => `/auth/passkey/login/verify?next=${encodeURIComponent(next)}`;

/** Where the passkeys of a former host are used at that host. */
const formerLogin = (origin: string, next: string) => `${origin}/auth/former?next=${encodeURIComponent(next)}`;

const hostOf = (origin: string): string => new URL(origin).host;

/**
 * The hosts of which there are passkeys, first the one of which this browser most likely has one: `noted`, which it has made
 * or used last here, then those for which browsers like it have made some. A passkey whose host is not known may be of any,
 * and rather of a former one.
 */
async function likeliestFirst({ db, config, request }: Work, noted: string | undefined): Promise<string[]> {
  const [, ...former] = config.signInOrigins;
  if (!former.length) return [config.origin];
  const here = passkeyLabel(request.userAgent ?? "");
  const made = (await passkeysMade(db)).toSorted((a, b) => likeness(b.label, here) - likeness(a.label, here));
  const isOf = (origin: string, rpId: string | null | undefined) => atOrigin(config, origin).rpId === rpId;
  const origins = made.flatMap(({ rp_id }) =>
    [...former, config.origin].filter((origin) => rp_id === null || isOf(origin, rp_id)),
  );
  return [...new Set([...origins.filter((origin) => isOf(origin, noted)), ...origins])];
}

export interface PasskeyButtons {
  /** The one of the screen. */
  first: Html;
  /** For whoever has pressed it in vain: those for the other hosts. */
  others: Piece;
  /** For whom these find nothing either, as some password managers do: the ways to the former hosts. */
  elsewhere: Piece;
  /** The former hosts that have a button: before the script leads to one, it asks whether that is there. */
  reaches: readonly string[];
}

/** The buttons that ask for a passkey. `isQuiet`: the first has not the keys. `noted`: see `likeliestFirst`. */
export async function passkeyButtons(
  work: Work,
  { lang }: Visit,
  { next, isQuiet, noted }: { next: string; isQuiet: boolean; noted: string | undefined },
): Promise<PasskeyButtons> {
  const { config } = work;
  const t = COMING_IN[lang];
  const order = await likeliestFirst(work, noted);
  const [first = config.origin, ...others] = order;
  const former = order.filter((origin) => origin !== config.origin);

  const formFor = (origin: string, button: Html): Html => {
    const isOwn = origin === config.origin;
    const options = isOwn ? OPTIONS : `${OPTIONS}?of=${encodeURIComponent(hostOf(origin))}`;
    const instead = isOwn ? undefined : formerLogin(origin, next);
    return passkeyForm("login", { options, verify: verifyAt(next), instead }, button);
  };
  const button = isQuiet
    ? html`<button class="btn">${t.withPasskey}</button>`
    : html`<button class="btn go" autofocus>${t.withPasskey}</button>`;
  const other = (origin: string) =>
    formFor(origin, html`<button class="btn">${title(t.withPasskeyOf(hostOf(origin)))}</button>`);
  const there = (origin: string) =>
    html`<br><a href="${formerLogin(origin, next)}" data-part>${t.signInAt(hostOf(origin))}</a>`;
  return {
    first: formFor(first, button),
    others: others.length > 0 && html`<p>${title(t.looksFor(hostOf(first)))}</p>${others.map(other)}`,
    elsewhere: former.length > 0 && html`<p>${title(t.ifMade)}${former.map(there)}</p>`,
    reaches: former,
  };
}

export const formerScreens = new Hono<AppEnv>();

formerScreens.get("/former", (c, goOn) => {
  const { config } = c.var;
  if (config.signInOrigins.length === 1) return goOn();
  const next = safeNext(c.req.query("next"), config.origin);
  if (!isFormer(config)) return c.redirect(signInAddress(next));
  const visit = visitOf(c);
  const t = COMING_IN[visit.lang];
  const present = config.origins[0]!;
  const button = html`<button class="btn go" autofocus>${t.withPasskey}</button>`;
  return c.html(
    aloneScreen(visit, {
      heading: t.signIn,
      inner: html`<p>${title(t.isFormer(hostOf(present)))}</p>${passkeyForm("login", { options: OPTIONS, verify: verifyAt(next) }, button)}`,
      // The site has chosen this host for them, and may have been wrong.
      under: noPasskey(
        visit,
        html`<p><a href="${present}${signInAddress(next)}" data-part>${t.signInAt(hostOf(present))}</a></p>`,
      ),
      scripts: [PASSKEY_SCRIPT],
    }),
  );
});

// Here a screen asked, up to December 2026, whether to make a passkey of the present host. Browsers may still know the address.
formerScreens.get("/passkey-here", (c) => c.redirect(safeNext(c.req.query("next"), c.var.config.origin)));
