import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { formFields } from "../../core/request.ts";
import { type Alone, aloneScreen } from "../../ui/alone.ts";
import { html } from "../../ui/html.ts";
import { time, title, withCommand } from "../../ui/parts.ts";
import { type Screen, screenOf } from "../../ui/screen.ts";
import { FRAME_WORDS } from "../../ui/words.ts";
import { approve, deny, isWaiting, pairingNamed } from "../pairing.ts";
import { fromForm, onlyOwner } from "../session.ts";
import type { PairingRow } from "../store.ts";
import { CONNECTING } from "../words.ts";

/** Where the owner lets a computer in. The address comes from `artifact login`, with the code that it shows. */
export const pairingScreen = new Hono<AppEnv>();

const LOGIN = "artifact login";

pairingScreen.get("/pair/:code", onlyOwner, async (c) => {
  const screen = screenOf(c);
  const pairing = await pairingNamed(c.var.work, c.req.param("code"));
  const alone = isWaiting(pairing) ? asks(screen, pairing) : decided(screen, pairing);
  return c.html(aloneScreen(screen, alone), pairing ? 200 : 404);
});

function asks({ viewer, lang, clock }: Screen, { code, name, requested_ip, expires_at }: PairingRow): Alone {
  const t = CONNECTING[lang];
  return {
    heading: t.asks,
    inner: html`<p>${title(t.may)}</p><p>${title(t.sameCode)}</p><p class="code">${code}</p>
<dl class="props"><div><dt>${t.computer}</dt><dd>${name}</dd></div><div><dt>${t.from}</dt><dd>${requested_ip}</dd></div><div><dt>${t.until}</dt><dd>${time(expires_at, clock)}</dd></div></dl>
<form class="acts" method="post" action="/pair/${code}"><input type="hidden" name="csrf" value="${viewer.csrf}"><button class="btn" name="decision" value="deny">${t.refuse}</button><button class="btn go" name="decision" value="approve">${t.connect}</button></form>`,
    under: html`<p>${withCommand(LOGIN, t.notYou)}</p>`,
  };
}

/** How it stands when there is nothing to decide any more. */
function decided({ lang }: Screen, pairing: PairingRow | undefined): Alone {
  const t = CONNECTING[lang];
  const [heading, says] =
    pairing?.status === "approved"
      ? [t.connected(pairing.name), title(t.goBack)]
      : pairing?.status === "denied"
        ? [t.refused, withCommand(LOGIN, t.mayNothing(pairing.name))]
        : [t.ended, withCommand(LOGIN, t.lasts)];
  return {
    heading,
    inner: html`<p>${says}</p><p class="acts"><a class="btn" href="/">${FRAME_WORDS[lang].home}</a></p>`,
  };
}

pairingScreen.post("/pair/:code", onlyOwner, fromForm, async (c) => {
  const { work, viewer } = c.var;
  const pairing = await pairingNamed(work, c.req.param("code"));
  if (isWaiting(pairing)) {
    if ((await formFields(c)).one("decision") === "approve") await approve(work, pairing, viewer.userId);
    else await deny(work, pairing);
  }
  return c.redirect(c.req.path, 303); // which says how it stands, whoever has decided
});
