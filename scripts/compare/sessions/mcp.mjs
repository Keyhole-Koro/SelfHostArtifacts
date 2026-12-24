// The MCP server: what it says of its tools, and each of them as an agent calls it, with what it needs and without.

import { rmSync } from "node:fs";
import { Terminal } from "../commands.mjs";
import { PICTURE, PUBLIC } from "../site.mjs";

const html = (title, body = "") => `<!doctype html>\n<title>${title}</title>\n<h1>${title}</h1>\n${body}\n`;

export default async function mcp(open, version) {
  const site = open(PUBLIC);
  const { alex, laptop } = await site.everybody();
  const at = new Terminal(site, version, "new-laptop");
  const stranger = await at.mcp(); // before the computer is let in
  await stranger.call("list");
  await stranger.close();
  await at.pair(alex);
  const other = new Terminal(site, version, "old-desktop");
  await other.pair(alex);
  await other.run("vault key");
  at.repository("harbor", "hrb-1-oil");
  const agent = await at.mcp();
  await pages(agent, at, laptop);
  await issues(agent, at);
  await vault(agent, at, other);
  await secrets(agent, at, site);
  await agent.close();
  await site.noteTables("at the end");
}

async function pages({ call }, at, laptop) {
  for (const [tool, given] of [
    ["list"],
    ["list", { project: "Lantern" }],
    ["list", { label: "x" }],
    ["activity"],
    ["search", { query: "oil" }],
    ["design"],
  ])
    await call(tool, given);
  const own = { labels: ["design-instructions"] };
  await laptop.publish("How pages look", { "look.md": "# How pages look\n\nCalm.\n" }, own);
  at.write({
    "harbor/plan.html": html("The plan", "<p>Where the lantern goes.</p>"),
    "harbor/site.css": "h1 { color: teal }\n",
    "harbor/crane.png": PICTURE,
    "harbor/tides/index.html": html("Tide tables"),
    "harbor/tides/data.json": "[4.1]\n",
    "harbor/oil.md": "# Oil\n",
    "harbor/atlas/artifact-set.json": JSON.stringify({
      set: "atlas",
      source: { repo: "my-org/atlas", commit: "0000001" },
      pages: [
        { key: "top", title: "Atlas", entry: "index.html" },
        { key: "north", title: "The north", entry: "north.html", parent: "top" },
      ],
    }),
    "harbor/atlas/index.html": html("Atlas"),
    "harbor/atlas/north.html": html("The north"),
  });
  const file = (path) => `${at.folder}/${path}`;
  const pageIn = (said) => /https:\S+?\/a\/\w+/.exec(said)?.[0];
  const plan = pageIn(await call("publish", { file_path: file("plan.html") }));
  await call("design", { project: " harbor " });
  await call("publish", {
    file_path: file("plan.html"),
    title: "Harbor plan",
    description: "What is built",
    labels: ["plan"],
    allow_connect: ["api.example.com"],
    files: { "css/site.css": "site.css", "crane.png": file("crane.png") },
  });
  const tides = pageIn(await call("publish", { file_path: file("tides"), parent: plan }));
  await laptop.publish("Red", { "index.html": html("Red") }, own);
  await call("publish", { file_path: file("oil.md"), project: "Lantern" });
  await call("publish", { file_path: file("tides"), url: plan });
  await call("publish", { file_path: file("atlas"), project: "Lantern" });
  await call("publish", { file_path: file("atlas"), prune: true });

  // What is no page, and no set of pages.
  at.write({
    "harbor/notes.txt": "Oil for the lantern\n",
    "harbor/empty/readme.txt": "Nothing to open first\n",
    "harbor/bad name.html": html("A name with a space"),
    "harbor/large.html": Buffer.alloc(25 * 1024 * 1024 + 1, "x"),
  });
  for (const wrong of [
    {},
    { file_path: file("none.html") },
    { file_path: file("notes.txt") },
    { file_path: file("empty") },
    { file_path: file("bad name.html") },
    { file_path: file("large.html") },
    { file_path: "plan.html" },
  ])
    await call("publish", wrong);
  rmSync(file("large.html"));
  for (const wrong of [
    { prune: true },
    { labels: "plan" },
    { files: { "../up.css": "site.css" } },
    { files: { "css/none.css": "none.css" } },
    { allow_connect: ["not a host"], title: "Refused" },
  ])
    await call("publish", { file_path: file("plan.html"), ...wrong });
  const [top, north] = [
    { key: "top", title: "Atlas", entry: "index.html" },
    { key: "north", title: "The north", entry: "north.html", parent: "top" },
  ];
  const sets = [
    { set: "atlas", pages: [top, { ...north, entry: "none.html" }] },
    { set: "atlas", pages: [top, { ...north, parent: "nobody" }, top] },
    { set: "", pages: [] },
  ];
  for (const wrong of [...sets.map((set) => JSON.stringify(set)), "{ no JSON"]) {
    at.write({ "harbor/atlas/artifact-set.json": wrong });
    await call("publish", { file_path: file("atlas") });
  }

  await call("read", { url: plan });
  await call("read", { url: plan, path: "css/site.css", version: 2 });
  await call("read", { url: plan, path: "crane.png", version: 2 });
  await call("read", { url: pageIn(await call("list", { label: "design-instructions" })) });
  for (const wrong of [
    {},
    { url: "plan" },
    { url: plan, version: 9 },
    { url: plan, version: 0 },
    { url: plan, path: "none.css" },
    { url: plan, path: "../plan" },
  ])
    await call("read", wrong);
  for (const given of [
    {},
    { limit: 1 },
    { project: "Lantern" },
    { project: "Nowhere" },
    { label: "plan" },
    { label: "none" },
    { limit: 0 },
  ])
    await call("list", given);
  for (const given of [
    { url: plan },
    { url: plan, add: ["Tides", "two words"] },
    { url: plan, remove: ["plan"], add: [] },
    { url: tides },
    { url: tides, add: ["design,instructions"] },
    {},
  ])
    await call("labels", given);

  const comment = async (given) => /#\S*?(\w{16})/.exec(await call("comment", { url: plan, ...given }))?.[1];
  const asked = await comment({ body: "Is the crane in it?", quote: "Where the lantern goes." });
  await comment({ body: "On all of it\nand more" });
  await comment({ body: "Yes", reply_to: asked });
  await call("comments", { url: plan });
  await comment({ body: "Good", reply_to: asked, resolve: true });
  await comment({ body: " " });
  await comment({ body: "Whom?", reply_to: "0123456789abcdef" });
  for (const given of [{ url: plan }, { url: plan, all: true }, { url: tides }, {}]) await call("comments", given);
  for (const given of [{}, { project: "harbor", limit: 2 }, { limit: 500 }]) await call("activity", given);
  for (const given of [
    { query: "lantern" },
    { query: "lantern", limit: 1 },
    { query: "no such words" },
    { query: "" },
    {},
  ])
    await call("search", given);
  for (const given of [
    { url: tides, parent: null },
    { url: tides, project: "Lantern" },
    { url: tides, project: null },
    { url: tides, project: "harbor", parent: plan, position: 1 },
    { url: plan, parent: tides },
    { url: plan },
    {},
  ])
    await call("move", given);
  await call("design", { project: "Nowhere" });
  for (const given of [{ url: tides }, { url: tides }, {}]) await call("delete", given);
}

async function issues({ call }, at) {
  const file = (path) => `${at.folder}/${path}`;
  for (const given of [{}, { project: "all" }]) await call("issue_list", given);
  await call("issue_create", { title: "Find oil" });
  await call("issue_create", {
    title: "Find oil",
    key: "HRB",
    body: "For the lantern.\n\n- [ ] ask the ferry\n- [ ] look in the shed",
    priority: "high",
    labels: ["oil"],
    state: "todo",
  });
  await call("issue_milestone", { name: "Winter", body: "Before it is dark", due: "2027-12-01" });
  await call("issue_create", {
    title: "Clean the glass",
    milestone: "Winter",
    parent: "HRB-1",
    blocked_by: ["HRB-1"],
    links: [{ url: "https://example.com/glass", title: "Glass" }],
    pictures: [file("crane.png")],
    body: "![Dirty](crane.png)",
  });
  await call("issue_create", {
    title: "Red or green?",
    question: "Which comes first?",
    choices: ["Red", "Green"],
    blocks: ["HRB-2"],
    related: ["HRB-1"],
  });
  at.write({ "harbor/empty.png": "" });
  for (const wrong of [
    {},
    { title: "" },
    { title: "a", priority: "very" },
    { title: "a", project: "Lantern" },
    { title: "a", project: "Lantern", key: "L" },
    { title: "a", milestone: "Autumn" },
    ...["none.png", "empty.png", "site.css"].map((name) => ({ title: "a", pictures: [file(name)] })),
  ])
    await call("issue_create", wrong);
  for (const given of [
    {},
    { state: "todo,in_progress", limit: 1 },
    { query: "glass", labels: ["oil"] },
    { waiting: true, milestone: "none" },
    { parent: "HRB-1", project: "HARBOR" },
    { project: "all" },
    { project: "Lantern" },
    { state: "asleep" },
    { limit: 501 },
  ])
    await call("issue_list", given);
  for (const given of [
    { issue: "HRB-2" },
    { issue: "1", all_comments: true },
    { issue: "HRB-9" },
    { issue: "nothing" },
    {},
  ])
    await call("issue_read", given);

  // What it has not read it cannot replace.
  const update = (given) => call("issue_update", { issue: "HRB-3", ...given });
  await update({ body: "New" });
  await at.run('issue new "Cut the wick" --body "It smokes"');
  await update({ issue: "HRB-4", body: "New" });
  await update({ issue: "HRB-1", state: "in_progress", branch: "hrb-1-oil", check: ["ferry"] });
  await update({ issue: "HRB-1", check: ["nothing"] });
  await update({ issue: "HRB-1", branch: "another", state: "in_progress" });
  await update({ issue: "HRB-1", edits: [{ old: "lantern", new: "lamp" }], uncheck: ["ferry"] });
  await update({ issue: "HRB-1", edits: [{ old: "nowhere", new: "" }] });
  await update({ issue: "HRB-1", edits: [{ old: "e", new: "" }] });
  await update({ issue: "HRB-1", edits: [{ old: "a", new: "b" }], body: "c" });
  await call("issue_read", { issue: "HRB-1" });
  await at.run('issue edit HRB-1 --body "Changed by somebody else"');
  await update({ issue: "HRB-1", body: "For the lamp.\n" });
  await update({
    issue: "HRB-1",
    branch: "another",
    state: "in_progress",
    take: true,
    title: "Find more oil",
    priority: "low",
    add_labels: ["ferry"],
    remove_labels: ["oil"],
  });
  await update({
    issue: "HRB-1",
    branch: null,
    milestone: "Winter",
    parent: null,
    links: [{ url: "https://example.com/oil" }],
  });
  await update({
    issue: "HRB-1",
    milestone: null,
    remove_links: ["https://example.com/oil"],
    unlink: ["HRB-3"],
    related: ["HRB-2"],
    pictures: [file("crane.png")],
  });
  await update({ duplicate_of: "HRB-2" });
  await update({ issue: "2", state: "done" });
  await update({ state: "asleep" });

  const say = (given) => call("issue_comment", { issue: "HRB-1", ...given });
  const idIn = (said) => /#\S*?(\w{16})/.exec(said)?.[1];
  const said = idIn(await say({ body: "It is in the shed" }));
  const question = idIn(await say({ body: "Do we need it?", ask: true, choices: ["Yes", "No"] }));
  await say({ body: "How much?", ask: true });
  await say({ body: "The owner said yes", reply_to: question, settles: true });
  await say({ body: "And two litres", settles: true });
  await say({ body: "It is behind the door ![here](crane.png)", edit: said, pictures: [file("crane.png")] });
  await say({ body: "It", edit: said, ask: true });
  await say({ body: "" });
  await call("issue_comment", { issue: "HRB-1" });
  await call("issue_read", { issue: "HRB-1" });
  for (const given of [
    { name: "Winter", rename: "Deep winter", due: null },
    { name: "Deep winter", closed: true },
    { name: "Spring", project: "Lantern" },
    { name: "Spring", due: "soon" },
    {},
  ])
    await call("issue_milestone", given);
}

async function vault({ call }, at, other) {
  for (const tool of ["vault_list", "vault_devices", "vault_status"]) await call(tool);
  await call("vault_create", { name: "harbor-prod" });
  await at.run("vault init");
  for (const given of [{ name: "harbor-prod" }, { name: "harbor-prod" }, { name: "a b" }, {}])
    await call("vault_create", given);
  await call("vault_list", { collection: "harbor-prod" });
  at.write({ value: "from a file\n", empty: "\n", large: "x".repeat(70_000), bytes: Buffer.from([0xff, 0xfe]) });
  const mail = { collection: "harbor-prod", name: "MAIL" };
  const put = (given) => call("vault_put", { ...mail, ...given });
  for (const given of [
    {},
    { file_path: `${at.home}/value`, description: "Sends mail", used_by: "The ferry service" },
    { generate: true, bytes: 16 },
    { generate: true, bytes: 8 },
    { name: "DOOR", generate: true },
    ...["none", "empty", "large"].map((name) => ({ file_path: `${at.home}/${name}` })),
  ])
    await put(given);
  for (const given of [{}, { collection: "harbor-prod" }, { collection: "nothing" }]) await call("vault_list", given);

  const use = (into, more) => call("vault_use", { ...mail, into, ...more });
  await use({ file_path: `${at.home}/kept` });
  at.says = { "gh secret set": "Set.\n", "wrangler secret put": { err: "No such worker\n", code: 1 } };
  const gitHub = { command: "gh secret set MAIL --repo my-org/harbor".split(" ") };
  for (const more of [{}, { version: 1 }, { version: 9 }, { name: "NOTHING" }]) await use(gitHub, more);
  for (const command of [
    "wrangler secret put MAIL --name harbor-mail",
    "gh secret set MAIL",
    "gh secret set MAIL --repo my-org/harbor --repo my-org/other",
    "gh secret set MAIL --repo",
    "gh secret set MAIL --body it",
    "gh secret set MAIL DOOR --repo my-org/harbor",
    "gh secret set -x --repo my-org/harbor",
    "gh auth token",
    "wrangler secret put MAIL",
    "circleci context store-secret deploy MAIL",
    "cat",
    "",
  ])
    await use({ command: command.split(" ").filter(Boolean) });
  await put({ name: "BYTES", file_path: `${at.home}/bytes` });
  await use({ command: ["wrangler", "secret", "put", "MAIL", "--name", "harbor-mail"] }, { name: "BYTES" });

  await call("vault_devices");
  for (const device of ["old-desktop", "nobody"]) await call("vault_grant", { collection: "harbor-prod", device });

  const target = (given) => call("vault_target", { ...mail, ...given });
  for (const given of [
    {},
    { add: "github://my-org/harbor/MAIL" },
    { add: "gcp://my-project/mail" },
    { add: `envfile://${at.home}/.env#MAIL` },
    { add: `envfile://${at.home}/.env#MAIL`, plaintext_ok: true },
    { add: "nowhere" },
    {},
    { remove: "gcp://my-project/mail" },
    { remove: "gcp://my-project/mail" },
  ])
    await target(given);
  await other.run(`vault target add harbor-prod MAIL envfile://${at.home}/other.env#MAIL --plaintext-ok`); // which nobody has agreed to here
  at.says = { "gh secret set": { err: "HTTP 403\n", code: 1 } };
  const push = (given) => call("vault_push", { collection: "harbor-prod", ...given });
  for (const given of [
    {},
    { apply: true },
    { name: "MAIL", only: ["envfile"], apply: true, force: true },
    { name: "NOTHING" },
    { only: ["ftp"] },
  ])
    await push(given);
  for (const given of [{}, { collection: "harbor-prod" }, { collection: "nothing" }]) await call("vault_status", given);
  for (const given of [
    { ...mail, version: 1 },
    { ...mail, version: 1 },
    mail,
    { ...mail, name: "DOOR" },
    { ...mail, name: "DOOR" },
    {},
  ])
    await call("vault_destroy", given);
  await use(gitHub, { version: 1 });
}

async function secrets({ call }, at, site) {
  at.write({
    "mail.env": "SMTP_USER=harbor\nSMTP_PASSWORD=lantern # changed in March\n",
    "plain.json": '{"DOOR": "1234", "FLOOR": 3}',
    "note.txt": "The key is below the mat.\r\n",
    "wrong.env": "SMTP_USER\n",
    "wrong.json": '{"DOOR": ["1234"]}',
    "items.json": '{"items": [{"name": "DOOR"}]}',
    "list.json": "[1]",
    "broken.json": "{",
    "nothing.env": "# nothing\n",
    "long.txt": "x".repeat(70_000),
    "quotes.env": 'DOOR="1234\n',
    "bytes.txt": Buffer.from([0xff, 0xfe]),
  });
  const file_path = `${at.home}/mail.env`;
  await call("secret_status");
  for (const given of [
    { label: "Mail", file_path },
    { label: "Mail", file_path, keys: ["SMTP_USER"], expires_in_hours: 1 },
    { label: "Mail", file_path, keys: { SMTP_PASSWORD: "The password" } },
    { label: "Mail", file_path, keys: ["NOTHING"] },
    { label: "Mail", file_path, expires_in_hours: 500 },
    {},
    ...[
      "plain.json",
      "note.txt",
      "none",
      "wrong.env",
      "wrong.json",
      "items.json",
      "list.json",
      "broken.json",
      "nothing.env",
      "long.txt",
      "quotes.env",
      "bytes.txt",
    ].map((name) => ({ label: "Mail", file_path: `${at.home}/${name}` })),
  ])
    await call("secret_share", given);
  const [shared] = /\b[0-9a-z]{16}\b/.exec(await call("secret_status", {})) ?? [];
  await call("secret_status", { id: shared });
  await call("secret_send", { id: shared, file_path });
  const said = await call("secret_request", { label: "The door", expires_in_hours: 2 });
  await call("secret_request", {});
  const [link, id] = [/https:\S+/.exec(said)?.[0], /\b[0-9a-z]{16}\b/.exec(said)?.[0]];
  await call("secret_send", { id, file_path });
  const claim = {
    public_key: "BN9IOlaTgqLbtlW44HLAcRdCLayJ6lglnymVn4SfwIssix3YR1Q4k7Zo93wLXViaRLWemIEl2iri04T5yS1qTh4",
  };
  await site.ask("Whoever got the link", "POST", `${new URL(link).pathname}/claim`, {
    headers: { origin: site.origin },
    body: JSON.stringify(claim),
  });
  await call("secret_status", { id });
  for (const given of [{ id, file_path, keys: ["SMTP_USER"] }, { id, file_path }, { id: "x", file_path }, {}])
    await call("secret_send", given);
  await call("secret_status", {});
  for (const given of [{ id }, { id }, { id: "0123456789abcdef" }, {}]) await call("secret_delete", given);
  await call("secret_send", { id, file_path });
}
