import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../core/app.ts";
import { sign, verify } from "../core/signed.ts";

/**
 * A browser gets a challenge, has a passkey sign it, and sends the answer. Between the two, what it was asked is in a
 * signed cookie: the database gets nothing from people who have not shown yet who they are.
 */

const COOKIE = "__Host-artifact_webauthn";
const SECONDS = 5 * 60;

/** To sign in with a passkey that the site knows, or to make one: for this user, or for whoever has an invite. */
type Task = { kind: "login" } | { kind: "register"; userId: string; name: string; inviteHash?: string };
export type Ceremony = Task & { challenge: string; exp: number };

export async function beginCeremony(c: Context<AppEnv>, task: Task, challenge: string): Promise<void> {
  const exp = Math.floor(Date.now() / 1000) + SECONDS;
  setCookie(c, COOKIE, await sign({ ...task, challenge, exp }, c.env.SESSION_SECRET), {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge: SECONDS,
  });
}

/** What this browser was asked, if it was not long ago. The cookie goes: a challenge is answered once. */
export async function takeCeremony(c: Context<AppEnv>): Promise<Ceremony | undefined> {
  const cookie = getCookie(c, COOKIE);
  deleteCookie(c, COOKIE, { path: "/", secure: true });
  return cookie ? verify<Ceremony>(cookie, c.env.SESSION_SECRET) : undefined;
}
