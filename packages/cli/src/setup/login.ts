import { generateKeyPairSync } from "node:crypto";
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { createInterface } from "node:readline/promises";
import {
  type ApiError,
  HOSTS_HEADER,
  type PairPollResponse,
  type PairStart,
  type PairStartResponse,
} from "@rolltop/shared";
import { asksForItself, expectOk, type Session, session, signedFetch } from "../client.ts";
import { CommandError } from "../error.ts";
import { goOnAt, hostsNamed, STILL_PAIRED, siteOf, tryAgain } from "../moved.ts";
import { command } from "../operation.ts";
import { type Given, value } from "../options.ts";
import { pause } from "../pause.ts";
import { loadConfig, originFor, type ProfileConfig, paths, saveConfig, writePrivateFile } from "../profile.ts";
import { aloneWithNotes, carryNotes } from "../vault/known-keys.ts";
import { BROWSER_OPTIONS, openBrowser } from "./browser.ts";

const POLL_MS = 2000;

export const hostOf = (host: string) =>
  host
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();

/** The errors when this computer's key does not work. Pairing again mends nothing else, such as a wrong clock. */
const KEY_REFUSED = ["unknown_device", "bad_signature", "damaged_key"];

/** Something answers that is not the site, such as what a name leads to that was given up. */
const NO_SITE = "no_site";
/** No site answers there any more. One that has trouble for a moment, or too much to do, is not gone. */
const isGone = (e: unknown) =>
  e instanceof CommandError && (e.code === "network" || e.code === NO_SITE || /^http_4(?!29)/.test(e.code));

/** An answer to STILL_PAIRED that only the site gives: whatever else has the name may say yes to everything. */
async function expectSite(res: Response, origin: string): Promise<Response> {
  const { artifacts } = ((await (await expectOk(res)).json().catch(() => undefined)) ?? {}) as { artifacts?: unknown };
  if (Array.isArray(artifacts)) return res;
  throw notSite(origin);
}
const notSite = (origin: string) =>
  new CommandError(`${origin} does not answer as your site does. Nothing was changed.`, NO_SITE);

/** Asks a person something that only they know, with "no" for whoever just presses Enter. */
export type Agrees = (question: string) => Promise<boolean>;
const inTerminal =
  (host: string): Agrees =>
  async (question) => {
    if (!process.stdin.isTTY || !process.stdout.isTTY)
      throw new CommandError(
        `${question} Only a person can say that: run \`rolltop setup --host ${host}\` in a terminal.`,
        "ask_user",
      );
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return /^y(es)?$/i.test((await terminal.question(`${question} (yes/no) [no]: `)).trim());
    } finally {
      terminal.close();
    }
  };

/**
 * This computer's pairing with a site (the one it has, when none is named) if that still accepts its key.
 * Pairing again would make it a new device, which can open nothing in the vault. So a host at which the same site is now, or
 * was, is not another one. The host that this computer is paired with says that. When it is gone, nobody but a person can: the
 * named one gets a request with the key only after their yes, as another site could use it at the present one.
 */
export async function workingPairing(asked?: string, agrees?: Agrees): Promise<ProfileConfig | undefined> {
  const config = loadConfig();
  if (!config?.device_id || !existsSync(paths.key())) return undefined;
  const host = asked ? hostOf(asked) : config.host.toLowerCase();
  try {
    const s = session();
    tryAgain();
    try {
      const { origin } = s;
      await expectSite(await signedFetch(s, "GET", STILL_PAIRED), origin);
    } catch (e) {
      if (!isGone(e) || host === config.host.toLowerCase()) throw e;
      await moveBy(s, host, agrees ?? inTerminal(host));
    }
    const { host: present, other_hosts: others = [] } = s.config;
    return [present, ...others].some((one) => one.toLowerCase() === host) ? s.config : undefined;
  } catch (e) {
    if (e instanceof CommandError && KEY_REFUSED.includes(e.code)) return undefined;
    throw e;
  }
}

/** Somebody names the host where the site is now, and the one from before is gone. */
async function moveBy(s: Session, host: string, agrees: Agrees): Promise<void> {
  const there = { ...s, ...siteOf({ ...s.config, host }) };
  if (
    !(await agrees(
      `${s.origin} is no site any more, or does not answer. Has it moved to ${there.origin}? Then this computer goes on there with the same key.`,
    ))
  )
    throw new CommandError(
      `Nothing was changed: this computer is paired with ${s.origin}. To pair it with another site: \`rolltop login --host ${host}\`, where it is a new device and opens nothing in the vault.`,
      "not_moved",
    );
  const answer = await expectSite(await asksForItself(there), there.origin);
  const named = hostsNamed(answer, there.origin);
  // It says nothing of hosts when it has been at one alone since the old one was given up.
  if (answer.headers.has(HOSTS_HEADER) && !named.includes(host)) throw notSite(there.origin);
  await goOnAt(s, host, named.length ? named : [s.config.host]);
}

/** Asks a site to let this computer in: with the code that comes back the owner approves it. */
async function startPairing(origin: string, name: string, publicKey: string): Promise<PairStartResponse> {
  try {
    const res = await fetch(`${origin}/api/v1/devices/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, public_key: publicKey } satisfies PairStart),
    });
    const body = (await res.json()) as PairStartResponse & Partial<ApiError>;
    if (!res.ok) throw new CommandError(body.error?.message ?? `The server answered ${res.status}.`, "pair_failed");
    return body;
  } catch (e) {
    if (e instanceof CommandError) throw e;
    throw new CommandError(`Could not reach ${origin}: ${(e as Error).message}`, "network");
  }
}

/** The keys of others that this computer knows, if it was paired with the same site before, maybe at another host. */
async function keepKnownKeys(host: string, hosts: string[]): Promise<void> {
  try {
    const before = loadConfig()?.host;
    if (!before || before === host || ![host, ...hosts].includes(before.toLowerCase())) return;
    await aloneWithNotes(() => carryNotes(before, host));
  } catch {
    // What is damaged here, the next command says that needs it. The computer is paired all the same.
  }
}

export const LOGIN_OPTIONS = { host: value, name: value, ...BROWSER_OPTIONS };

/**
 * Pairs this computer: makes a new Ed25519 key, asks the site for a code, and waits until
 * the owner approves it in the browser. Only the public key leaves this computer.
 */
export async function pair(options: Given<typeof LOGIN_OPTIONS>): Promise<void> {
  const asked = options.host ?? loadConfig()?.host;
  const host = asked && hostOf(asked);
  if (!host) throw new CommandError("Which deployment? Run `rolltop login --host rolltop.example.com`.", "no_host");
  const origin = originFor(host);
  const name = options.name ?? hostname();

  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const start = await startPairing(origin, name, publicKey.export({ format: "jwk" }).x!);
  console.log(`\nTo let "${name}" publish, open this page and approve it:\n\n  ${start.approve_url}\n`);
  console.log(`Check that the page shows the same code:  ${start.code}\n`);
  openBrowser(start.approve_url, options);
  console.log("Waiting for approval…");

  let hosts: string[] = [];
  const deadline = Date.parse(start.expires_at);
  while (Date.now() < deadline) {
    await pause(POLL_MS);
    const poll = await fetch(`${origin}/api/v1/devices/pair/${start.code}`)
      .then((res) => {
        hosts = hostsNamed(res, origin);
        return res.json() as Promise<PairPollResponse>;
      })
      .catch(() => undefined); // It is asked again anyway.
    if (poll?.status === "approved") {
      writePrivateFile(paths.key(), privateKey.export({ format: "pem", type: "pkcs8" }).toString());
      const others = hosts.filter((other) => other !== host);
      await keepKnownKeys(host, hosts);
      saveConfig({ host, ...(others.length && { other_hosts: others }), device_id: poll.device_id, device_name: name });
      console.log(`Approved. This computer can now publish to ${origin}.`);
      return;
    }
    if (poll?.status === "denied") throw new CommandError("The login request was denied.", "denied");
    if (poll?.status === "expired") break;
  }
  throw new CommandError("The login request expired. Run `rolltop login` again.", "expired");
}

export const login = command({
  name: "login",
  help: "  rolltop login --host <host>       Pair this computer (opens the browser for approval)",
  options: LOGIN_OPTIONS,
  run: ({ options }) => pair(options),
});
