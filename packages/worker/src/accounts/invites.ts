import type { Role } from "../core/app.ts";
import { audit } from "../core/audit.ts";
import { daysFromNow } from "../core/days.ts";
import { randomToken, sha256Hex } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import type { Reader, Work } from "../core/work.ts";
import {
  deleteUnusedInvite,
  type InviteRow,
  insertInvite,
  type NewPasskey,
  useInvite,
  workingInvite,
} from "./store.ts";

/**
 * A link with which one person makes an account with a passkey: a viewer, whom the owner invited in the settings, or the
 * owner, for whom the script that deploys the site makes the link.
 */

export const INVITE_DAYS = 7;

/** The token of the link. The site keeps only its hash. */
export async function createInvite(db: D1Database, role: Role, by: string | null): Promise<string> {
  const token = randomToken();
  const expires_at = daysFromNow(INVITE_DAYS);
  await insertInvite(db, { token_hash: await sha256Hex(token), role, created_by: by, expires_at });
  return token;
}

/** The link with this token. */
export const inviteLink = ({ config }: Pick<Work, "config">, token: string): string =>
  `${config.origin}/invite/${token}`;

/** Makes an invite for a viewer. Returns its token. */
export async function inviteViewer(work: Work, by: string): Promise<string> {
  const token = await createInvite(work.db, "viewer", by);
  await audit(work, "invite.create", { type: "invite" }, { metadata: { role: "viewer" } });
  return token;
}

/** Cancels one invite that nobody has used: `id` is what the list of them calls it, the hash of its token. */
export async function cancelInvite(work: Work, id: string): Promise<void> {
  if (!(await deleteUnusedInvite(work.db, id)))
    throw new Refusal(409, "invite_gone", "This invite link was used or cancelled meanwhile. Look at the list again.");
  await audit(work, "invite.revoke", { type: "invite" });
}

/** The invite that a link leads to, while it works. */
export async function inviteBehind({ db }: Reader, token: string): Promise<InviteRow | undefined> {
  return workingInvite(db, await sha256Hex(token), new Date().toISOString());
}

/** Makes the account, with its first passkey. */
export async function acceptInvite(
  work: Work,
  { token_hash, role }: InviteRow,
  name: string,
  passkey: NewPasskey,
): Promise<void> {
  const { user_id: id, created_at } = passkey;
  if (!(await useInvite(work.db, token_hash, { id, name, role, created_at }, passkey)))
    throw new Refusal(409, "invite_used", "This invite was just used by someone else.");
  const user = { type: "user" as const, id, name, role };
  await audit({ ...work, actor: user }, "user.invite_accept", { type: "user", id }, { metadata: { role } });
}
