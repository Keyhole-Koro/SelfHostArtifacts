import {
  CONTENT_HASH_HEADER,
  canonicalRequest,
  EMPTY_SHA256,
  MAX_CLOCK_SKEW_SECONDS,
  parseSignatureHeader,
  SHA256_HEX,
  type SignatureParams,
} from "@artifact/shared";
import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "../core/app.ts";
import { fromBase64url, sha256Hex, utf8 } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { actAs } from "../core/work.ts";
import { deviceById, isFirstTime, markDeviceUsed } from "./store.ts";

const MAX_JSON_BODY_BYTES = 1024 * 1024;

/** Only for a paired computer, which signs each request with its key (packages/shared/src/signature.ts). */
export function requireDevice(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const signature = parseSignatureHeader(c.req.header("authorization"));
    if (!signature)
      throw new Refusal(401, "unauthenticated", "This request is not signed. Run `artifact login` first.");
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - signature.ts) > MAX_CLOCK_SKEW_SECONDS)
      throw new Refusal(
        401,
        "clock_skew",
        "The request timestamp is more than 5 minutes off. Check this computer's clock.",
      );
    const device = await deviceById(c.env.DB, signature.key);
    if (!device || device.revoked_at)
      throw new Refusal(
        401,
        "unknown_device",
        "This device is not registered or was revoked. Run `artifact login` again.",
      );
    const { id, name, user_id } = device;
    if (!(await isSigned(c, signature, await bodyHash(c), device.public_key)))
      throw new Refusal(401, "bad_signature", "The request signature is invalid.");
    // A signature counts once. It is remembered for longer than the clocks may differ.
    const forgotten = new Date((now + MAX_CLOCK_SKEW_SECONDS * 2) * 1000).toISOString();
    if (!(await isFirstTime(c.env.DB, `${id}:${signature.nonce}`, forgotten)))
      throw new Refusal(401, "replayed", "This request was already received.");

    c.var.work.later("device: last used", () => markDeviceUsed(c.env.DB, id, new Date().toISOString()));
    c.set("device", { id, name, userId: user_id });
    actAs(c, { type: "device", id, name });
    await next();
  };
}

/** The hash of the body that the request declares, after a look at whether it is that of the body. */
async function bodyHash(c: Context<AppEnv>): Promise<string> {
  const declared = c.req.header(CONTENT_HASH_HEADER)?.toLowerCase() ?? EMPTY_SHA256;
  if (!SHA256_HEX.test(declared))
    throw new Refusal(400, "bad_content_hash", `${CONTENT_HASH_HEADER} must be a hex sha256`);
  // A file goes straight into R2, which compares it with the hash in the address. Everything else is small, and read here.
  const inAddress = c.req.method === "PUT" ? /^\/api\/v1\/blobs\/([0-9a-f]{64})$/.exec(c.req.path)?.[1] : undefined;
  if (inAddress) {
    if (declared !== inAddress)
      throw new Refusal(400, "bad_content_hash", "The content hash does not match the blob path.");
    return declared;
  }
  const tooLarge = () => new Refusal(413, "too_large", "The request body is larger than 1MB.");
  if (Number(c.req.header("content-length") ?? 0) > MAX_JSON_BODY_BYTES) throw tooLarge();
  const body = new Uint8Array(await c.req.raw.clone().arrayBuffer());
  if (body.length > MAX_JSON_BODY_BYTES) throw tooLarge();
  if ((await sha256Hex(body)) !== declared)
    throw new Refusal(400, "bad_content_hash", "The body does not match its declared hash.");
  return declared;
}

async function isSigned(
  c: Context<AppEnv>,
  { ts, nonce, sig }: SignatureParams,
  hash: string,
  publicKey: string,
): Promise<boolean> {
  const { pathname, search } = new URL(c.req.url);
  const message = utf8(canonicalRequest(c.req.method, pathname + search, ts, nonce, hash));
  try {
    const key = await crypto.subtle.importKey("raw", fromBase64url(publicKey), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, fromBase64url(sig), message);
  } catch {
    // Not base64url, or not a key.
    return false;
  }
}
