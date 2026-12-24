import { audit } from "../core/audit.ts";
import { randomBase32 } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { deleteUser, getUser, insertFirstOwner, type NewUser, renameUser } from "./store.ts";

/** People: the owner, and the viewers whom the owner invited. */
export { getUser, listUsers } from "./store.ts";

export const newUserId = (): string => randomBase32(20);

/** A name of 1 to 64 characters, tidied up. Undefined for any other text. */
export function cleanName(text: string): string | undefined {
  const name = text.trim().replace(/\s+/g, " ");
  return name.length >= 1 && name.length <= 64 ? name : undefined;
}

/** Makes the owner of a site that has none, and the device theirs that needs one. Later nothing happens. */
export async function makeOwner({ db }: Work, deviceId: string | null): Promise<void> {
  const owner: NewUser = { id: newUserId(), name: "Owner", role: "root", created_at: new Date().toISOString() };
  await insertFirstOwner(db, owner, deviceId);
}

export async function changeName(work: Work, userId: string, asked: string): Promise<void> {
  const name = cleanName(asked);
  if (!name) throw new Refusal(400, "bad_request", "A name is 1 to 64 characters.");
  await renameUser(work.db, userId, name);
  await audit(work, "user.name_update", { type: "user", id: userId });
}

/** Ends a person's access at once: that of their browsers, and that of the computers they approved. */
export async function removeUser(work: Work, id: string, by: string): Promise<void> {
  if (id === by) throw new Refusal(400, "bad_request", "You cannot remove yourself.");
  const user = await getUser(work.db, id);
  await deleteUser(work.db, id, new Date().toISOString());
  const { name, role } = user ?? { name: "unknown", role: "unknown" };
  await audit(work, "user.remove", { type: "user", id }, { metadata: { name, role } });
}
