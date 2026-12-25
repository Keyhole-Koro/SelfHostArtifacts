import { z } from "zod";

/**
 * How a computer comes to the site, and how it lets its user in. `artifact login` sends the computer's public key and gets
 * a code, which the owner approves in a browser. `artifact open` asks for a link that signs a browser in, once.
 */

/** POST /api/v1/devices/pair */
export const pairStartSchema = z.object({
  name: z.string().trim().min(1).max(64),
  public_key: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "public_key must be a raw Ed25519 key in base64url"),
});
export type PairStart = z.infer<typeof pairStartSchema>;

export interface PairStartResponse {
  code: string;
  approve_url: string;
  expires_at: string;
}

/** GET /api/v1/devices/pair/:code */
export type PairPollResponse =
  { status: "pending" } | { status: "approved"; device_id: string } | { status: "denied" } | { status: "expired" };

/** POST /api/v1/login-links */
export const loginLinkSchema = z.object({
  /** Where the browser goes then, on this site. */
  next: z.string().max(2000).optional(),
});

export interface LoginLinkResponse {
  url: string;
  /** In seconds. */
  expires_in: number;
}
