import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../core/app.ts";
import type { PasskeyRow } from "./store.ts";

/**
 * On a site that has moved, a browser keeps of which host the passkey is that it made or used last. It is asked for one of
 * that host first the next time (screens/former.ts). That outlives the session, and says nothing about who somebody is.
 */

const COOKIE = "__Host-codesk_passkey_of";
/** Browsers keep none for longer. */
const SECONDS = 400 * 24 * 60 * 60;

export function noteHost(c: Context<AppEnv>, { rp_id }: Pick<PasskeyRow, "rp_id">): void {
  if (rp_id === null || c.var.config.signInOrigins.length === 1) return;
  setCookie(c, COOKIE, rp_id, { path: "/", secure: true, httpOnly: true, sameSite: "Strict", maxAge: SECONDS });
}

export const notedHost = (c: Context<AppEnv>): string | undefined => getCookie(c, COOKIE);
