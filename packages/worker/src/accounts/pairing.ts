import type { PairPollResponse, PairStart, PairStartResponse } from "@rolltop/shared";
import { audit } from "../core/audit.ts";
import { pairingCode, randomId } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import type { Reader, Work } from "../core/work.ts";
import {
  approvePairing,
  denyPairing,
  deviceById,
  insertPairing,
  type PairingRow,
  pairingByCode,
  revokeDevice,
  setDeck,
} from "./store.ts";

/**
 * How a computer gets to know the site: it sends its public key and gets a code (`rolltop login`), the owner approves
 * the code in a browser, and the computer, which has been asking meanwhile, learns its id. From then on its signature
 * counts (device.ts), until the owner revokes it.
 */

export const PAIRING_MINUTES = 10;
const MAX_WAITING_PER_ADDRESS = 3;

const addressOf = ({ request }: Work): string => request.ip ?? "unknown";

/** Anybody can ask to be paired, so each address can only so many times in a minute. */
export async function limitPairing(work: Work): Promise<void> {
  const answer = await work.env.PAIR_LIMITER?.limit({ key: addressOf(work) });
  if (answer?.success === false)
    throw new Refusal(429, "rate_limited", "Too many login attempts. Wait a minute and try again.");
}

export async function askToPair(work: Work, { name, public_key }: PairStart): Promise<PairStartResponse> {
  const now = new Date();
  const code = pairingCode();
  const expires_at = new Date(now.getTime() + PAIRING_MINUTES * 60_000).toISOString();
  const pairing = { code, name, public_key, requested_ip: addressOf(work), expires_at };
  if (!(await insertPairing(work.db, pairing, MAX_WAITING_PER_ADDRESS, now.toISOString())))
    throw new Refusal(
      429,
      "rate_limited",
      "Too many logins from this address are waiting for approval. Approve or let them expire first.",
    );
  return { code, approve_url: `${work.config.origin}/pair/${code}`, expires_at };
}

/** What the computer learns that asks how its request stands. */
export async function pollPairing({ db }: Reader, code: string): Promise<PairPollResponse> {
  const pairing = await pairingByCode(db, code);
  if (pairing?.status === "approved" && pairing.device_id) return { status: "approved", device_id: pairing.device_id };
  if (pairing?.status === "denied") return { status: "denied" };
  return { status: isWaiting(pairing) ? "pending" : "expired" };
}

/** The request with the code that somebody typed or followed. */
export const pairingNamed = ({ db }: Reader, code: string): Promise<PairingRow | undefined> =>
  pairingByCode(db, code.toUpperCase());

export const isWaiting = (pairing: PairingRow | undefined): pairing is PairingRow =>
  pairing?.status === "pending" && Date.parse(pairing.expires_at) > Date.now();

/** Lets the computer in, in the name of this user. False when the request does not wait any more. */
export async function approve(work: Work, { code, name }: PairingRow, userId: string): Promise<boolean> {
  const device = { id: randomId(), user_id: userId, created_at: new Date().toISOString() };
  if (!(await approvePairing(work.db, code, device))) return false;
  await audit(work, "device.approve", { type: "device", id: device.id }, { metadata: { name } });
  return true;
}

/** Keeps the computer out. False when the request does not wait any more. */
export async function deny(work: Work, { code, name }: PairingRow): Promise<boolean> {
  if (!(await denyPairing(work.db, code, new Date().toISOString()))) return false;
  await audit(work, "device.deny", { type: "pairing" }, { metadata: { name } });
  return true;
}

/**
 * Nothing leads to the Deck of a computer any more. Only the Deck itself says where it is (`rolltop issue deck`), and it
 * does when it starts: so this is for one that is not used any more. Which computer it was.
 */
export async function forgetDeck(work: Work, id: string): Promise<string> {
  const { name } = (await deviceById(work.db, id)) ?? { name: "unknown" };
  await setDeck(work.db, id, null);
  return name;
}

/**
 * Ends what a computer can do here. What it could open in the vault it may have kept, so the keys of those collections
 * should be replaced (`rolltop vault rotate`). Which it was.
 */
export async function revoke(work: Work, id: string): Promise<string> {
  const { name } = (await deviceById(work.db, id)) ?? { name: "unknown" };
  await revokeDevice(work.db, id, new Date().toISOString());
  await audit(work, "device.revoke", { type: "device", id }, { metadata: { name } });
  return name;
}
