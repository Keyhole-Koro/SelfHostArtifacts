import { generateKeyPairSync } from "node:crypto";
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import type { ApiError, PairPollResponse, PairStart, PairStartResponse } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { command } from "../operation.ts";
import { type Given, value } from "../options.ts";
import { pause } from "../pause.ts";
import { loadConfig, originFor, type ProfileConfig, paths, saveConfig, writePrivateFile } from "../profile.ts";
import { BROWSER_OPTIONS, openBrowser } from "./browser.ts";

const POLL_MS = 2000;

const hostOf = (host: string) => host.replace(/^https?:\/\//, "").replace(/\/+$/, "");

/** The errors when this computer's key does not work. Pairing again mends nothing else, such as a wrong clock. */
const KEY_REFUSED = ["unknown_device", "bad_signature", "damaged_key"];

/**
 * This computer's pairing with a site (the one it has, when none is named) if that still accepts its key.
 * Pairing again would make it a new device, which can open nothing in the vault.
 */
export async function workingPairing(host?: string): Promise<ProfileConfig | undefined> {
  const config = loadConfig();
  if (!config?.device_id || !existsSync(paths.key())) return undefined;
  if (host && hostOf(host).toLowerCase() !== config.host.toLowerCase()) return undefined;
  try {
    await signedJson(session(), "GET", "/api/v1/artifacts?limit=1");
    return config;
  } catch (e) {
    if (e instanceof ArtifactError && KEY_REFUSED.includes(e.code)) return undefined;
    throw e;
  }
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
    if (!res.ok) throw new ArtifactError(body.error?.message ?? `The server answered ${res.status}.`, "pair_failed");
    return body;
  } catch (e) {
    if (e instanceof ArtifactError) throw e;
    throw new ArtifactError(`Could not reach ${origin}: ${(e as Error).message}`, "network");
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
  if (!host) throw new ArtifactError("Which deployment? Run `artifact login --host artifacts.example.com`.", "no_host");
  const origin = originFor(host);
  const name = options.name ?? hostname();

  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const start = await startPairing(origin, name, publicKey.export({ format: "jwk" }).x!);
  console.log(`\nTo let "${name}" publish, open this page and approve it:\n\n  ${start.approve_url}\n`);
  console.log(`Check that the page shows the same code:  ${start.code}\n`);
  openBrowser(start.approve_url, options);
  console.log("Waiting for approval…");

  const deadline = Date.parse(start.expires_at);
  while (Date.now() < deadline) {
    await pause(POLL_MS);
    const poll = await fetch(`${origin}/api/v1/devices/pair/${start.code}`)
      .then((res) => res.json() as Promise<PairPollResponse>)
      .catch(() => undefined); // It is asked again anyway.
    if (poll?.status === "approved") {
      writePrivateFile(paths.key(), privateKey.export({ format: "pem", type: "pkcs8" }).toString());
      saveConfig({ host, device_id: poll.device_id, device_name: name });
      console.log(`Approved. This computer can now publish to ${origin}.`);
      return;
    }
    if (poll?.status === "denied") throw new ArtifactError("The login request was denied.", "denied");
    if (poll?.status === "expired") break;
  }
  throw new ArtifactError("The login request expired. Run `artifact login` again.", "expired");
}

export const login = command({
  name: "login",
  help: "  artifact login --host <host>      Pair this computer (opens the browser for approval)",
  options: LOGIN_OPTIONS,
  run: ({ options }) => pair(options),
});
