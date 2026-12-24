import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv, Role, SessionKind, Viewer } from "../core/app.ts";
import { randomToken } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { first, sql } from "../core/sql.ts";
import { actAs } from "../core/work.ts";
import { DECIDING } from "../issues/store.ts";

export const SESSION_COOKIE = "__Host-artifact_session";
const SESSION_DAYS = 30;

/** Signs somebody in, in this browser. What the rest of the request does is theirs. */
export async function startSession(c: Context<AppEnv>, userId: string, sessionKind: SessionKind): Promise<void> {
  const id = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await c.env.DB.prepare("insert into sessions (id, user_id, csrf, expires_at, session_kind) values (?, ?, ?, ?, ?)")
    .bind(id, userId, randomToken(), expires.toISOString(), sessionKind)
    .run();
  // Strict keeps the cookie off every request a sandboxed artifact can make.
  setCookie(c, SESSION_COOKIE, id, {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    expires,
  });
  const user = await first<{ name: string; role: Role }>(
    c.env.DB,
    sql`select name, role from users where id = ${userId}`,
  );
  if (user) actAs(c, { type: "user", id: userId, name: user.name, role: user.role });
}

export async function endSession(c: Context<AppEnv>): Promise<void> {
  const id = getCookie(c, SESSION_COOKIE);
  if (id) await c.env.DB.prepare("delete from sessions where id = ?").bind(id).run();
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: true });
}

/** The signed-in user. Removing a user deletes their sessions, so access ends at once. */
export async function currentViewer(c: Context<AppEnv>): Promise<Viewer | undefined> {
  const id = getCookie(c, SESSION_COOKIE);
  if (!id) return undefined;
  const row = await c.env.DB.prepare(
    `select s.csrf, s.expires_at, s.session_kind, u.id as user_id, u.name, u.role,
            (select count(*) from notifications n where n.user_id = u.id and n.read_at is null) as unread,
            case when u.role = 'root' then (${DECIDING}) else 0 end as deciding
     from sessions s join users u on u.id = s.user_id where s.id = ?`,
  )
    .bind(id)
    .first<{
      csrf: string;
      expires_at: string;
      session_kind: SessionKind;
      user_id: string;
      name: string;
      role: Role;
      unread: number;
      deciding: number;
    }>();
  if (!row || Date.parse(row.expires_at) <= Date.now()) return undefined;
  return {
    userId: row.user_id,
    name: row.name,
    role: row.role,
    sessionId: id,
    sessionKind: row.session_kind,
    csrf: row.csrf,
    unread: row.unread,
    deciding: row.deciding,
  };
}

function loginRedirect(c: Context<AppEnv>) {
  const next = c.req.path + (new URL(c.req.url).search || "");
  return c.redirect(`/auth/login?next=${encodeURIComponent(next)}`);
}

// Who may ask for a page of ours, or send something from one. The routes name one of the first three, and one of the
// others when they change something: post("/new", passkeyed, fromForm, …).

/** Everybody who is signed in, also for looking only (`artifact open`). Others are sent to sign in. */
export const signedIn = viewerWho(() => true);
/** Whoever signed in with a passkey in this browser. */
export const passkeyed = viewerWho((viewer) => viewer.sessionKind === "full");
/** The owner, signed in with a passkey in this browser. */
export const onlyOwner = viewerWho((viewer) => viewer.sessionKind === "full", "root");

function viewerWho(isSignedIn: (viewer: Viewer) => boolean, role?: Role): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const viewer = await currentViewer(c);
    if (viewer && role && viewer.role !== role)
      throw new Refusal(403, "only_owner", "Only the owner can open this page.");
    if (!viewer || !isSignedIn(viewer)) return loginRedirect(c);
    c.set("viewer", viewer);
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

/** A script on a page of ours, with the token in a header. It gets every refusal as JSON. */
export const fromScript: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("forScript", true);
  if (c.req.header("origin") !== c.var.config.origin)
    throw new Refusal(403, "cross_origin", "Cross-origin request refused.");
  if (c.req.header("x-csrf") !== c.var.viewer.csrf)
    throw new Refusal(403, "stale_page", "Reload the page and try again.");
  await next();
};
