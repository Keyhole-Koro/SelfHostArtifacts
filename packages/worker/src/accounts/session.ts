import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv, Role, SessionKind, Viewer } from "../core/app.ts";
import { randomToken } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { actAs } from "../core/work.ts";
import { DECIDING } from "../issues/store.ts";

export const SESSION_COOKIE = "__Host-artifact_session";
const SESSION_DAYS = 30;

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

/** Pages for root and viewers. Anonymous visitors are sent to sign in. */
export function requireViewer(minimum: Role = "viewer", fullSession = false): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const viewer = await currentViewer(c);
    if (!viewer) return loginRedirect(c);
    if (minimum === "root" && viewer.role !== "root") return c.text("Only the owner can open this page.", 403);
    if (fullSession && viewer.sessionKind !== "full") return loginRedirect(c);
    c.set("viewer", viewer);
    actAs(c, { type: "user", id: viewer.userId, name: viewer.name, role: viewer.role });
    await next();
  };
}

/** Refuses what no page of this site sent. A page that somebody published sends the origin "null": it is sandboxed. */
export const requireSameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.header("origin") !== c.var.config.origin)
    throw new Refusal(403, "cross_origin", "Cross-origin request refused.");
  await next();
};

/** The same for a form of somebody signed in, which also brings the token of their session. */
export function requireSameOriginForm(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.req.header("origin") !== c.var.config.origin)
      throw new Refusal(403, "cross_origin", "Cross-origin form submission refused.");
    const body = await c.req.parseBody();
    if (body["csrf"] !== c.var.viewer.csrf)
      throw new Refusal(403, "stale_page", "The form expired. Go back and reload the page.");
    await next();
  };
}

/** The same for what a script of our pages sends, with the token in a header. It gets every refusal as JSON. */
export function requireSameOriginJson(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("forScript", true);
    if (c.req.header("origin") !== c.var.config.origin)
      throw new Refusal(403, "cross_origin", "Cross-origin request refused.");
    if (c.req.header("x-csrf") !== c.var.viewer.csrf)
      throw new Refusal(403, "stale_page", "Reload the page and try again.");
    await next();
  };
}
