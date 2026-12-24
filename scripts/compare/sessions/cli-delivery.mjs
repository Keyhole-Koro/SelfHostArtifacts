// The vault brings its values to where they are needed, with the programs and to the servers that keep them there.

import { Terminal } from "../commands.mjs";
import { clock } from "../fixed.mjs";
import { DAY, PUBLIC } from "../site.mjs";

export default async function delivery(open, version) {
  const site = open(PUBLIC);
  const at = new Terminal(site, version, "work-laptop");
  await at.pair(await site.owner("Alex Kim"));
  at.write({
    "smtp-value": "lantern\n",
    "circleci-token": "the token of CircleCI\n",
    "services/.env": 'export MAIL="old"\nOTHER=1\n',
  });
  /** What gcloud says when it is asked for the value of a version: the value, or JSON with it if that is wanted. */
  const kept = (secret, version, value) => {
    const command = `gcloud secrets versions access ${version} --secret ${secret} --project my-project`;
    at.says[command] = value;
    at.says[`${command} --format=json`] = JSON.stringify({ payload: { data: Buffer.from(value).toString("base64") } });
  };
  await at.runAll(`
    vault init
    vault create harbor-prod
    vault put harbor-prod MAIL --from smtp-value
    vault put harbor-prod CIRCLE --from circleci-token
    vault target
    vault target add harbor-prod MAIL
    vault target add harbor-prod MAIL gcp://my-project
    vault target add harbor-prod MAIL gcp://my-project/mail
    vault target add harbor-prod MAIL github://my-org/harbor/MAIL
    vault target add harbor-prod MAIL github://my-org/harbor/MAIL?environment=live
    vault target add harbor-prod MAIL wrangler://harbor-mail/MAIL --json
    vault target add harbor-prod MAIL circleci://gh/my-org/deploy/MAIL?token=harbor-prod/CIRCLE
    vault target add harbor-prod MAIL circleci://gh/my-org/other/MAIL
    vault target add harbor-prod MAIL envfile://${at.home}/services/.env#MAIL
    vault target add harbor-prod MAIL envfile://${at.home}/services/.env#MAIL --plaintext-ok
    vault target list
    vault target list harbor-prod CIRCLE
    vault status harbor-prod
    vault push`);

  // At first much goes wrong there.
  await at.run("vault push harbor-prod MAIL");
  at.says = {
    "gcloud secrets versions add": { err: "Created version [3] of the secret [mail].\n" },
    "gh secret set": "",
    "gh secret list": { err: "HTTP 403\n", code: 1 },
    "wrangler secret put": "Success\n",
    "wrangler secret list": "[]",
  };
  kept("mail", 3, "something else");
  const items = (...all) => Response.json({ items: all, next_page_token: null });
  at.elsewhere = (request) => {
    const { hostname, pathname, searchParams } = new URL(request.url);
    if (hostname !== "circleci.com") return undefined;
    if (request.headers.get("circle-token") !== "the token of CircleCI")
      return Response.json({ message: "No" }, { status: 401 });
    if (request.method === "PUT") return Response.json({ variable: "MAIL" });
    if (pathname.endsWith("/environment-variable"))
      return items({ variable: "MAIL", updated_at: "2027-03-01T12:00:00Z" });
    if (searchParams.has("page-token")) return items({ id: "context-2", name: "deploy" });
    return Response.json({ items: [{ id: "context-1", name: "test" }], next_page_token: "more" });
  };
  await at.run("vault push harbor-prod MAIL");
  await at.run("vault push harbor-prod MAIL --json", { env: { CIRCLECI_TOKEN: "another token" } });

  // Then it goes well, and is done again only when there is a new value.
  clock.now += DAY;
  kept("mail", 3, "lantern");
  Object.assign(at.says, {
    "gh secret list": JSON.stringify([{ name: "MAIL", updatedAt: "2027-03-02T09:00:00Z" }]),
    "wrangler secret list": JSON.stringify([{ name: "MAIL" }]),
  });
  const env = {
    ARTIFACT_GCLOUD: "gcloud",
    CIRCLECI_TOKEN: "the token of CircleCI",
    CIRCLECI_API_BASE: "https://circleci.com/api/v2/",
  };
  await at.run("vault push harbor-prod MAIL --force", { env });
  await at.runAll(`
    vault push harbor-prod
    vault status harbor-prod --json
    vault target list harbor-prod MAIL
    vault put harbor-prod MAIL --from circleci-token
    vault push harbor-prod --dry-run
    vault push harbor-prod --only gcp --no-verify
    vault status
    vault target remove harbor-prod MAIL
    vault target remove harbor-prod MAIL gcp://my-project/mail`);
  const { json: left } = await at.run("vault target list harbor-prod MAIL --json");
  await at.run(`vault target remove harbor-prod MAIL ${left?.[0].id} --json`);
  const removed = () => site.change("update vault_targets set removed_at = '2027-03-02T10:00:00.000Z'");
  await at.run(`vault target remove harbor-prod MAIL ${left?.[1].id}`, {
    meanwhile: [["GET /api/v1/vault/collections/harbor-prod/secrets/MAIL/targets", removed]],
  });

  // A value that is at Google already.
  at.says["gcloud secrets versions describe"] = "projects/my-project/secrets/door/versions/7\n";
  kept("door", 7, "1234");
  kept("gate", 7, "5678");
  await at.runAll(`
    vault import harbor-prod
    vault import harbor-prod DOOR github://my-org/harbor/DOOR
    vault import harbor-prod DOOR gcp://my-project/door --description "The front door"
    vault import harbor-prod GATE gcp://my-project/gate --used-by "The guard" --json`);
  await at.run("vault import harbor-prod SHED");
  await at.run("vault import harbor-prod SHED nowhere");
  const denied = { err: "PERMISSION_DENIED\n", code: 1 };
  at.says["gcloud secrets versions access"] = denied;
  await at.run("vault import harbor-prod SHED gcp://my-project/shed");
  at.says["gcloud secrets versions describe"] = denied;
  await at.run("vault import harbor-prod SHED gcp://my-project/shed");
  await site.noteTables("at the end");
}
