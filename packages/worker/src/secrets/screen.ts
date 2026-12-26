import { type SecretStatus, secretClaimSchema } from "@rolltop/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { sameOrigin } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { forScript, Refusal } from "../core/refusal.ts";
import { jsonBody } from "../core/request.ts";
import { aloneScreen } from "../ui/alone.ts";
import { asset } from "../ui/assets.ts";
import { attributes, type Html, html } from "../ui/html.ts";
import type { Lang } from "../ui/lang.ts";
import { dayAndHour, title } from "../ui/parts.ts";
import { inTheirWords } from "../ui/refused.ts";
import { visitOf } from "../ui/screen.ts";
import script from "./secret.browser.ts?script";
import { claimSecret, NOT_A_KEY, openSecret, receiveSecret, secretBehind, statusOf } from "./secrets.ts";
import type { SecretRow } from "./store.ts";
import { SECRET_REFUSED, SECRET_WORDS } from "./words.ts";

/**
 * The recipient's side of a handoff, at /secret/:token, for whoever has the link: nobody signs in here. The screen's
 * script (secret.browser.ts) does the cryptography, and asks for the steps below. It is told where the secret stands, as
 * { status }, also when a step comes too late.
 */
export const secretScreen = new Hono<AppEnv>();
secretScreen.onError(inTheirWords(SECRET_REFUSED));

export const SECRET_SCRIPT = asset("secret.js", script);

secretScreen.use(async (c, next) => {
  await next();
  c.header("x-robots-tag", "noindex, nofollow, noarchive");
});

secretScreen.get("/:token", async (c) => {
  const row = await secretBehind(c.var.work, c.req.param("token"));
  if (!row) throw new Refusal(404, "secret_gone", "This link has expired or was used already.");
  const visit = visitOf(c);
  const t = SECRET_WORDS[visit.lang];
  const status = statusOf(row);
  const known = attributes({
    "data-id": row.id,
    "data-mode": row.mode,
    "data-status": status,
    "data-key": row.public_key,
  });
  return c.html(
    aloneScreen(visit, {
      heading: row.label,
      inner: html`<div class="handed" id="secret" tabindex="-1" aria-live="polite"${known}><noscript><p>${title(t.noscript)}</p></noscript>${atFirst(row, status, visit.lang)}</div>`,
      under: html`<p>${t.until[0]}${dayAndHour(row.expires_at, visit.clock)}${t.until[1]}</p><p>${title(t.kept)}</p>`,
      scripts: [SECRET_SCRIPT],
    }),
  );
});

/** What stands there before the script goes on: what it says anyway in most cases, so that nothing jumps. */
function atFirst({ mode }: SecretRow, status: SecretStatus, lang: Lang): Html {
  const t = SECRET_WORDS[lang];
  if (status !== "waiting" && status !== "claimed") return html`<p class="late">${t.loading}</p>`;
  return mode === "share"
    ? html`<p>${title(t.shared)}</p><form class="acts" method="dialog"><button class="btn go" autofocus>${t.open}</button></form>`
    : html`<p>${title(t.asked)}</p><p>${title(t.digits)}</p><p class="code">&nbsp;</p>`;
}

const liveLink: MiddlewareHandler<AppEnv & { Variables: { secret: SecretRow } }> = async (c, next) => {
  const row = await secretBehind(c.var.work, c.req.param("token") ?? "");
  if (!row) return c.json({ status: "gone" }, 404);
  c.set("secret", row);
  await next();
};

secretScreen.get("/:token/state", liveLink, (c) =>
  c.json({ status: statusOf(c.var.secret), public_key: c.var.secret.public_key }),
);

secretScreen.post("/:token/claim", forScript, sameOrigin, liveLink, async (c) => {
  const { public_key } = await jsonBody(c, secretClaimSchema, NOT_A_KEY);
  const { won, status } = await claimSecret(c.var.work, c.var.secret, public_key);
  return c.json({ status }, won ? 200 : 409);
});

secretScreen.get("/:token/sealed", liveLink, async (c) => {
  const envelope = await openSecret(c.var.work, c.var.secret);
  return envelope ? c.json({ envelope }) : c.json({ status: statusOf(c.var.secret) }, 409);
});

secretScreen.post("/:token/received", forScript, sameOrigin, liveLink, async (c) => {
  await receiveSecret(c.var.work, c.var.secret);
  return c.json({ status: "received" });
});
