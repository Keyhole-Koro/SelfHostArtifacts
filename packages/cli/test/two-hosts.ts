import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOSTS_HEADER } from "@rolltop/shared";
import type { ProfileConfig } from "../src/profile.ts";
import { type Answer, type CliFixture, cliFixture, type Reply } from "./cli-fixture.ts";

/** A site that has a second host beside the one that this computer is paired with, and can move from one to the other. */

export const ID = "x7k2m9q4p1r8t3v6";
/** What the command asks a host with its key, before it goes there. */
export const CHEAP = "GET /api/v1/artifacts?limit=1";

type Which = "before" | "now";

export interface TwoHosts {
  /** It is here in the beginning, and says nothing of another host. */
  before: CliFixture;
  now: CliFixture;
  hosts: Record<Which, string>;
  /** The hosts of the site as each of the two names them, the present one first. */
  named: Partial<Record<Which, string>>;
  /** What a host answers before anything else, if a test gives it something to say. */
  first: Partial<Record<Which, () => ReturnType<Answer>>>;
  /** The links of the pages that were published. */
  links: string[][];
  moveTo(there: Which): void;
  /** The settings of this computer, and its key. */
  config(): ProfileConfig;
  key(): string;
  close(): Promise<unknown>;
}

export async function siteOnTwoHosts(): Promise<TwoHosts> {
  const answers =
    (which: Which): Answer =>
    (method, url, body) =>
      t.first[which]?.() ?? answer(which, method, url, body);

  const answer = (which: Which, method: string, url: string, body: string): Reply => {
    const [{ origin }, hosts] = [t[which], t.named[which]];
    const say = (json: unknown): Reply => ({ json, ...(hosts && { headers: { [HOSTS_HEADER]: hosts } }) });
    if (url === "/api/v1/devices/pair") {
      const expires_at = new Date(Date.now() + 60_000).toISOString();
      return say({ code: "ABCD", approve_url: `${origin}/pair/ABCD`, expires_at });
    }
    if (url.startsWith("/api/v1/devices/pair/")) return say({ status: "approved", device_id: "dev2" });
    if (url === "/api/v1/blobs/check") return say({ missing: [] });
    if (url === "/api/v1/login-links") return say({ url: `${origin}/auth/link/x` });
    if (url.includes("/files/")) return { ...say(undefined), text: "<h1>Tides</h1>" };
    if (method === "POST" || method === "PUT") t.links.push((JSON.parse(body) as { links: string[] }).links);
    const versions = [{ version: 1, entry: "index.html", files: { "index.html": {} } }];
    return say({ id: ID, url: page(t[which]), title: "Tides", project: null, version: 1, versions, artifacts: [] });
  };

  const before = await cliFixture(answers("before"));
  const now = await cliFixture(answers("now"), before);
  const file = join(before.profile, "config.json");
  const t: TwoHosts = {
    before,
    now,
    hosts: { before: new URL(before.origin).host, now: new URL(now.origin).host },
    named: {},
    first: {},
    links: [],
    moveTo(there) {
      const [present, former] = there === "now" ? [t.hosts.now, t.hosts.before] : [t.hosts.before, t.hosts.now];
      t.named = { before: `${present}, ${former}`, now: `${present}, ${former}` };
    },
    config: () => JSON.parse(readFileSync(file, "utf8")) as ProfileConfig,
    key: () => readFileSync(join(before.profile, "key.pem"), "utf8"),
    close: () => Promise.all([before.close(), now.close()]),
  };
  writeFileSync(file, JSON.stringify({ ...t.config(), vault_member_id: "member1", vault_public_key: "made-up" }));
  return t;
}

export const page = ({ origin }: CliFixture): string => `${origin}/a/${ID}`;

/** What is said when the command goes to another host. */
export const goesTo = ({ origin }: CliFixture): string =>
  `The site has moved to ${origin}. This computer goes on there with the same key.\n`;
