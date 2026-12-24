import { secretClaimSchema } from "@artifact/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { raw } from "hono/html";
import { requireSameOrigin } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { forScript } from "../core/refusal.ts";
import { jsonBody } from "../core/request.ts";
import { formatTime, Page } from "../ui/layout.tsx";
import { claimSecret, NOT_A_KEY, openSecret, receiveSecret, secretBehind, statusOf } from "./secrets.ts";
import type { SecretRow } from "./store.ts";
import { languageOf, WORDS } from "./words.ts";

/**
 * The recipient's side of a handoff, at /secret/:token, for whoever has the link: nobody signs in here. The page's
 * script (client.ts) does the cryptography, and asks for the steps below. It is told where the secret stands, as
 * { status }, also when a step comes too late.
 */
type Env = AppEnv & { Variables: { secret: SecretRow } };
export const secretPages = new Hono<Env>();

secretPages.use(async (c, next) => {
  await next();
  c.header("x-robots-tag", "noindex, nofollow, noarchive");
});

const STYLES = `
.secret-items { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--border); }
.secret-items li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-2) var(--space-2); padding: var(--space-3) 0; border-bottom: 1px solid var(--border); align-items: center; }
.secret-items .name { grid-column: 1 / -1; font-weight: 600; overflow-wrap: anywhere; }
.secret-items .value { font: var(--text-sm)/1.5 var(--font-mono); background: var(--surface-2); border-radius: var(--radius-sm); padding: var(--space-2) var(--space-3); overflow-wrap: anywhere; user-select: all; min-width: 0; }
.secret-items .actions { display: flex; gap: var(--space-1); }
.secret-error { color: var(--negative); }
.secret-fp { margin-top: var(--space-3); }
`;

secretPages.get("/:token", async (c) => {
  const lang = languageOf(c.req.header("accept-language"));
  const words = WORDS[lang];
  const row = await secretBehind(c.var.work, c.req.param("token"));
  if (!row) {
    return c.html(
      <Page title={words.title} narrow lang={lang}>
        <div class="card stack">
          <h1>{words.title}</h1>
          <p>{words.gone}</p>
        </div>
      </Page>,
      404,
    );
  }
  return c.html(
    <Page title={words.title} narrow lang={lang}>
      <style>{raw(STYLES)}</style>
      <div class="card stack" id="secret" data-id={row.id} data-mode={row.mode} data-strings={JSON.stringify(words)}>
        <div>
          <h1>{row.label}</h1>
          <p class="muted small">
            {words.expires}: <time datetime={row.expires_at}>{formatTime(row.expires_at)}</time>
          </p>
        </div>
        <div id="secret-view">
          <noscript>{words.noscript}</noscript>
          <p class="muted">{words.loading}</p>
        </div>
      </div>
      <p class="muted small" style="margin-top:var(--space-4)">
        {words.about}
      </p>
      <script src="/assets/secret.js" defer></script>
    </Page>,
  );
});

const liveLink: MiddlewareHandler<Env> = async (c, next) => {
  const row = await secretBehind(c.var.work, c.req.param("token") ?? "");
  if (!row) return c.json({ status: "gone" }, 404);
  c.set("secret", row);
  await next();
};

secretPages.get("/:token/state", liveLink, (c) =>
  c.json({ status: statusOf(c.var.secret), public_key: c.var.secret.public_key }),
);

secretPages.post("/:token/claim", forScript, requireSameOrigin, liveLink, async (c) => {
  const { public_key } = await jsonBody(c, secretClaimSchema, { message: NOT_A_KEY });
  const { won, status } = await claimSecret(c.var.work, c.var.secret, public_key);
  return c.json({ status }, won ? 200 : 409);
});

secretPages.get("/:token/sealed", liveLink, async (c) => {
  const envelope = await openSecret(c.var.work, c.var.secret);
  return envelope ? c.json({ envelope }) : c.json({ status: statusOf(c.var.secret) }, 409);
});

secretPages.post("/:token/received", forScript, requireSameOrigin, liveLink, async (c) => {
  await receiveSecret(c.var.work, c.var.secret);
  return c.json({ status: "received" });
});
