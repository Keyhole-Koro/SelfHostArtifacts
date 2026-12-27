import { Hono, type MiddlewareHandler } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { forScript, Refusal } from "../../core/refusal.ts";
import { mintContentToken, renewContentLease, signedContentClaims } from "../../render/content.ts";
import { frameSrc } from "../../render/doc.ts";
import { documentOf } from "../../ui/document.ts";
import { html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { time } from "../../ui/parts.ts";
import { inTheirWords } from "../../ui/refused.ts";
import { visitOf } from "../../ui/screen.ts";
import { PAGE_WORDS, PUBLIC_REFUSED } from "../page-words.ts";
import { sharedPage, sharedVersion, sharePath } from "../share.ts";
import { PUBLIC_SCRIPT } from "./page-scripts.ts";
import { stage } from "./stage.ts";

export const publicScreens = new Hono<AppEnv>();
publicScreens.onError(inTheirWords(PUBLIC_REFUSED));

/** Search engines leave out what somebody was sent a link to, also after the link was turned off. */
const unlisted: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.header("x-robots-tag", "noindex, nofollow, noarchive");
  await next();
};

/** A page by its public link: a line that says which one it is, and the page. Of the site there is nothing else. */
publicScreens.get("/s/:id/:key", unlisted, async (c) => {
  const { id, key } = c.req.param();
  const { page, version } = await sharedVersion(c.var.work, id, key);
  const opens = { page: page.id, version: version.version, share: page.share_nonce, leased: true };
  const { token } = await mintContentToken(c.env.CONTENT_TOKEN_SECRET, opens);
  const visit = visitOf(c);
  const t = PAGE_WORDS[visit.lang];
  const at = sharePath(id, key);
  const shown = stage({ at, page, version: version.version, src: frameSrc(token, version.entry) });
  return c.html(
    documentOf(visit, {
      title: page.title,
      scripts: [PUBLIC_SCRIPT],
      body: html`<div class="shared"><header><h1 dir="auto">${page.title}</h1><small>${t.updated} ${time(version.created_at, visit.clock)}</small><a class="tool text" href="${at}/open" target="_blank" rel="noopener noreferrer" data-with-place>${icon("out", 20)}<span>${t.newTab}</span></a></header><main>${shown}</main></div>`,
    }),
  );
});

/** Keeps the frame of an open public page open. When the link is turned off it still ends at once. */
publicScreens.post("/s/:id/:key/lease", unlisted, forScript, async (c) => {
  const page = await sharedPage(c.var.work, c.req.param("id"), c.req.param("key"));
  const body: { token?: unknown } | null = await c.req.json().catch(() => null);
  const claims =
    typeof body?.token === "string" ? await signedContentClaims(c.env.CONTENT_TOKEN_SECRET, body.token) : undefined;
  if (!claims?.l || claims.a !== page.id || claims.s !== page.share_nonce)
    throw new Refusal(400, "bad_lease", "That is not the lease of this page.");
  return c.json({ exp: await renewContentLease(c.env.DB, claims.l) });
});

/** The page in a tab of its own: a fresh address of the latest version, which the link itself does not give away. */
publicScreens.get("/s/:id/:key/open", unlisted, async (c) => {
  const { page, version } = await sharedVersion(c.var.work, c.req.param("id"), c.req.param("key"));
  const opens = { page: page.id, version: version.version, share: page.share_nonce };
  const { token } = await mintContentToken(c.env.CONTENT_TOKEN_SECRET, opens);
  return c.redirect(frameSrc(token, version.entry), 302);
});

/** A fresh address of the latest version. Public pages that were opened before frames had leases load anew with it. */
publicScreens.get("/s/:id/:key/token", unlisted, forScript, async (c) => {
  const { page, version } = await sharedVersion(c.var.work, c.req.param("id"), c.req.param("key"));
  const opens = { page: page.id, version: version.version, share: page.share_nonce };
  const { token, exp } = await mintContentToken(c.env.CONTENT_TOKEN_SECRET, opens);
  return c.json({ src: frameSrc(token, version.entry), exp });
});
