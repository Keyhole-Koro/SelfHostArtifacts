import { Hono, type MiddlewareHandler } from "hono";
import { raw } from "hono/html";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { forScript, Refusal } from "../../core/refusal.ts";
import { mintContentToken, renewContentLease, SANDBOX_FLAGS, signedContentClaims } from "../../render/content.ts";
import { frameSrc } from "../../render/doc.ts";
import { START_FRAME } from "../../render/frame.ts";
import { Time, TOKENS } from "../../ui/layout.tsx";
import { closeLink, openLink, sharedPage, sharedVersion } from "../share.ts";
import { VIEWER_STYLES } from "./viewer-styles.ts";

export const publicScreens = new Hono<AppEnv>();

publicScreens.post("/a/:id/share", onlyOwner, fromForm, async (c) => {
  await openLink(c.var.work, c.req.param("id"));
  return c.redirect(`/a/${c.req.param("id")}?share=1`, 303);
});

publicScreens.post("/a/:id/share/reset", onlyOwner, fromForm, async (c) => {
  await openLink(c.var.work, c.req.param("id"), { anew: true });
  return c.redirect(`/a/${c.req.param("id")}?share=1`, 303);
});

publicScreens.post("/a/:id/share/off", onlyOwner, fromForm, async (c) => {
  await closeLink(c.var.work, c.req.param("id"));
  return c.redirect(`/a/${c.req.param("id")}?share=1`, 303);
});

/** Search engines leave out what somebody was sent a link to, also after the link was turned off. */
const unlisted: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.header("x-robots-tag", "noindex, nofollow, noarchive");
  await next();
};

publicScreens.get("/s/:id/:key", unlisted, async (c) => {
  const { page, version } = await sharedVersion(c.var.work, c.req.param("id"), c.req.param("key"));
  // As on the viewer page, the frame keeps this URL while the page is open and renews its lease.
  const { token, exp } = await mintContentToken(
    c.env.CONTENT_TOKEN_SECRET,
    page.id,
    version.version,
    page.share_nonce,
    undefined,
    true,
  );
  const src = frameSrc(token, version.entry);
  return c.html(
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{page.title}</title>
        <style>{raw(TOKENS + VIEWER_STYLES)}</style>
      </head>
      <body>
        <div class="bar">
          <span class="title">{page.title}</span>
          <span class="meta">
            Updated <Time iso={version.created_at} />
          </span>
          <span class="spacer" />
          <a
            id="open"
            href={`${c.req.path}/open`}
            target="_blank"
            rel="noopener noreferrer"
            class="tool"
            title="Open in a new tab"
          >
            ↗ <span class="label">Open</span>
          </a>
        </div>
        <iframe id="frame" src={src} sandbox={SANDBOX_FLAGS} title={page.title} />
        <script nonce={c.var.nonce}>{raw(START_FRAME)}</script>
        <script nonce={c.var.nonce}>
          {raw(`
if (location.hash) document.getElementById("open").href += location.hash;
const lease = { url: location.pathname + "/lease", token: ${JSON.stringify(token)}, exp: ${exp} };
async function refresh() {
  if (Date.now() / 1000 < lease.exp - 120) return;
  try {
    const res = await fetch(lease.url, { method: "POST", credentials: "omit", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: lease.token }) });
    if (res.ok) lease.exp = (await res.json()).exp;
  } catch {}
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
window.addEventListener("focus", refresh);
setInterval(refresh, 60000);`)}
        </script>
      </body>
    </html>,
  );
});

/** Renews the lease of a public page's frame URL. It still stops at once when the link is turned off. */
publicScreens.post("/s/:id/:key/lease", unlisted, forScript, async (c) => {
  const page = await sharedPage(c.var.work, c.req.param("id"), c.req.param("key"));
  const body: { token?: unknown } | null = await c.req.json().catch(() => null);
  const claims =
    typeof body?.token === "string" ? await signedContentClaims(c.env.CONTENT_TOKEN_SECRET, body.token) : undefined;
  if (!claims?.l || claims.a !== page.id || claims.s !== page.share_nonce)
    throw new Refusal(400, "bad_lease", "That is not the lease of this page.");
  return c.json({ exp: await renewContentLease(c.env.DB, claims.l) });
});

/** "Open in a new tab" on a public page: a fresh content URL of the latest version. */
publicScreens.get("/s/:id/:key/open", unlisted, async (c) => {
  const { page, version } = await sharedVersion(c.var.work, c.req.param("id"), c.req.param("key"));
  const { token } = await mintContentToken(c.env.CONTENT_TOKEN_SECRET, page.id, version.version, page.share_nonce);
  return c.redirect(frameSrc(token, version.entry), 302);
});

/** A fresh content URL. Public pages opened before their frames had leases reload their frame with it. */
publicScreens.get("/s/:id/:key/token", unlisted, forScript, async (c) => {
  const { page, version } = await sharedVersion(c.var.work, c.req.param("id"), c.req.param("key"));
  const { token, exp } = await mintContentToken(c.env.CONTENT_TOKEN_SECRET, page.id, version.version, page.share_nonce);
  return c.json({ src: frameSrc(token, version.entry), exp });
});
