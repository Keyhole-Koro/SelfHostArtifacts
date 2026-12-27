#!/usr/bin/env node
// Interactive first deployment (and safe to re-run): creates D1 and R2 if missing, writes
// wrangler.local.toml, applies migrations, deploys, and sets the secrets that are not set yet.
//
//   pnpm run deploy                from here or from the root of the repository
//   pnpm run deploy --owner-link   also print a new one-time owner link (e.g. after losing your passkeys)
//   pnpm run deploy --give-up <h>  let a former hostname, which still leads to the site, end
//   pnpm run deploy --dry-run      only print the wrangler.local.toml it would write
//
// Another hostname than the last time moves the site (move.mjs).

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { hostsIn, isHost, LOCAL, renderConfig, VECTOR_DIMENSIONS, VECTOR_INDEX, withSecretsFile } from "./config.mjs";
import { asksToLeadOn, comesToLeadTo, givesUp, standsAt } from "./move.mjs";
import { count, DB_NAME, wrangler } from "./wrangler.mjs";

const DRY_RUN = process.argv.includes("--dry-run");
const OWNER_LINK = process.argv.includes("--owner-link");
const GIVE_UP = process.argv.includes("--give-up")
  ? (process.argv[process.argv.indexOf("--give-up") + 1] ?? "").toLowerCase()
  : undefined;
const OWNER_LINK_DAYS = 1;
const BUCKET = "artifacts-blobs";

const rl = createInterface({ input: process.stdin, terminal: false });
// Reading from the iterator keeps lines that arrive before the question (piped input).
const lines = rl[Symbol.asyncIterator]();

async function ask(question, fallback) {
  process.stdout.write(fallback ? `${question} [${fallback}]: ` : `${question}: `);
  const { value, done } = await lines.next();
  if (done && !fallback) throw new Error(`No answer for "${question}".`);
  return (value ?? "").trim() || fallback || "";
}

async function yesOrNo(question, fallback) {
  for (;;) {
    const answer = (await ask(`${question} (yes/no)`, fallback)).toLowerCase();
    if (["yes", "y"].includes(answer)) return true;
    if (["no", "n"].includes(answer)) return false;
  }
}

function previous() {
  if (!existsSync(LOCAL)) return {};
  const text = readFileSync(LOCAL, "utf8");
  const get = (key) => new RegExp(`^${key} = "([^"]*)"`, "m").exec(text)?.[1];
  return {
    host: get("APP_HOST"),
    former: hostsIn(get("FORMER_HOSTS")),
    next: get("NEXT_HOST"),
    keep: get("KEEP_VERSIONS"),
    trash: get("TRASH_DAYS"),
    dbId: get("database_id"),
  };
}

/** How many people have a passkey, but none that is known to be for one of `hosts`. */
function withoutPasskeyFor(hosts) {
  const names = hosts.map((host) => `'${host}'`).join(", "); // each was seen to be a hostname
  try {
    return count(
      `select count(distinct user_id) as n from passkeys where user_id not in (select user_id from passkeys where rp_id in (${names}))`,
    );
  } catch {
    // A site from before that was noted.
    return count("select count(distinct user_id) as n from passkeys");
  }
}

/**
 * A one-time owner invite, written straight into D1 (only its hash). Made when the deployment has
 * no owner yet, or on --owner-link to recover access. Whoever opens it first becomes an owner.
 */
function ownerInvite(host) {
  if (!OWNER_LINK && count("select count(*) as n from users where role = 'root'") > 0) return undefined;
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  const expires = new Date(Date.now() + OWNER_LINK_DAYS * 864e5).toISOString();
  wrangler([
    "d1",
    "execute",
    DB_NAME,
    "--remote",
    "-c",
    LOCAL,
    "--command",
    `insert into invites (token_hash, role, created_by, expires_at) values ('${hash}', 'root', null, '${expires}')`,
  ]);
  return `https://${host}/invite/${token}`;
}

async function main() {
  const prev = previous();
  console.log("Deploy Rolltop to your Cloudflare account.\n");

  if (!DRY_RUN) {
    try {
      console.log(
        wrangler(["whoami"])
          .split("\n")
          .find((l) => l.includes("associated with")) ?? "Logged in to Cloudflare.",
      );
    } catch {
      console.error("Log in first: npx wrangler login");
      process.exit(1);
    }
  }

  const host = (await ask("Hostname (a subdomain of a zone on this account)", prev.host)).toLowerCase();
  if (!isHost(host)) throw new Error(`Not a hostname: ${host}`);
  const keep = await ask("Versions to keep of each page (0 = all)", prev.keep ?? "0");
  const trash = await ask("Days before the trash is emptied", prev.trash ?? "30");

  const old = prev.host && prev.host !== host && isHost(prev.host) ? prev.host : undefined;
  let former = (prev.former ?? []).filter((name) => name !== host);
  const lost = DRY_RUN ? undefined : () => withoutPasskeyFor([host, ...former.filter((name) => name !== GIVE_UP)]);
  if (old && (await asksToLeadOn(yesOrNo, old, host, lost))) former = [old, ...former];
  // The host to which it was to move the last time, when that was not to be yet.
  let next = prev.next === host ? undefined : prev.next;
  if (old && next) {
    console.log(`\n${next}, to which the site has not moved, does not lead here any more.`);
    next = undefined;
  }
  if (GIVE_UP !== undefined) {
    if (!GIVE_UP) throw new Error("Name the hostname to give up: pnpm run deploy --give-up pages.example.com");
    if (GIVE_UP !== next && !former.includes(GIVE_UP)) throw new Error(`${GIVE_UP} does not lead here.`);
    if (!(await givesUp(yesOrNo, GIVE_UP, GIVE_UP === next ? undefined : lost)))
      throw new Error("Nothing was changed.");
    if (GIVE_UP === next) next = undefined;
    former = former.filter((name) => name !== GIVE_UP);
  }

  let dbId = prev.dbId && !/^0{8}-/.test(prev.dbId) ? prev.dbId : undefined;
  if (DRY_RUN) dbId ??= "<created on deploy>";
  if (!dbId) {
    const existing = JSON.parse(wrangler(["d1", "list", "--json"])).find((d) => d.name === DB_NAME);
    if (existing) dbId = existing.uuid;
    else {
      const out = wrangler(["d1", "create", DB_NAME]);
      dbId = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.exec(out)?.[0];
      if (!dbId) throw new Error(`Could not read the database id from:\n${out}`);
    }
    console.log(`D1 database ${DB_NAME}: ${dbId}`);
  }

  const toml = renderConfig({ host, former, next, keep, trash, dbId });
  if (DRY_RUN) {
    if (old)
      console.log(`
It would be deployed twice: first with ${host} leading to ${old}, and once that is seen to work, with this:`);
    console.log(`\n--- ${LOCAL} ---\n${toml}`);
    return;
  }
  // What was prepared the last time need not be done again. A name that is new is not looked up before Cloudflare has it:
  // that there is none would be remembered on the way for a while.
  const isKnown = [prev.next, ...(prev.former ?? [])].includes(host);
  const isPrepared = !old || (isKnown && (await standsAt(host)) === old);
  if (isPrepared) writeFileSync(LOCAL, toml);
  else {
    const before = [...new Set([...(prev.former ?? []), ...former])].filter((name) => name !== old);
    const about = before.includes(host) ? undefined : host;
    writeFileSync(LOCAL, renderConfig({ host: old, former: before, next: about, keep, trash, dbId }));
  }

  if (!wrangler(["r2", "bucket", "list"]).includes(BUCKET)) {
    wrangler(["r2", "bucket", "create", BUCKET], { inherit: true });
  }

  // The index that search by meaning keeps its vectors in.
  if (!wrangler(["vectorize", "list"]).includes(VECTOR_INDEX)) {
    wrangler(["vectorize", "create", VECTOR_INDEX, `--dimensions=${VECTOR_DIMENSIONS}`, "--metric=cosine"], {
      inherit: true,
    });
  }

  wrangler(["d1", "migrations", "apply", DB_NAME, "--remote", "-c", LOCAL], { inherit: true });
  wrangler(["deploy", "-c", LOCAL], { inherit: true });

  let existingSecrets = [];
  try {
    existingSecrets = JSON.parse(wrangler(["secret", "list", "-c", LOCAL, "--format", "json"])).map((s) => s.name);
  } catch {
    // first deployment
  }
  const secrets = {};
  for (const name of ["SESSION_SECRET", "CONTENT_TOKEN_SECRET"]) {
    if (!existingSecrets.includes(name)) secrets[name] = randomBytes(32).toString("base64url");
  }
  if (Object.keys(secrets).length) {
    withSecretsFile(secrets, (file) => wrangler(["secret", "bulk", file, "-c", LOCAL], { inherit: true }));
  }

  if (!isPrepared) {
    console.log(`\nWaiting until https://${host} answers. Its certificate may take some minutes…`);
    if (!(await comesToLeadTo(old, host)))
      throw new Error(
        `https://${host} does not lead to ${old} yet, so nothing has moved: the site is at https://${old} as before. ` +
          "A new certificate can take a while, and so can a name that was looked up before it was there. " +
          "Run this again later with the same answers, and it goes on from there.",
      );
    writeFileSync(LOCAL, toml);
    wrangler(["deploy", "-c", LOCAL], { inherit: true });
  }

  const ownerLink = ownerInvite(host);
  if (ownerLink) {
    console.log(`
Open this link to create the owner's passkey (works once, for ${OWNER_LINK_DAYS} day):

  ${ownerLink}
`);
  }

  console.log(`\nDeployed: https://${host}`);
  for (const name of former) console.log(`https://${name} leads there.`);
  if (next) console.log(`It has not moved to ${next} yet. To go on with that, run this again with that hostname.`);
  if (old && former.includes(old))
    console.log(`
Computers that are paired already need nothing: the command hears of the move by itself, and one from before 1.0 goes
on at the old address.`);
  else
    console.log(`
Next, on each computer whose agents should publish:

  npm i -g @keyhole-koro/rolltop
  rolltop setup --host ${host}`);
  if (old || GIVE_UP !== undefined)
    console.log(`
If you deploy from GitHub too, set these variables of the repository before the next push to \`publish\`, which puts the
site where they say:

  APP_HOST      ${host}
  FORMER_HOSTS  ${former.join(", ") || "(none: delete it)"}`);
  console.log("");
}

main()
  .catch((e) => {
    console.error(e.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => rl.close());
