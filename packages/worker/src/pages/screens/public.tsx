import { type Context, Hono } from "hono";
import { raw } from "hono/html";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { audit } from "../../core/audit.ts";
import { mintContentToken, renewContentLease, SANDBOX_FLAGS, signedContentClaims } from "../../render/content.ts";
import { frameSrc } from "../../render/doc.ts";
import { START_FRAME } from "../../render/frame.ts";
import { Time, TOKENS } from "../../ui/layout.tsx";
import { newShareNonce, shareActive, shareExpiry, shareKeyValid } from "../share.ts";
import { type ArtifactRow, clearShare, getArtifact, getVersion, setShare } from "../store.ts";
import { VIEWER_STYLES } from "./viewer-styles.ts";

export const publicScreens = new Hono<AppEnv>();

async function shareAction(c: Context<AppEnv>, mode: "open" | "reset" | "off") {
  const id = c.req.param("id")!;
  const artifact = await getArtifact(c.env.DB, id);
  if (!artifact) return c.notFound();
  const expiresAt = shareExpiry();
  if (mode === "off") {
    await clearShare(c.env.DB, id);
    await audit(c.var.work, "share.disable", { type: "artifact", id });
  } else {
    // "open" keeps a live link's URL and only moves its expiry; otherwise a new URL is made.
    const keep = mode === "open" && shareActive(artifact);
    await setShare(c.env.DB, id, keep ? artifact.share_nonce! : newShareNonce(), expiresAt);
    await audit(
      c.var.work,
      keep ? "share.extend" : mode === "reset" ? "share.reset" : "share.enable",
      { type: "artifact", id },
      { metadata: { expires_at: expiresAt } },
    );
  }
  return c.redirect(`/a/${id}?share=1`, 303);
}

publicScreens.post("/a/:id/share", onlyOwner, fromForm, (c) => shareAction(c, "open"));
publicScreens.post("/a/:id/share/reset", onlyOwner, fromForm, (c) => shareAction(c, "reset"));
publicScreens.post("/a/:id/share/off", onlyOwner, fromForm, (c) => shareAction(c, "off"));

/** Looks up a live public link; undefined for a wrong key, a turned-off or expired link, or a deleted artifact. */
async function sharedArtifact(c: Context<AppEnv>) {
  const artifact = await getArtifact(c.env.DB, c.req.param("id")!);
  if (!artifact || !(await shareKeyValid(c.env.CONTENT_TOKEN_SECRET, artifact, c.req.param("key")!))) return undefined;
  return artifact as ArtifactRow & { share_nonce: string; share_expires_at: string };
}

function noIndex(c: Context<AppEnv>) {
  c.header("x-robots-tag", "noindex, nofollow, noarchive");
}

const LINK_GONE = "This link has expired or was turned off. Ask the person who sent it for a new one.";

publicScreens.get("/s/:id/:key", async (c) => {
  noIndex(c);
  const artifact = await sharedArtifact(c);
  if (!artifact) return c.text(LINK_GONE, 404);
  const version = await getVersion(c.env.DB, artifact.id, artifact.current_version);
  if (!version) return c.text(LINK_GONE, 404);
  // As on the viewer page, the frame keeps this URL while the page is open and renews its lease.
  const { token, exp } = await mintContentToken(
    c.env.CONTENT_TOKEN_SECRET,
    artifact.id,
    version.version,
    artifact.share_nonce,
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
        <title>{artifact.title}</title>
        <style>{raw(TOKENS + VIEWER_STYLES)}</style>
      </head>
      <body>
        <div class="bar">
          <span class="title">{artifact.title}</span>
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
        <iframe id="frame" src={src} sandbox={SANDBOX_FLAGS} title={artifact.title} />
        <script nonce={c.get("nonce")}>{raw(START_FRAME)}</script>
        <script nonce={c.get("nonce")}>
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
publicScreens.post("/s/:id/:key/lease", async (c) => {
  noIndex(c);
  const artifact = await sharedArtifact(c);
  if (!artifact) return c.json({ error: LINK_GONE }, 404);
  const body: { token?: unknown } = await c.req.json().catch(() => ({}));
  const claims =
    typeof body.token === "string" ? await signedContentClaims(c.env.CONTENT_TOKEN_SECRET, body.token) : undefined;
  if (!claims?.l || claims.a !== artifact.id || claims.s !== artifact.share_nonce)
    return c.json({ error: "That is not the lease of this page." }, 400);
  return c.json({ exp: await renewContentLease(c.env.DB, claims.l) });
});

/** "Open in a new tab" on a public page: a fresh content URL of the latest version. */
publicScreens.get("/s/:id/:key/open", async (c) => {
  noIndex(c);
  const artifact = await sharedArtifact(c);
  if (!artifact) return c.text(LINK_GONE, 404);
  const version = await getVersion(c.env.DB, artifact.id, artifact.current_version);
  if (!version) return c.text(LINK_GONE, 404);
  const { token } = await mintContentToken(
    c.env.CONTENT_TOKEN_SECRET,
    artifact.id,
    version.version,
    artifact.share_nonce,
  );
  return c.redirect(frameSrc(token, version.entry), 302);
});

/** A fresh content URL. Public pages opened before their frames had leases reload their frame with it. */
publicScreens.get("/s/:id/:key/token", async (c) => {
  noIndex(c);
  const artifact = await sharedArtifact(c);
  if (!artifact) return c.json({ error: LINK_GONE }, 404);
  const version = await getVersion(c.env.DB, artifact.id, artifact.current_version);
  if (!version) return c.json({ error: LINK_GONE }, 404);
  const { token, exp } = await mintContentToken(
    c.env.CONTENT_TOKEN_SECRET,
    artifact.id,
    version.version,
    artifact.share_nonce,
  );
  return c.json({ src: frameSrc(token, version.entry), exp });
});
