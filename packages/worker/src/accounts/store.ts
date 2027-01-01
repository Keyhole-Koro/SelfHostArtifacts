import type { Role, SessionKind, Viewer } from "../core/app.ts";
import { daysBefore } from "../core/days.ts";
import { all, among, batch, first, run, type Sql, sql } from "../core/sql.ts";
import { forgetWorkOf } from "../issues/work.ts";
import { revokeDeviceMembers } from "../vault/store/members.ts";

// --- Users ---

export interface UserRow {
  id: string;
  name: string;
  role: Role;
  /** Unused since Google sign-in was removed; kept because SQLite cannot drop a UNIQUE column. */
  email: string | null;
  created_at: string;
}

export type NewUser = Omit<UserRow, "email">;

export async function getUser(db: D1Database, id: string): Promise<UserRow | null> {
  return (await first<UserRow>(db, sql`select * from users where id = ${id}`)) ?? null;
}

export interface UserWithPasskeys extends UserRow {
  /** How many they have. */
  passkeys: number;
}

/** The owner first. */
export const listUsers = (db: D1Database): Promise<UserWithPasskeys[]> =>
  all(
    db,
    sql`select u.*, (select count(*) from passkeys p where p.user_id = u.id) as passkeys
      from users u order by u.role = 'root' desc, u.created_at`,
  );

export const firstOwner = (db: D1Database): Promise<UserRow | undefined> =>
  first(db, sql`select * from users where role = 'root' order by created_at limit 1`);

/** Makes this user the owner of a site that has none, and a device theirs that nobody approved. */
export async function insertFirstOwner(
  db: D1Database,
  { id, name, role, created_at }: NewUser,
  deviceId: string | null,
): Promise<void> {
  await batch(db, [
    sql`insert into users (id, name, role, created_at) select ${id}, ${name}, ${role}, ${created_at}
      where not exists (select 1 from users where role = 'root')`,
    sql`update devices set user_id = ${id}
      where id = ${deviceId} and user_id is null and exists (select 1 from users where id = ${id})`,
  ]);
}

export async function renameUser(db: D1Database, id: string, name: string): Promise<void> {
  await run(db, sql`update users set name = ${name} where id = ${id}`);
}

/**
 * What is only theirs goes with them, by its foreign keys. Their computers stay, for the record, and are revoked while
 * they still say whose they were: one that is nobody's may make the first owner (login-links.ts).
 */
export async function deleteUser(db: D1Database, id: string, now: string): Promise<void> {
  await batch(db, [...revoked(sql`user_id = ${id}`, now), sql`delete from users where id = ${id}`]);
}

// --- Passkeys ---

export interface PasskeyRow {
  /** The credential's own id. */
  id: string;
  user_id: string;
  public_key: string;
  counter: number;
  /** A list in JSON. */
  transports: string | null;
  label: string;
  created_at: string;
  last_used_at: string | null;
  /** The host that it was made for, without a port. Null: made before that was noted. */
  rp_id: string | null;
}

export type NewPasskey = Omit<PasskeyRow, "last_used_at">;

export const listPasskeys = (db: D1Database, userId: string): Promise<PasskeyRow[]> =>
  all(db, sql`select * from passkeys where user_id = ${userId} order by created_at`);

export const passkeyById = (db: D1Database, id: string): Promise<PasskeyRow | undefined> =>
  first(db, sql`select * from passkeys where id = ${id}`);

/** Adds the passkey if there is its user, and not this passkey already. */
const newPasskey = (p: NewPasskey, asLongAs: Sql = sql`true`): Sql =>
  sql`insert into passkeys (id, user_id, public_key, counter, transports, label, created_at, rp_id)
    select ${p.id}, id, ${p.public_key}, ${p.counter}, ${p.transports}, ${p.label}, ${p.created_at}, ${p.rp_id}
    from users where id = ${p.user_id} and ${asLongAs} on conflict (id) do nothing`;

/** Whether a browser is still signed in. What it asked for before it was signed out may arrive after that. */
const signedInStill = ({ userId, sessionId }: Session): Sql =>
  sql`exists (select 1 from sessions where id = ${sessionId} and user_id = ${userId})`;

export async function insertPasskey(db: D1Database, viewer: Session, passkey: NewPasskey): Promise<boolean> {
  return (await run(db, newPasskey(passkey, signedInStill(viewer)))) > 0;
}

export async function markPasskeyUsed(
  db: D1Database,
  { id, counter, rp_id }: Pick<PasskeyRow, "id" | "counter" | "rp_id">,
  now: string,
): Promise<void> {
  await run(
    db,
    sql`update passkeys set counter = ${counter}, last_used_at = ${now}, rp_id = ${rp_id} where id = ${id}`,
  );
}

/** For which hosts which browsers have made passkeys: those of an owner first, then the ones that were used last. */
export const passkeysMade = (db: D1Database): Promise<Pick<PasskeyRow, "rp_id" | "label">[]> =>
  all(
    db,
    sql`select p.rp_id, p.label from passkeys p join users u on u.id = p.user_id group by p.rp_id, p.label
      order by max(u.role = 'root') desc, max(coalesce(p.last_used_at, p.created_at)) desc`,
  );

/**
 * Removes a passkey and ends the other sessions, for which passkey one came from is not known. False, and nothing is
 * done, when it is not theirs, or none is left without it that signs in: one of `hosts`, or of a host that is not known.
 */
export async function deletePasskey(db: D1Database, viewer: Session, id: string, hosts: string[]): Promise<boolean> {
  const theirs = sql`select 1 from passkeys where user_id = ${viewer.userId}`;
  const removable = sql`exists (${theirs} and id = ${id}) and exists (${theirs} and id <> ${id} and (rp_id is null or rp_id in ${among(hosts)}))`;
  const [, , , removed = 0] = await batch(db, [
    // First, for the condition holds only as long as the passkey is there.
    sql`${otherSessions(viewer)} and ${removable}`,
    sql`${otherBells(viewer)} and ${removable}`,
    sql`${unusedLinks(viewer.userId)} and ${removable}`,
    sql`delete from passkeys where id = ${id} and ${removable}`,
  ]);
  return removed > 0;
}

// --- Sessions ---

export interface NewSession {
  id: string;
  user_id: string;
  csrf: string;
  expires_at: string;
  session_kind: SessionKind;
}

export async function insertSession(db: D1Database, s: NewSession): Promise<void> {
  await run(
    db,
    sql`insert into sessions (id, user_id, csrf, expires_at, session_kind)
      values (${s.id}, ${s.user_id}, ${s.csrf}, ${s.expires_at}, ${s.session_kind})`,
  );
}

/** Signs a browser out. It rings no more either, unless the same person comes back to it at once, with the session `next`. */
export async function deleteSession(db: D1Database, id: string, next?: Session): Promise<void> {
  await batch(db, [
    ...(next
      ? [sql`update bells set session_id = ${next.sessionId} where session_id = ${id} and user_id = ${next.userId}`]
      : []),
    sql`delete from bells where session_id = ${id}`,
    sql`delete from sessions where id = ${id}`,
  ]);
}

type Session = Pick<Viewer, "userId" | "sessionId">;

const otherSessions = ({ userId, sessionId }: Session): Sql =>
  sql`delete from sessions where user_id = ${userId} and id <> ${sessionId}`;
/** Browsers in which they were signed in, and which ring for them still. */
const otherBells = ({ userId, sessionId }: Session): Sql =>
  sql`delete from bells where user_id = ${userId} and session_id <> ${sessionId}`;

export async function countOtherSessions(db: D1Database, viewer: Session, now: string): Promise<number> {
  const { userId, sessionId } = viewer;
  const query = sql<{ n: number }>`select count(*) as n from sessions
    where user_id = ${userId} and id <> ${sessionId} and expires_at > ${now}`;
  return (await first(db, query))!.n;
}

/** Links that a session made to open the next one with. They end with it. */
const unusedLinks = (userId: string): Sql => sql`delete from login_links where user_id = ${userId} and used_at is null`;

export async function deleteOtherSessions(db: D1Database, viewer: Session): Promise<number> {
  const [ended = 0] = await batch(db, [otherSessions(viewer), otherBells(viewer), unusedLinks(viewer.userId)]);
  return ended;
}

// --- Links that work once: invites, and those that sign a browser in ---

const works = (now: string): Sql => sql`used_at is null and expires_at > ${now}`;

export interface InviteRow {
  token_hash: string;
  role: Role;
  created_by: string | null;
  expires_at: string;
  used_at: string | null;
  used_by: string | null;
}

export type NewInvite = Pick<InviteRow, "token_hash" | "role" | "created_by" | "expires_at">;

export async function insertInvite(db: D1Database, invite: NewInvite): Promise<void> {
  await run(
    db,
    sql`insert into invites (token_hash, role, created_by, expires_at)
      values (${invite.token_hash}, ${invite.role}, ${invite.created_by}, ${invite.expires_at})`,
  );
}

export const workingInvite = (db: D1Database, tokenHash: string, now: string): Promise<InviteRow | undefined> =>
  first(db, sql`select * from invites where token_hash = ${tokenHash} and ${works(now)}`);

/** Those that somebody could still use, the one that ends first at the top: as they were made, where they last the same. */
export const listWorkingInvites = (db: D1Database, now: string): Promise<InviteRow[]> =>
  all(db, sql`select * from invites where ${works(now)} order by expires_at, token_hash`);

/**
 * Uses an invite, and makes the user with their first passkey. False, and nobody is made, when it does not work now, or
 * when the passkey is somebody's already.
 */
export async function useInvite(
  db: D1Database,
  tokenHash: string,
  user: NewUser,
  passkey: NewPasskey,
): Promise<boolean> {
  const now = user.created_at;
  const [used = 0] = await batch(db, [
    sql`update invites set used_at = ${now}, used_by = ${user.id}
      where token_hash = ${tokenHash} and ${works(now)} and not exists (select 1 from passkeys where id = ${passkey.id})`,
    // Only for the answer that used it just now: the same one may come again after its user was removed.
    sql`insert into users (id, name, role, created_at) select ${user.id}, ${user.name}, ${user.role}, ${now}
      from invites where token_hash = ${tokenHash} and used_by = ${user.id} and used_at = ${now} on conflict (id) do nothing`,
    newPasskey(passkey),
  ]);
  return used > 0;
}

/** False when somebody has used it, or it is gone already. */
export const deleteUnusedInvite = async (db: D1Database, tokenHash: string): Promise<boolean> =>
  (await run(db, sql`delete from invites where token_hash = ${tokenHash} and used_at is null`)) > 0;

export interface LoginLinkRow {
  token_hash: string;
  user_id: string;
  next: string;
  expires_at: string;
  session_kind: SessionKind;
  used_at: string | null;
}

/** A link with the person whom it signs in. */
export type LinkForPerson = LoginLinkRow & { name: string; role: Role };

/** Undefined when it does not work, or not any more. */
export const linkWithPerson = (db: D1Database, tokenHash: string, now: string): Promise<LinkForPerson | undefined> =>
  first(
    db,
    sql`select l.*, u.name, u.role from login_links l join users u on u.id = l.user_id
      where token_hash = ${tokenHash} and ${works(now)}`,
  );

/** Who asks for a link: a browser that is signed in, a computer, or a passkey at a former address of the site. */
export type Asking = { sessionId: string } | { deviceId: string } | { passkeyId: string };

/** False, and there is no link, when the browser was signed out meanwhile, or the computer or the passkey removed. */
export async function insertLoginLink(
  db: D1Database,
  link: Omit<LoginLinkRow, "used_at">,
  by: Asking,
): Promise<boolean> {
  const still =
    "sessionId" in by
      ? signedInStill({ userId: link.user_id, sessionId: by.sessionId })
      : "deviceId" in by
        ? sql`exists (select 1 from devices where id = ${by.deviceId} and revoked_at is null)`
        : sql`exists (select 1 from passkeys where id = ${by.passkeyId} and user_id = ${link.user_id})`;
  const made = await run(
    db,
    sql`insert into login_links (token_hash, user_id, next, expires_at, session_kind)
      select ${link.token_hash}, ${link.user_id}, ${link.next}, ${link.expires_at}, ${link.session_kind} where ${still}`,
  );
  return made > 0;
}

export const useLoginLink = async (db: D1Database, tokenHash: string, now: string): Promise<boolean> =>
  (await run(db, sql`update login_links set used_at = ${now} where token_hash = ${tokenHash} and ${works(now)}`)) > 0;

// --- Computers, and their requests to be paired ---

export interface DeviceRow {
  id: string;
  name: string;
  public_key: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  /** Who approved it. */
  user_id: string | null;
  /** The origin of its Agent Deck, where one starts work on an issue on it; only the computer itself says it. */
  deck: string | null;
  /** The projects of which it takes up reviewed issues by itself, as JSON, and when it said so last. */
  takes: string | null;
  takes_at: string | null;
  /** The id of the reviewed issue that it was given last, and what it had called its question (issues/reviewed.ts). */
  took: string | null;
  took_for: string | null;
}

/** Those that are not revoked, the newest first. */
export const listDevices = (db: D1Database): Promise<DeviceRow[]> =>
  all(db, sql`select * from devices where revoked_at is null order by created_at desc`);

export const deviceById = (db: D1Database, id: string): Promise<DeviceRow | undefined> =>
  first(db, sql`select * from devices where id = ${id}`);

export async function markDeviceUsed(db: D1Database, id: string, now: string): Promise<void> {
  await run(db, sql`update devices set last_used_at = ${now} where id = ${id}`);
}

/** Where one starts work on an issue on this computer; null: nowhere. */
export async function setDeck(db: D1Database, id: string, deck: string | null): Promise<void> {
  await run(db, sql`update devices set deck = ${deck} where id = ${id} and revoked_at is null`);
}

/** Of which projects this computer takes up reviewed issues by itself; null: of none. */
export async function setTakes(
  db: D1Database,
  id: string,
  projects: readonly string[] | null,
  now: string,
): Promise<void> {
  const [takes, at] = projects ? [JSON.stringify(projects), now] : [null, null];
  await run(db, sql`update devices set takes = ${takes}, takes_at = ${at} where id = ${id} and revoked_at is null`);
}

/**
 * Computers `which` can sign nothing any more, nor be given new keys in the vault, and what they opened in a browser
 * ends. A session does not say which computer opened it, so those of the same person's other computers end too. No issue
 * says any longer that it is worked on there, and nothing leads to their Deck.
 */
const revoked = (which: Sql, now: string): Sql[] => {
  const opened = sql`session_kind = 'device' and user_id in (select user_id from devices where ${which})`;
  return [
    revokeDeviceMembers(sql`select id from devices where ${which}`, now),
    forgetWorkOf(sql`select id from devices where ${which}`),
    sql`delete from sessions where ${opened}`,
    sql`delete from login_links where ${opened}`,
    sql`update devices set revoked_at = ${now}, deck = null, takes = null, takes_at = null
      where ${which} and revoked_at is null`,
  ];
};

export async function revokeDevice(db: D1Database, id: string, now: string): Promise<void> {
  await batch(db, revoked(sql`id = ${id}`, now));
}

export interface PairingRow {
  code: string;
  name: string;
  public_key: string;
  requested_ip: string | null;
  status: "pending" | "approved" | "denied";
  device_id: string | null;
  expires_at: string;
}

const waiting = (now: string): Sql => sql`status = 'pending' and expires_at > ${now}`;

export const pairingByCode = (db: D1Database, code: string): Promise<PairingRow | undefined> =>
  first(db, sql`select * from pairings where code = ${code}`);

export type NewPairing = Pick<PairingRow, "code" | "name" | "public_key" | "requested_ip" | "expires_at">;

/** False, and nothing is asked, when `most` requests from the same address wait already. */
export async function insertPairing(db: D1Database, p: NewPairing, most: number, now: string): Promise<boolean> {
  const changed = await run(
    db,
    sql`insert into pairings (code, name, public_key, requested_ip, expires_at)
      select ${p.code}, ${p.name}, ${p.public_key}, ${p.requested_ip}, ${p.expires_at}
      where (select count(*) from pairings where ${waiting(now)} and requested_ip = ${p.requested_ip}) < ${most}`,
  );
  return changed > 0;
}

/** Makes the computer that a request is for. False when the request does not wait any more. */
export async function approvePairing(
  db: D1Database,
  code: string,
  device: Pick<DeviceRow, "id" | "user_id" | "created_at">,
): Promise<boolean> {
  const now = device.created_at;
  const [made = 0] = await batch(db, [
    sql`insert into devices (id, name, public_key, created_at, user_id)
      select ${device.id}, name, public_key, ${now}, ${device.user_id} from pairings where code = ${code} and ${waiting(now)}`,
    sql`update pairings set status = 'approved', device_id = ${device.id} where code = ${code} and ${waiting(now)}`,
  ]);
  return made > 0;
}

export async function denyPairing(db: D1Database, code: string, now: string): Promise<boolean> {
  return (await run(db, sql`update pairings set status = 'denied' where code = ${code} and ${waiting(now)}`)) > 0;
}

// --- What must not come twice ---

/** False when this was here before. It is remembered until `expires`. */
export async function isFirstTime(db: D1Database, nonce: string, expires: string): Promise<boolean> {
  return (await run(db, sql`insert or ignore into nonces (nonce, expires_at) values (${nonce}, ${expires})`)) > 0;
}

/**
 * A send of a form that makes something, by the key that its form has for it (`once` in session.ts). False when this
 * person has sent it before.
 */
export async function beginSend(db: D1Database, id: string, user: string, now: string): Promise<boolean> {
  return (
    (await run(db, sql`insert or ignore into sends (id, user_id, created_at) values (${id}, ${user}, ${now})`)) > 0
  );
}

/** Where the send with this key has led to. Null while it is on its way. */
export const sendBefore = (db: D1Database, id: string, user: string) =>
  first(db, sql<{ answer: string | null }>`select answer from sends where id = ${id} and user_id = ${user}`);

export async function endSend(db: D1Database, id: string, user: string, answer: string): Promise<void> {
  await run(db, sql`update sends set answer = ${answer} where id = ${id} and user_id = ${user}`);
}

/** Nothing has come of it: whoever sends it again is the first. So is whoever sends one again that began before `since`. */
export async function forgetSend(db: D1Database, id: string, user: string, since?: string): Promise<boolean> {
  const isOld = since === undefined ? sql`true` : sql`created_at < ${since}`;
  return (
    (await run(db, sql`delete from sends where id = ${id} and user_id = ${user} and answer is null and ${isOld}`)) > 0
  );
}

// --- The daily cleanup ---

/** What has ended. A request to pair says for another day that it came too late, and a send is known for a day. */
export const expireAccounts = (now: Date): Sql[] => [
  sql`delete from nonces where expires_at <= ${now.toISOString()}`,
  sql`delete from sessions where expires_at <= ${now.toISOString()}`,
  sql`delete from pairings where expires_at <= ${daysBefore(now, 1)}`,
  sql`delete from login_links where expires_at <= ${now.toISOString()}`,
  sql`delete from invites where expires_at <= ${now.toISOString()}`,
  sql`delete from sends where created_at <= ${daysBefore(now, 1)}`,
];
