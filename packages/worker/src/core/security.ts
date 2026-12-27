import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "./app.ts";
import { randomToken } from "./encoding.ts";

/**
 * Headers for our own pages (index.ts says which those are): no framing by others, scripts only from
 * this origin (/assets/*) or inline with this response's nonce.
 */
export const pageSecurity: MiddlewareHandler<AppEnv> = async (c, next) => {
  const nonce = randomToken();
  c.set("nonce", nonce);
  await next();
  const { reaches = [] } = c.var;
  c.header(
    "content-security-policy",
    [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      ...(reaches.length ? [`connect-src 'self' ${reaches.join(" ")}`] : []),
      "frame-src 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
    ].join("; "),
  );
  c.header("x-frame-options", "DENY");
  c.header("x-content-type-options", "nosniff");
  c.header("referrer-policy", "same-origin");
  c.header("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  c.header("cache-control", "private, no-store");
};
