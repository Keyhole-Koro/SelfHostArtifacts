import { Hono } from "hono";
import { canSeePage } from "../../access/access.ts";
import { fromScript, signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { mintContentToken, renewContentLease, signedContentClaims } from "../../render/content.ts";
import { frameSrc } from "../../render/doc.ts";
import { editing } from "../presence.ts";
import { getArtifact, getVersion, versionAuthors, versionText } from "../store.ts";
import { authorLabel } from "../who.ts";

export const frameAnswers = new Hono<AppEnv>();

/**
 * A fresh content URL. Without a lease, the source editor hands one to its frame before the last runs
 * out. With ?lease=1 it is for the paper beside a page (ui/paper-client.ts), which renews its lease
 * while it shows the page, as the viewer does for its own frame; the title is for the paper's bar.
 */
frameAnswers.get("/a/:id/token", signedIn, async (c) => {
  const id = c.req.param("id");
  const artifact = await getArtifact(c.env.DB, id);
  if (!artifact || !(await canSeePage(c.env.DB, c.get("viewer"), artifact))) return c.json({ error: "not found" }, 404);
  const version = await getVersion(c.env.DB, id, Number(c.req.query("v") ?? artifact.current_version));
  if (!version) return c.json({ error: "not found" }, 404);
  const leased = c.req.query("lease") === "1";
  const { token, exp } = await mintContentToken(
    c.env.CONTENT_TOKEN_SECRET,
    id,
    version.version,
    undefined,
    c.get("viewer").userId,
    leased,
  );
  return c.json({ src: frameSrc(token, version.entry), exp, title: artifact.title, version: version.version });
});

/**
 * The paper's download button for one of a page's PDFs. As with "Open in a new tab", the content URL
 * is made when the link is followed, so the button is not a URL that works for anyone; the browser
 * keeps the link's download name across the redirect.
 */
frameAnswers.get("/a/:id/file", signedIn, async (c) => {
  const id = c.req.param("id");
  const artifact = await getArtifact(c.env.DB, id);
  if (!artifact || !(await canSeePage(c.env.DB, c.get("viewer"), artifact))) return c.notFound();
  const version = await getVersion(c.env.DB, id, Number(c.req.query("v") ?? artifact.current_version));
  const path = c.req.query("path") ?? "";
  if (!version || !Object.hasOwn(version.files, path) || !path.toLowerCase().endsWith(".pdf")) return c.notFound();
  const { token } = await mintContentToken(
    c.env.CONTENT_TOKEN_SECRET,
    id,
    version.version,
    undefined,
    c.get("viewer").userId,
  );
  return c.redirect(`/c/${token}/${path.split("/").map(encodeURIComponent).join("/")}`, 302);
});

/**
 * The viewer page renews the lease of its frame's URL while it is open (see CONTENT_TOKEN_SECONDS).
 * Only the person the URL was made for can, and only while they may still see the page: once
 * they may not, the URL stops within ten minutes, as a token without a lease would.
 */
frameAnswers.post("/a/:id/lease", signedIn, fromScript, async (c) => {
  const id = c.req.param("id");
  const viewer = c.get("viewer");
  const body: { token?: unknown } = await c.req.json().catch(() => ({}));
  const claims =
    typeof body.token === "string" ? await signedContentClaims(c.env.CONTENT_TOKEN_SECRET, body.token) : undefined;
  if (!claims?.l || claims.a !== id || claims.u !== viewer.userId || claims.s !== undefined)
    return c.json({ error: "That is not the lease of this page." }, 400);
  const artifact = await getArtifact(c.env.DB, id);
  if (!artifact || !(await canSeePage(c.env.DB, viewer, artifact))) return c.json({ error: "not found" }, 404);
  return c.json({ exp: await renewContentLease(c.env.DB, claims.l), version: claims.v });
});

/**
 * "Open in a new tab": the content URL is made when the link is followed, so the link itself is
 * not a bearer URL that works for anyone. The browser keeps the link's #fragment across the redirect.
 */
frameAnswers.get("/a/:id/open", signedIn, async (c) => {
  const id = c.req.param("id");
  const artifact = await getArtifact(c.env.DB, id);
  if (!artifact || !(await canSeePage(c.env.DB, c.get("viewer"), artifact))) return c.notFound();
  const version = await getVersion(c.env.DB, id, Number(c.req.query("v") ?? artifact.current_version));
  if (!version) return c.notFound();
  const { token } = await mintContentToken(
    c.env.CONTENT_TOKEN_SECRET,
    id,
    version.version,
    undefined,
    c.get("viewer").userId,
  );
  return c.redirect(frameSrc(token, version.entry), 302);
});

/** A version's text as recorded when it was published, for comparing versions. */
frameAnswers.get("/a/:id/text", signedIn, async (c) => {
  const id = c.req.param("id");
  const artifact = await getArtifact(c.env.DB, id);
  if (!artifact || !(await canSeePage(c.env.DB, c.get("viewer"), artifact))) return c.json({ error: "not found" }, 404);
  const version = Number(c.req.query("v") ?? artifact.current_version);
  const text = await versionText(c.env.DB, id, version);
  if (text === undefined) return c.json({ error: "not found" }, 404);
  return c.json({ version, text });
});

/** For an open page: its latest version and who is editing it, so the viewer can say so. */
frameAnswers.get("/a/:id/state", signedIn, async (c) => {
  const id = c.req.param("id");
  const artifact = await getArtifact(c.env.DB, id);
  const viewer = c.get("viewer");
  if (!artifact || !(await canSeePage(c.env.DB, viewer, artifact))) return c.json({ error: "not found" }, 404);
  const latest = artifact.current_version;
  const [author] = await versionAuthors(c.env.DB, id);
  return c.json({ version: latest, by: authorLabel(author), editing: await editing(c.env.DB, id, viewer.userId) });
});
