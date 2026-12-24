// Secrets from the command line, handed to somebody by a link.

import { Terminal } from "../commands.mjs";
import { PUBLIC } from "../site.mjs";

/** The key of the browser that opens the links: a point on the curve P-256. */
const KEY = "BN9IOlaTgqLbtlW44HLAcRdCLayJ6lglnymVn4SfwIssix3YR1Q4k7Zo93wLXViaRLWemIEl2iri04T5yS1qTh4";

export default async function secrets(open, version) {
  const site = open(PUBLIC);
  const at = new Terminal(site, version, "work-laptop");
  await at.pair(await site.owner("Alex Kim"));
  at.write({
    ".env":
      '# mail\nexport SMTP_USER=harbor\nSMTP_PASSWORD="a \\"quoted\\" one\\nof two lines"\n\nEMPTY=\nTOKEN=\'as it is\' # not this\n',
    "keys.json": '{"items": [{"name": "Door", "value": "1234"}, {"name": "Shed", "value": "5678"}]}',
  });
  /** What whoever got the link does with it. */
  const opens = (url, path = "", body) =>
    site.ask("Whoever got the link", body ? "POST" : "GET", `${new URL(url).pathname}${path}`, {
      headers: { origin: site.origin },
      body,
    });
  await at.runAll(`
    secret
    secret status
    secret share
    secret share .env --label Mail
    secret share .env --label Mail --key SMTP_USER --key SMTP_PASSWORD --key TOKEN`);
  const { json: shared } = await at.run(
    'secret share .env --label Mail --key "SMTP_USER=Who sends" --key SMTP_PASSWORD --hours 1 --json',
  );
  await at.run("secret request");
  const {
    json: { id, url },
  } = await at.run('secret request --label "Mail password" --hours 24 --json');
  await at.run(`secret status ${id}`);
  await at.run(`secret send ${id} keys.json`);
  await opens(url);
  await opens(url, "/claim", JSON.stringify({ public_key: KEY }));
  await at.runAll(`
    secret status ${id}
    secret send
    secret send ${id} keys.json --key Door=Front --key Shed
    secret status --limit 2
    secret status --json`);
  await opens(url, "/received", " ");
  const { out } = await at.run('secret request --label "The other door"');
  const [link] = /https:\S+/.exec(out);
  await opens(link, "/claim", JSON.stringify({ public_key: KEY }));
  await at.run(`secret send ${/\b[0-9a-z]{16}\b/.exec(out)[0]} keys.json --json`);
  await at.runAll(`
    secret status ${id} --json
    secret delete
    secret delete ${shared?.id}
    secret delete ${shared?.id} --json`);
  await site.noteTables("at the end");
}
