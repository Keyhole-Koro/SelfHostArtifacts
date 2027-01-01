import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { ALARMS } from "../alarms/store.ts";
import type { Alarm, AppEnv, Role, SessionKind, Viewer } from "../core/app.ts";
import { audit } from "../core/audit.ts";
import { randomToken, sha256Hex } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { first, type Sql, sql } from "../core/sql.ts";
import { actAs, type Work } from "../core/work.ts";
import { WAITING } from "../issues/whose.ts";
import { UNREAD } from "../pages/notifications.ts";
import { signInAddress } from "../ui/sign-in-address.ts";
import {
  beginSend,
  deleteOtherSessions,
  deleteSession,
  endSend,
  forgetSend,
  getUser,
  insertSession,
  sendBefore,
} from "./store.ts";

export const SESSION_COOKIE = "__Host-artifact_session";
const SESSION_DAYS = 30;

/** What was asked for before the browser was signed out, or the computer taken off the site, and arrives after that. */
export const signedOut = () =>
  new Refusal(403, "signed_out", "This browser was signed out, or this computer taken off the site, a moment ago.");

/** Signs somebody in, in this browser, and whoever was signed in here out. What the rest of the request does is theirs. */
export async function startSession(c: Context<AppEnv>, userId: string, sessionKind: SessionKind): Promise<void> {
  const before = getCookie(c, SESSION_COOKIE);
  const id = randomToken();
  if (before) await deleteSession(c.env.DB, before, { userId, sessionId: id });
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await insertSession(c.env.DB, {
    id,
    user_id: userId,
    csrf: randomToken(),
    expires_at: expires.toISOString(),
    session_kind: sessionKind,
  });
  // Strict keeps the cookie off every request a sandboxed page can make.
  setCookie(c, SESSION_COOKIE, id, {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    expires,
  });
  const user = await getUser(c.env.DB, userId);
  if (user) actAs(c, { type: "user", id: userId, name: user.name, role: user.role });
}

export async function endSession(c: Context<AppEnv>): Promise<void> {
  const id = getCookie(c, SESSION_COOKIE);
  if (id) await deleteSession(c.env.DB, id);
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: true });
}

/** Signs this person out in all browsers but the one that asks. */
export async function endOtherSessions(work: Work, viewer: Viewer): Promise<void> {
  const count = await deleteOtherSessions(work.db, viewer);
  await audit(work, "session.revoke_others", { type: "user", id: viewer.userId }, { metadata: { count } });
}

/** What tells a session from others where its token must not stand. */
export const tagOf = async (csrf: string): Promise<string> => (await sha256Hex(csrf)).slice(0, 8);

/** For the bell, for home and for the line at the top, on every screen. */
const COUNTS = sql`${UNREAD} as unread, ${WAITING} as deciding, ${ALARMS} as alarms`;
const NO_COUNTS = sql`0 as unread, 0 as deciding, null as alarms`;

/** The signed-in user. Removing a user deletes their sessions, so access ends at once. */
export async function currentViewer(c: Context<AppEnv>, { counts = COUNTS } = {}): Promise<Viewer | undefined> {
  const id = getCookie(c, SESSION_COOKIE);
  if (!id) return undefined;
  const row = await first<{
    csrf: string;
    expires_at: string;
    session_kind: SessionKind;
    user_id: string;
    name: string;
    role: Role;
    unread: number;
    deciding: number;
    /** JSON; null: none for them. */
    alarms: string | null;
  }>(
    c.env.DB,
    sql`select s.csrf, s.expires_at, s.session_kind, u.id as user_id, u.name, u.role, ${counts}
      from sessions s join users u on u.id = s.user_id where s.id = ${id}`,
  );
  if (!row || Date.parse(row.expires_at) <= Date.now()) return undefined;
  return {
    userId: row.user_id,
    name: row.name,
    role: row.role,
    sessionId: id,
    sessionKind: row.session_kind,
    csrf: row.csrf,
    tag: await tagOf(row.csrf),
    unread: row.unread,
    deciding: row.deciding,
    alarms: JSON.parse(row.alarms ?? "[]") as Alarm[],
  };
}

/** To sign in, and then back: from a form to the page that it stands on, as the form's own address has nothing to show. */
function loginRedirect(c: Context<AppEnv>) {
  const { origin } = c.var.config;
  const page = c.req.header("referer") ?? "";
  const formOn = page.startsWith(`${origin}/`) ? page.slice(origin.length) : "/";
  const next = c.req.method === "GET" ? c.req.path + new URL(c.req.url).search : formOn;
  return c.redirect(signInAddress(next));
}

// Who may ask for a page of ours, or send something from one. The routes name one of the first four, and one of the
// others when they change something: post("/new", passkeyed, fromForm, …).

/** Everybody who is signed in, also for looking only (`codesk open`). Others are sent to sign in. */
export const signedIn = viewerWho(() => true);
/** Whoever signed in with a passkey in this browser. */
export const passkeyed = viewerWho((viewer) => viewer.sessionKind === "full");
/** The same two for what the script of an open screen asks, again and again, and for which nothing is counted. */
export const stillSignedIn = viewerWho(() => true, { counts: NO_COUNTS });
export const stillPasskeyed = viewerWho((viewer) => viewer.sessionKind === "full", { counts: NO_COUNTS });
/** The owner, signed in with a passkey in this browser. */
export const onlyOwner = viewerWho((viewer) => viewer.sessionKind === "full", { role: "root" });

function viewerWho(
  isSignedIn: (viewer: Viewer) => boolean,
  { role, ...counting }: { role?: Role; counts?: Sql } = {},
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const viewer = await currentViewer(c, counting);
    if (!viewer) return loginRedirect(c);
    c.set("viewer", viewer);
    if (role && viewer.role !== role) throw new Refusal(403, "only_owner", "Only the owner can open this page.");
    if (!isSignedIn(viewer)) return loginRedirect(c);
    actAs(c, { type: "user", id: viewer.userId, name: viewer.name, role: viewer.role });
    await next();
  };
}

/** A page of this site, and not one that somebody published: those are sandboxed, and send the origin "null". */
export const sameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.header("origin") !== c.var.config.origin)
    throw new Refusal(403, "cross_origin", "Cross-origin request refused.");
  await next();
};

/** A form on a page of ours, which has the token of the session. */
export const fromForm: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.header("origin") !== c.var.config.origin)
    throw new Refusal(403, "cross_origin", "Cross-origin form submission refused.");
  const body = await c.req.parseBody();
  if (body["csrf"] !== c.var.viewer.csrf)
    throw new Refusal(403, "stale_page", "The form expired. Go back and reload the page.");
  await next();
};

/** What a key that a form has made looks like (`once` in ui/frame/once.browser.ts). */
const SEND_KEY = /^[\w-]{16,64}$/;
/** After so long, a send that has made no answer has failed. */
const SEND_LASTS = 60_000;

/**
 * For a form that makes something new of what is sent, behind `fromForm`: the browser may send it again when no answer
 * has reached it, and cannot know whether the first one has arrived. Its script gives each send a key (`once`). What
 * comes with a key that was here before makes nothing, and leads to where the first one led. A form without a key, as a
 * browser without scripts sends it, is taken as it is.
 */
export const once: MiddlewareHandler<AppEnv> = async (c, next) => {
  const key = (await c.req.parseBody())["once"];
  if (typeof key !== "string" || !SEND_KEY.test(key)) return next();
  const [{ db }, user] = [c.var.work, c.var.viewer.userId];
  const begin = () => beginSend(db, key, user, new Date().toISOString());
  if (!(await begin())) {
    const answer = await answerBefore(db, key, user);
    if (answer) return c.redirect(answer, 303);
    await forgetSend(db, key, user, new Date(Date.now() - SEND_LASTS).toISOString());
    if (!(await begin()))
      throw new Refusal(
        409,
        "on_its_way",
        "This was sent before, and is still on its way. Look whether it has arrived before you send it again.",
      );
  }
  let to: string | null = null;
  try {
    await next();
    to = c.res.status === 303 ? c.res.headers.get("location") : null;
  } finally {
    // What was refused, or has failed, was not made: the same key may try again.
    await (to ? endSend(db, key, user, to) : forgetSend(db, key, user));
  }
};

/** Where the send before this one led. It may be on its way still: that is waited for, for a moment. */
async function answerBefore(db: D1Database, key: string, user: string): Promise<string | null> {
  for (let tries = 0; ; tries++) {
    const before = await sendBefore(db, key, user);
    if (before?.answer || !before || tries === 5) return before?.answer ?? null;
    await new Promise((done) => setTimeout(done, 400));
  }
}

/** A script on a page of ours, with the token in a header. It gets every refusal as JSON. */
export const fromScript: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("forScript", true);
  if (c.req.header("origin") !== c.var.config.origin)
    throw new Refusal(403, "cross_origin", "Cross-origin request refused.");
  if (c.req.header("x-csrf") !== c.var.viewer.csrf)
    throw new Refusal(403, "stale_page", "Reload the page and try again.");
  await next();
};
