/** The pictures of issues, at /issues/files. */
import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { PICTURE_TYPES } from "../../core/pictures.ts";
import { findPicture } from "../files.ts";

export const issueFiles = new Hono<AppEnv>();

issueFiles.get("/:name{[0-9a-f]{64}\\.[a-z]+}", signedIn, async (c) => {
  const [sha256, kind] = c.req.param("name").split(".");
  const file = await findPicture(c.var.work, sha256!);
  return file ? pictureResponse(file, kind!) : c.notFound();
});

/** A picture, for an <img>: opened by itself, it is a document that may do nothing. */
export const pictureResponse = (file: R2ObjectBody, kind: string): Response =>
  new Response(file.body, {
    headers: {
      "content-type": PICTURE_TYPES[kind] ?? "application/octet-stream",
      "content-length": String(file.size),
      "cache-control": "private, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'; sandbox",
      "cross-origin-resource-policy": "same-origin",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  });
