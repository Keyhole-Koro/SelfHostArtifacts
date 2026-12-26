// What the site does once a day by itself: what is old goes, and what is still used stays.

import { clock } from "../fixed.mjs";
import { sha256 } from "../notes.mjs";
import { DAY, HOUR, MINUTE, PICTURE, PUBLIC, SECOND, tokenIn } from "../site.mjs";

export default async function cleanup(open, { migrations, config, notes }) {
  notes.addState("wrangler.toml", "all but the place of the code", config.text);
  await month(open, migrations);
  await fewVersions(open);
}

/** Runs the cleanup at the time given, and once more a second later. What lasts for some days goes in one of the two. */
async function around(site, time, what) {
  clock.now = time - SECOND;
  await site.cleanUp();
  await site.noteTables(`a second before ${what}`);
  await site.cleanUp();
  await site.noteTables(what);
}

async function month(open, migrations) {
  const site = open(PUBLIC);
  await site.noteSchema(migrations);
  const { alex, sam, robin, laptop } = await site.everybody();
  const start = clock.now;

  // Pages, with all that hangs on them: comments, labels, who may see them, who is there, what happened to them.
  const file = (text) => ({ "index.html": `<p>${text}</p>\n`, "site.css": `/* ${text} */\n` });
  const gone = await laptop.publish("Gone", file("Gone"), { project: "Harbor", labels: ["old"], text: "Gone" });
  const kept = await laptop.publish(
    "Kept",
    { ...file("Gone"), "only.txt": "Kept" },
    { project: "Harbor", labels: ["old", "new"], text: "Kept" },
  );
  await laptop.publish("Kept", file("Kept"), { id: kept, text: "Kept again" });
  for (const page of [gone, kept]) {
    await alex.post(`/a/${page}/comments`, { body: "Hello **there**" });
    await robin.post(`/a/${page}/comments`, { body: `Hello, @Alex Kim` });
    await alex.post(`/a/${page}/access`, { restriction: "view" });
    for (const { id } of [sam, robin]) await alex.post(`/a/${page}/access/people`, { user: id, can: "edit" });
    await alex.post(`/a/${page}/share`, {});
    await sam.get(`/a/${page}`);
    await robin.call("POST", `/a/${page}/presence`, {});
    await alex.call("POST", `/a/${page}/lease`, { token: tokenIn(await alex.get(`/a/${page}/token?lease=1`)) });
  }

  // Issues that belong to one of the pages, or have pictures of which one is used.
  const issue = async (body) =>
    (await laptop.send("POST", "/api/v1/issues", { project: "Harbor", key: "HAR", ...body })).json?.key;
  await issue({ title: "About a page", body: `See /a/${gone} and /a/${kept}` });
  const picture = async (bytes) => (await alex.call("POST", "/issues/files?project=Harbor", bytes)).json?.path;
  const used = await picture(PICTURE);
  await picture(Buffer.concat([PICTURE, Buffer.from("not used")]));
  await issue({ title: "With a picture", body: `![](${used})` });

  // What nobody has finished: an invite, a sign-in, a computer, a connection to GitHub, a secret, an upload.
  await alex.post("/settings/invites", {});
  await laptop.send("POST", "/api/v1/login-links", {});
  await site.ask("lost-laptop", "POST", "/api/v1/devices/pair", {
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "lost-laptop", public_key: "A".repeat(43) }),
  });
  await laptop.send("POST", "/api/v1/issues/hooks", { source: "my-org/app", project: "Harbor" });
  await laptop.send("POST", "/api/v1/secrets", { label: "A key", expires_in_hours: 1 });
  const uploaded = clock.now;
  await laptop.upload({ "never.txt": "Never published" });
  await site.noteTables("at the start");

  const deleted = clock.now;
  await laptop.send("DELETE", `/api/v1/artifacts/${gone}`);
  clock.now = deleted + 2 * MINUTE;
  await site.cleanUp();
  clock.now = deleted + 2 * HOUR;
  await site.cleanUp();
  await site.noteTables("two hours later");
  await around(site, uploaded + DAY + 2 * SECOND, "a day after the upload");
  await around(site, start + 7 * DAY, "a week later");
  await alex.get("/settings/trash");
  await around(site, deleted + 30 * DAY, "a month after the page was deleted");
  await alex.signIn();
  await site.read(
    [alex],
    [`/a/${kept}`, "/settings/trash", "/settings/log", "/issues/HAR-1", "/issues/HAR-2", used, "/activity"],
  );
  await alex.get(`/a/${gone}`);
  await around(site, start + 90 * DAY, "a quarter later");
  await around(site, start + 180 * DAY, "half a year later");
  clock.now += 40 * DAY;
  await site.cleanUp();
  await site.noteTables("at the end");
}

/** A site that keeps only the newest versions, and empties its trash sooner. */
async function fewVersions(open) {
  const site = open({ vars: { ...PUBLIC.vars, KEEP_VERSIONS: "2", TRASH_DAYS: "3" } });
  const { alex, laptop } = await site.everybody();
  const page = await laptop.publish("Often changed", { "index.html": "<p>1</p>", "same.txt": "Same" });
  for (const n of [2, 3, 4])
    await laptop.publish("Often changed", { "index.html": `<p>${n}</p>`, "same.txt": "Same" }, { id: page });
  const once = await laptop.publish("Once", { "index.html": "<p>1</p>" });
  // More files than the bucket names at once, which nobody needs any more.
  for (let n = 0; n <= 1000; n++) await site.env.BLOBS.put(`blobs/${sha256(`${n}`)}`, `${n}`);
  const deleted = clock.now;
  await laptop.send("DELETE", `/api/v1/artifacts/${once}`);
  clock.now = deleted + 2 * DAY;
  await site.cleanUp();
  await site.noteTables("with two versions");
  await site.read([alex], [`/a/${page}/versions`, `/a/${page}/v/1`, `/a/${page}/v/3`, `/a/${page}`]);
  await around(site, deleted + 3 * DAY, "with the trash emptied");
}
