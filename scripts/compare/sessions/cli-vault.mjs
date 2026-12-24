// The vault from the command line: it is opened with a key of each computer, and with one on paper.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Terminal } from "../commands.mjs";
import { PUBLIC } from "../site.mjs";

export default async function vault(open, version) {
  const site = open(PUBLIC);
  const alex = await site.owner("Alex Kim");
  const [at, other] = ["work-laptop", "old-desktop"].map((name) => new Terminal(site, version, name));
  for (const computer of [at, other]) await computer.pair(alex);
  await at.runAll(`
    vault
    vault list
    vault devices
    vault create harbor-prod`);
  const { json: made } = await at.run("vault init --json");
  await at.runAll(`
    vault init
    vault key
    vault create
    vault create harbor-prod
    vault create lantern --json
    vault list harbor-prod`);

  // Values go in, and out to where they are needed.
  at.write({ value: "from a file\r\n" });
  await at.runAll(`
    vault put harbor-prod
    vault put harbor-prod SMTP
    vault put harbor-prod SMTP --generate --bytes 8
    vault put harbor-prod SMTP --from value --description "Sends mail" --used-by "The ferry service"
    vault put harbor-prod SMTP --generate --json
    vault put harbor-prod TOKEN --generate --bytes 16`);
  await at.run("vault put harbor-prod SMTP --stdin", { input: "piped in\n" });
  at.says = { "gh secret set": "Set.\n", "wrangler secret put": { err: "No such worker\n", code: 1 } };
  await at.runAll(`
    vault use harbor-prod SMTP
    vault use harbor-prod SMTP --reveal
    vault use harbor-prod SMTP --reveal --json --version 1
    vault use harbor-prod SMTP --out kept/smtp
    vault use harbor-prod SMTP --run -- gh secret set SMTP --repo my-org/harbor
    vault use harbor-prod SMTP --run -- wrangler secret put SMTP --name harbor-mail
    vault show harbor-prod
    vault show harbor-prod SMTP --json
    vault ledger harbor-prod
    vault ledger harbor-prod SMTP --description "" --used-by "Nobody"
    vault ledger harbor-prod TOKEN --used-by "The ferry"
    vault ledger harbor-prod TOKEN --description "For the ferry" --json
    vault list harbor-prod
    vault list --json`);

  // Another computer may read, and may no more.
  await other.runAll(`
    vault use harbor-prod SMTP --reveal
    vault key --json`);
  await at.runAll(`
    vault devices
    vault devices --json
    vault grant harbor-prod
    vault grant harbor-prod old-desktop`);
  await other.runAll(`
    vault use harbor-prod SMTP --reveal
    vault list`);
  await at.runAll(`
    vault rotate
    vault rotate harbor-prod
    vault revoke harbor-prod
    vault revoke harbor-prod old-desktop
    vault revoke harbor-prod old-desktop --json`);

  // With the key on paper it may again.
  other.write({ paper: `${made?.recovery_key.toUpperCase().replaceAll("-", " ")}\n` });
  await other.run("vault recover --recovery-key 0000-0000");
  await other.run("vault recover --recovery-key who-knows?");
  await other.run(`vault recover --recovery-key ${"0000-".repeat(12)}0000`);
  const recover = "vault recover --recovery-key-file paper";
  const without = (path, what) => [[`GET /api/v1/vault/${path}`, (it) => Response.json({ ...it, ...what })]];
  await other.run(recover, { meanwhile: without("owner", { wraps: [] }) });
  await other.run(recover, { meanwhile: without("collections/harbor-prod/owner-grant", { grant: null }) });
  await other.run(recover);
  await other.run("vault recover --json", { input: `${made?.recovery_key}\n` });
  await at.runAll(`
    vault grant harbor-prod old-desktop --json
    vault destroy harbor-prod
    vault destroy harbor-prod SMTP --version 0
    vault destroy harbor-prod SMTP --version 1
    vault destroy harbor-prod SMTP --version 1 --json
    vault destroy harbor-prod TOKEN
    vault show harbor-prod SMTP`);
  await other.run("vault key --replace");
  const config = readFileSync(join(other.home, ".config/artifact/default/config.json"), "utf8");
  await alex.post(`/settings/devices/${JSON.parse(config).device_id}/revoke`, {});
  await at.run("vault devices");
  await site.noteTables("at the end");

  // On another site the owner key gets there, but the answer to it does not come back.
  const second = open(PUBLIC);
  const alone = new Terminal(second, version, "new-laptop");
  await alone.pair(await second.owner("Alex Kim"));
  await alone.run("vault init", { meanwhile: [["PUT /api/v1/vault/owner", () => Response.error()]] });
  await alone.run("vault init");
}
