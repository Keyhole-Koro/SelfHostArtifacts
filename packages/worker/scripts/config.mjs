// Renders wrangler.local.toml (the deployment's config) from wrangler.toml. Used by deploy.mjs
// and, in GitHub Actions, by write-config.mjs. deploy.mjs also hands wrangler the generated
// Worker secrets through withSecretsFile().
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainToUnicode } from "node:url";

export const LOCAL = "wrangler.local.toml";
/** The Vectorize index for search by meaning: bge-m3 vectors, compared by cosine. */
export const VECTOR_INDEX = "artifacts-pages";
export const VECTOR_DIMENSIONS = 1024;

const HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;
// Not every xn--… is a name. Node 22 and 24 have nothing for one that is none, and Node 26 gives it back as it is.
const readable = (label) => !label.startsWith("xn--") || !["", label].includes(domainToUnicode(label));
/** Whether it is a hostname, as it can be a custom domain, and one that a browser takes. */
export const isHost = (name) => HOST.test(name) && URL.canParse(`https://${name}`) && name.split(".").every(readable);

/** The hostnames in a text that has commas between them, as FORMER_HOSTS and the Worker have it. */
export const hostsIn = (text = "") => [
  ...new Set(
    text
      .split(",")
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  ),
];

/**
 * Calls `use` (synchronously) with the path of a JSON file holding `secrets`, for
 * `wrangler secret bulk`, and removes it afterwards, also when `use` throws. The file is created
 * exclusively (0600) in a new directory that only we can open (0700), so nothing planted under a
 * predictable name in a shared temp directory can receive the values.
 */
export function withSecretsFile(secrets, use) {
  const dir = mkdtempSync(join(tmpdir(), "rolltop-secrets-"));
  try {
    const file = join(dir, "secrets.json");
    writeFileSync(file, JSON.stringify(secrets), { mode: 0o600, flag: "wx" });
    return use(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function check(name, value, pattern) {
  if (!pattern.test(value)) throw new Error(`${name} looks wrong: "${value}"`);
  return value;
}

/** Others lead to `host` too: `former`, where the site was before, and `next`, where it is about to be (move.mjs). */
export function renderConfig({ host, former = [], next, keep = "0", trash = "30", dbId }) {
  if (!isHost(host)) throw new Error(`APP_HOST must be a host name such as "rolltop.example.com", got "${host}"`);
  const wrong = former.find((name) => !isHost(name));
  if (wrong !== undefined)
    throw new Error(`FORMER_HOSTS must be host names separated by commas, such as "pages.example.com", got "${wrong}"`);
  if (former.includes(host)) throw new Error(`FORMER_HOSTS names the present host itself (APP_HOST): "${host}"`);
  if (next && (!isHost(next) || [host, ...former].includes(next)))
    throw new Error(`NEXT_HOST must be another host name, got "${next}"`);
  check("KEEP_VERSIONS", keep, /^\d+$/);
  check("TRASH_DAYS", trash, /^\d+$/);
  check("D1 database id", dbId, /^[0-9a-f-]{36}$|^<.*>$/);
  const base = readFileSync("wrangler.toml", "utf8")
    .replace(/^APP_HOST = .*$/m, `APP_HOST = "${host}"`)
    .replace(/^KEEP_VERSIONS = .*$/m, `KEEP_VERSIONS = "${keep}"`)
    .replace(/^TRASH_DAYS = .*$/m, `TRASH_DAYS = "${trash}"`)
    .replace(/^# FORMER_HOSTS = .*$/m, (example) =>
      [
        former.length ? `FORMER_HOSTS = "${former.join(", ")}"` : example,
        ...(next ? [`NEXT_HOST = "${next}"`] : []),
      ].join("\n"),
    )
    .replace(/^# Skips sign-in.*\n.*\n/m, "") // comment line + DEV_LOGIN: never in a deployment
    .replace(/^database_id = .*$/m, `database_id = "${dbId}"`)
    .replace(/^# Development defaults[\s\S]*?\n(?=name = )/m, "");
  // Search by meaning: Workers AI embeds the pages into a Vectorize index (src/pages/semantic.ts).
  // Only deployments have them, so tests and wrangler dev search by words alone.
  return `# Generated from wrangler.toml. Not committed: it holds your hostname and account's resource ids.\n${base}
${[host, ...former, ...(next ? [next] : [])].map((name) => `[[routes]]\npattern = "${name}"\ncustom_domain = true\n`).join("\n")}
[ai]
binding = "AI"

[[vectorize]]
binding = "VECTORS"
index_name = "${VECTOR_INDEX}"
`;
}
