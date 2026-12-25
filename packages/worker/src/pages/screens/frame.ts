import { type Context, Hono } from "hono";
import { z } from "zod";
import { fromScript, signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { forScript, Refusal } from "../../core/refusal.ts";
import { mintContentToken, renewContentLease, signedContentClaims } from "../../render/content.ts";
import { frameSrc } from "../../render/doc.ts";
import { pageToSee, versionToSee } from "../pages.ts";
import { editing } from "../presence.ts";
import { versionAuthors, versionText } from "../store.ts";
import { authorLabel } from "../who.ts";

export const frameAnswers = new Hono<AppEnv>();

/** For a link that is followed now: it works for this person only, and for ten minutes. */
const tokenFor = async (c: Context<AppEnv>, page: string, version: number): Promise<string> =>
  (await mintContentToken(c.env.CONTENT_TOKEN_SECRET, page, version, undefined, c.var.viewer.userId)).token;

/**
 * A fresh content URL. Without a lease, the source editor hands one to its frame before the last runs
 * out. With ?lease=1 it is for the paper beside a page (ui/papers/load.browser.ts), which renews its lease
 * while it shows the page, as the viewer does for its own frame; the title is for the paper's bar.
 */
frameAnswers.get("/a/:id/token", signedIn, forScript, async (c) => {
  const { page, version } = await versionToSee(c.var.work, c.req.param("id"), c.req.query("v"));
  const leased = c.req.query("lease") === "1";
  const { token, exp } = await mintContentToken(
    c.env.CONTENT_TOKEN_SECRET,
    page.id,
    version.version,
    undefined,
    c.var.viewer.userId,
    leased,
  );
  return c.json({ src: frameSrc(token, version.entry), exp, title: page.title, version: version.version });
});

/**
 * The paper's download button for one of a page's PDFs. As with "Open in a new tab", the content URL
 * is made when the link is followed, so the button is not a URL that works for anyone; the browser
 * keeps the link's download name across the redirect.
 */
frameAnswers.get("/a/:id/file", signedIn, async (c) => {
  const { page, version } = await versionToSee(c.var.work, c.req.param("id"), c.req.query("v"));
  const path = c.req.query("path") ?? "";
  if (!Object.hasOwn(version.files, path) || !path.toLowerCase().endsWith(".pdf"))
    throw new Refusal(404, "not_found", "This version has no such PDF.");
  const token = await tokenFor(c, page.id, version.version);
  return c.redirect(`/c/${token}/${path.split("/").map(encodeURIComponent).join("/")}`, 302);
});

const leaseSchema = z.object({ token: z.string() });

/**
 * The viewer page renews the lease of its frame's URL while it is open (see CONTENT_TOKEN_SECONDS).
 * Only the person the URL was made for can, and only while they may still see the page: once
 * they may not, the URL stops within ten minutes, as a token without a lease would.
 */
frameAnswers.post("/a/:id/lease", signedIn, fromScript, async (c) => {
  const id = c.req.param("id");
  const asked = leaseSchema.safeParse(await c.req.json().catch(() => undefined));
  const claims = asked.success ? await signedContentClaims(c.env.CONTENT_TOKEN_SECRET, asked.data.token) : undefined;
  if (!claims?.l || claims.a !== id || claims.u !== c.var.viewer.userId || claims.s !== undefined)
    throw new Refusal(400, "bad_request", "That is not the lease of this page.");
  await pageToSee(c.var.work, id);
  return c.json({ exp: await renewContentLease(c.env.DB, claims.l), version: claims.v });
});

/**
 * "Open in a new tab": the content URL is made when the link is followed, so the link itself is
 * not a bearer URL that works for anyone. The browser keeps the link's #fragment across the redirect.
 */
frameAnswers.get("/a/:id/open", signedIn, async (c) => {
  const { page, version } = await versionToSee(c.var.work, c.req.param("id"), c.req.query("v"));
  return c.redirect(frameSrc(await tokenFor(c, page.id, version.version), version.entry), 302);
});

/** A version's text as recorded when it was published, for comparing versions. */
frameAnswers.get("/a/:id/text", signedIn, forScript, async (c) => {
  const { page, version } = await versionToSee(c.var.work, c.req.param("id"), c.req.query("v"));
  return c.json({ version: version.version, text: await versionText(c.env.DB, page.id, version.version) });
});

/** For an open page: its latest version and who is editing it, so the viewer can say so. */
frameAnswers.get("/a/:id/state", signedIn, forScript, async (c) => {
  const page = await pageToSee(c.var.work, c.req.param("id"));
  const [[author], others] = await Promise.all([
    versionAuthors(c.env.DB, page.id, 1),
    editing(c.env.DB, page.id, c.var.viewer.userId),
  ]);
  return c.json({ version: page.current_version, by: authorLabel(author), editing: others });
});
