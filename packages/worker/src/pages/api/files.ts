import { type BlobCheckResponse, MAX_FILE_BYTES, MAX_FILES_PER_VERSION, SHA256_HEX } from "@artifact/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { jsonBody } from "../../core/request.ts";
import { blobKey } from "../blobs.ts";

export const filesApi = new Hono<AppEnv>();

const checkSchema = z.object({ hashes: z.array(z.string().regex(SHA256_HEX)).max(MAX_FILES_PER_VERSION) });

filesApi.post("/blobs/check", async (c) => {
  const asked = await jsonBody(c, checkSchema);
  const unique = [...new Set(asked.hashes)];
  const heads = await Promise.all(unique.map((h) => c.env.BLOBS.head(blobKey(h))));
  return c.json<BlobCheckResponse>({ missing: unique.filter((_, i) => !heads[i]) });
});

filesApi.put("/blobs/:sha256{[0-9a-f]{64}}", async (c) => {
  const sha256 = c.req.param("sha256");
  const length = Number(c.req.header("content-length"));
  if (!Number.isSafeInteger(length) || length < 0) {
    throw new Refusal(411, "length_required", "Send Content-Length with the file.");
  }
  if (length > MAX_FILE_BYTES) {
    throw new Refusal(413, "too_large", `A file may be at most 25MB; this one is ${Math.ceil(length / 1048576)}MB.`);
  }
  if (await c.env.BLOBS.head(blobKey(sha256))) return c.body(null, 204);
  try {
    // Streamed without reading it here; R2 rejects the write if the bytes do not hash to sha256.
    await c.env.BLOBS.put(blobKey(sha256), c.req.raw.body ?? new Uint8Array(), { sha256 });
  } catch {
    throw new Refusal(400, "bad_content_hash", "The file does not match its sha256.");
  }
  return c.body(null, 201);
});
