import { rmSync } from "node:fs";
import { join } from "node:path";
import { HOSTS_HEADER } from "@rolltop/shared";
import type { Session } from "./client.ts";
import {
  changeConfig,
  isHost,
  loadConfig,
  originFor,
  type ProfileConfig,
  profileDir,
  readJson,
  writeJson,
} from "./profile.ts";
import { aloneWithNotes, carryNotes } from "./vault/known-keys.ts";

/**
 * A site that has been at more than one host says so with every answer: at which it is now, and at which else it was. The
 * command goes there by itself, with the key that it has: paired anew this computer would be another device, which can
 * open nothing in the vault.
 *
 * The answer comes from the host that this computer is paired with, over TLS, and whoever answers there could do all that
 * the site can do anyway. That the new host is asked first keeps the command from following a setting that is wrong or
 * half made. It proves no more than that.
 */

/** Asks for little, and is answered only when the site takes this computer's key. */
export const STILL_PAIRED = "/api/v1/artifacts?limit=1";

/** A host that did not take the key is asked again after so long. */
const AGAIN_MS = 10 * 60_000;
/** How long it has to answer, as somebody waits for the answer of another one meanwhile. */
export const PATIENCE_SECONDS = 5;

type Ask = (s: Session) => Promise<Response>;

const lower = (host: string) => host.toLowerCase();

/** What a session has from the settings. */
export function siteOf<C extends ProfileConfig>(config: C) {
  const origins = [config.host, ...(config.other_hosts ?? [])].map((host) => new URL(originFor(host)).origin);
  return { config, origin: origins[0]!, origins };
}

/**
 * The hosts that an answer from `origin` names, the present one first. None when anything else stands there, or when it led
 * to another site, which answered in its place: only the site itself says where it is.
 */
export function hostsNamed({ headers, url }: Response, origin: string): string[] {
  if (url && new URL(url).origin !== origin) return [];
  const hosts = (headers.get(HOSTS_HEADER) ?? "").split(",").map((host) => lower(host.trim()));
  // Nobody is led from a site on the internet to a program on this computer.
  const mayBe = (host: string) =>
    isHost(host) && (originFor(host).startsWith("https:") || !origin.startsWith("https:"));
  return hosts.every(mayBe) ? hosts : [];
}

let underWay: Promise<void> | undefined;

/** Goes by what an answer says of the site's hosts: `s` is a session at the present one afterwards, if that takes the key. */
export async function follow(s: Session, answer: Response, ask: Ask): Promise<void> {
  const hosts = hostsNamed(answer, s.origin);
  const others = hosts.filter((host) => host !== lower(s.config.host));
  const known = s.config.other_hosts ?? [];
  if (!hosts.length || (hosts[0] === lower(s.config.host) && others.join() === known.join())) return;
  // What the command was run for has worked. It is no worse for a move that has to wait.
  underWay ??= goBy(s, hosts, ask)
    .catch(() => undefined)
    .finally(() => (underWay = undefined));
  await underWay;
}

async function goBy(s: Session, hosts: string[], ask: Ask): Promise<void> {
  const [present] = hosts as [string];
  const now = loadConfig();
  if (now?.device_id !== s.config.device_id) return; // It was paired anew meanwhile.
  Object.assign(s, siteOf(now)); // Another command may have heard of it before this one.
  if (lower(now.host) !== present && !triedLately(present)) {
    const there: Session = { ...s, ...siteOf({ ...s.config, host: present }) };
    const answer = await ask(there).catch(() => undefined);
    if (answer?.ok && hostsNamed(answer, there.origin)[0] === present) return goOnAt(s, present, hosts);
    noteTried(present);
  }
  const others = hosts.filter((host) => host !== lower(now.host));
  if (others.join() === now.other_hosts?.join()) return;
  await changeConfig((config) =>
    config.host === now.host && config.device_id === now.device_id ? { ...config, other_hosts: others } : undefined,
  );
  Object.assign(s, siteOf(loadConfig()!));
}

/** From now on this computer asks `host`, which has taken its key. `hosts` are all that the site has. */
export async function goOnAt(s: Session, host: string, hosts: string[]): Promise<void> {
  const from = s.config.host;
  let isFirst = false;
  await aloneWithNotes(() =>
    changeConfig((config) => {
      // Of several commands that hear of it at once one is first. What was noted at the new host since then stays.
      if (config.host !== from || config.device_id !== s.config.device_id) return undefined;
      carryNotes(from, host);
      isFirst = true;
      return { ...config, host, other_hosts: hosts.filter((other) => other !== host) };
    }),
  );
  Object.assign(s, siteOf(loadConfig()!));
  if (isFirst) console.error(`The site has moved to ${s.origin}. This computer goes on there with the same key.`);
}

interface Tried {
  host: string;
  at: string;
}
const triedFile = () => join(profileDir(), "move-tried.json");
/** The same for a folder that cannot be written to, as long as this process runs. */
let triedHere: Tried | undefined;

/** Whether it was asked in vain a moment ago. */
export function triedLately(host: string): boolean {
  let tried = triedHere;
  try {
    tried = readJson<Tried>(triedFile(), () => true, "") ?? tried;
  } catch {
    // It is tried once more, then.
  }
  const since = Date.now() - Date.parse(tried?.at ?? "");
  return tried?.host === host && since >= 0 && since < AGAIN_MS;
}

function noteTried(host: string): void {
  triedHere = { host, at: new Date().toISOString() };
  try {
    writeJson(triedFile(), triedHere);
  } catch {
    // see triedHere
  }
}

/** For somebody who does not want to wait until it is time. */
export function tryAgain(): void {
  triedHere = undefined;
  rmSync(triedFile(), { force: true });
}
