export interface Env {
  DB: D1Database;
  BLOBS: R2Bucket;
  PAIR_LIMITER?: RateLimit;
  /** Search by meaning (src/pages/semantic.ts). Both optional: without them search goes by words. */
  AI?: Ai;
  VECTORS?: Vectorize;

  APP_HOST: string;
  /** The hosts at which the site was before, separated by commas. They go on leading to APP_HOST (src/site/moved.ts). */
  FORMER_HOSTS?: string;
  /** The host to which the site is about to move. It leads to APP_HOST already (scripts/move.mjs). */
  NEXT_HOST?: string;
  KEEP_VERSIONS?: string;
  TRASH_DAYS?: string;
  /** "true" skips sign-in and signs in as the owner. Refused unless APP_HOST is localhost. */
  DEV_LOGIN?: string;

  SESSION_SECRET: string;
  CONTENT_TOKEN_SECRET: string;
  /** With this the owner reads on the site what a pull request changes (issues/diffs.ts). A token that can only read. */
  GITHUB_READ_TOKEN?: string;
}

export interface Config {
  host: string;
  origin: string;
  /** Every origin that is or was the site's own, the present one first: a text may name any of them. */
  origins: readonly string[];
  /** Those at which people can have signed in: not the one to which the site is only about to move. */
  signInOrigins: readonly string[];
  /** Host name without the port: the WebAuthn relying party id. */
  rpId: string;
  keepVersions: number;
  trashDays: number;
  devLogin: boolean;
}

export function isLocalHost(host: string): boolean {
  const name = host.replace(/:\d+$/, "");
  return name === "localhost" || name === "127.0.0.1" || name === "[::1]";
}

function nonNegativeInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer, got "${value}"`);
  return n;
}

const originOf = (host: string): string => `${isLocalHost(host) ? "http" : "https"}://${host}`;
const rpIdOf = (host: string): string => host.replace(/:\d+$/, "");

/** This is not the host where the site is, but one at which it was before, or is about to be. */
export const isFormer = ({ origin, origins }: Config): boolean => origin !== origins[0];

/** The hosts for which passkeys are made that sign in here, as a passkey has them: without a port. */
export const rpIdsOf = (config: Config): string[] =>
  isFormer(config) ? [config.rpId] : config.signInOrigins.map((origin) => atOrigin(config, origin).rpId);

/** The same site, asked at one of its `origins`. */
export function atOrigin(config: Config, origin: string): Config {
  const { host } = new URL(origin);
  return { ...config, host, origin, rpId: rpIdOf(host) };
}

const HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*|\[::1\])(?::\d+)?$/;

/**
 * Whether a browser would name this host in just these words. It leaves out the port that goes without saying, so with that
 * one no request would be taken for one of the site's own pages; and some names cannot be an address at all.
 */
const isAsNamed = (host: string): boolean => URL.canParse(originOf(host)) && new URL(originOf(host)).host === host;

function formerHosts(value: string | undefined, present: string): string[] {
  const names = (value ?? "").split(",").map((name) => name.trim().toLowerCase());
  const hosts = [...new Set(names.filter(Boolean))];
  const wrong = hosts.find((host) => !HOST.test(host) || !isAsNamed(host));
  if (wrong !== undefined)
    throw new Error(`FORMER_HOSTS must be host names separated by commas, such as "pages.example.com", got "${wrong}"`);
  if (hosts.includes(present)) throw new Error(`FORMER_HOSTS names the present host itself (APP_HOST): "${present}"`);
  return hosts;
}

function nextHost(value: string | undefined, taken: string[]): string[] {
  const host = value?.trim().toLowerCase();
  if (!host) return [];
  if (!HOST.test(host) || !isAsNamed(host))
    throw new Error(`NEXT_HOST must be a host name such as "codesk.example.com", got "${host}"`);
  if (taken.includes(host)) throw new Error(`NEXT_HOST names a host that the site has already: "${host}"`);
  return [host];
}

export function loadConfig(env: Env): Config {
  const host = env.APP_HOST?.trim().toLowerCase();
  if (!host) throw new Error("APP_HOST is not set");
  if (!isAsNamed(host)) throw new Error(`APP_HOST must be a host name such as "codesk.example.com", got "${host}"`);
  const devLogin = env.DEV_LOGIN?.trim().toLowerCase() === "true";
  if (devLogin && !isLocalHost(host)) {
    throw new Error("DEV_LOGIN is only allowed when APP_HOST is localhost; remove it from this deployment");
  }
  if (!env.SESSION_SECRET || !env.CONTENT_TOKEN_SECRET) {
    throw new Error("SESSION_SECRET and CONTENT_TOKEN_SECRET must be set (wrangler secret put)");
  }
  const hosts = [host, ...formerHosts(env.FORMER_HOSTS, host)];
  return {
    host,
    origin: originOf(host),
    origins: [...hosts, ...nextHost(env.NEXT_HOST, hosts)].map(originOf),
    signInOrigins: hosts.map(originOf),
    rpId: rpIdOf(host),
    keepVersions: nonNegativeInt(env.KEEP_VERSIONS, 0, "KEEP_VERSIONS"),
    trashDays: nonNegativeInt(env.TRASH_DAYS, 30, "TRASH_DAYS"),
    devLogin,
  };
}
