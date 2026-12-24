// Issues, once more: what is rare, what is at most, and what goes wrong. The usual is in issues.mjs and github.mjs.

import { clock } from "../fixed.mjs";
import { sha256 } from "../notes.mjs";
import { Browser, DAY, MB, MINUTE, PICTURE, PUBLIC, SECOND } from "../site.mjs";

export default async function rareIssues(open) {
  const site = open(PUBLIC);
  const people = await site.everybody();
  const { alex, laptop } = people;
  const api = (method, path, body, by = laptop) =>
    method === "GET" ? by.get(`/api/v1/issues${path}`) : by.send(method, `/api/v1/issues${path}`, body);
  const it = {
    ...people,
    site,
    api,
    make: async (issue) => (await api("POST", "", { project: "Lantern", ...issue })).json?.issue?.key,
    change: (key, body) => api("PATCH", `/${key}`, body),
    say: async (key, body) => (await api("POST", `/${key}/comments`, body)).json?.id,
  };

  // At first no project keeps issues, and then one, into which each new issue goes.
  const news = { url: "https://github.com/my-org/app/pull/1", title: "LAN-1", branch: "x", state: "open" };
  await api("POST", "/pulls", { pulls: [news] });
  // For each the settings suggest a key.
  for (const project of ["The old harbor", "灯台", "Harbor", "Go", "X", "HTTPServerLog", "a b c d e f g h i j k l"])
    await laptop.publish("A page", { "index.html": "<title>A page</title>" }, { project });
  await alex.post("/issues/settings/tracker", { project: "Lantern", key: "LAN" });
  const first = await it.make({ title: "Put up a lamp" });
  await site.read([alex], ["/issues/new", `/issues/new?parent=${first}`, "/issues?state=deciding", "/issues/settings"]);
  for (const project of ["Harbor", "harbor"]) await api("POST", "/trackers", { project, key: "HAR" });
  await site.read([alex], ["/issues/new", "/issues/new?project=Lantern&label=Bug"]);

  await questions(it);
  await states(it);
  await links(it);
  await histories(it);
  await milestones(it);
  await pictures(it);
  await search(it);
  await pulls(it);
  await others(it);
  await manyWait(it);
  await site.noteTables("at the end");
}

/** Several questions about one issue. Each is settled by itself. */
async function questions({ site, alex, sam, api, make, change, say }) {
  const key = await make({ title: "Two lamps", decision: `Where does the first go? ${"It is heavy. ".repeat(8)}` });
  const second = await say(key, { body: "And the second?", ask: true });
  const reply = await say(key, { body: "By the door?", reply_to: second });
  const aside = await say(key, { body: "It is dark." });
  await site.read([alex, sam], ["/issues", `/issues/${key}`]);

  const decide = { body: "There.", as_me: true, decides: true };
  await say(key, decide);
  await say(key, { ...decide, reply_to: "nothing" });
  await say(key, { ...decide, reply_to: aside });
  await alex.post(`/issues/${key}/comments`, { decides: "1", settle: "1" });
  await say(key, { ...decide, reply_to: reply });
  await say(key, { ...decide, reply_to: second });

  // What is written can be changed by whoever wrote it, but not what was decided.
  const edit = (id, body, by) => api("PATCH", `/${key}/comments/${id}`, { body }, by);
  await edit(second, "And the third?");
  await edit(aside, "It is dark.");
  await edit(aside, "x", await site.computer("old-desktop", alex));
  await alex.post(`/issues/${key}/comments/nothing`, { body: "x" });
  await alex.post(`/issues/${key}/comments/${aside}`, { body: "It is dark." });

  await change(key, { decision: null });
  const third = await say(key, { body: "Which color?", ask: true });
  await alex.post(`/issues/${key}/comments/${third}/delete`, {});
  await say(key, { body: "Big or small?", ask: true });
  await say(key, { body: "Old or new?", ask: true });
  await say(key, { body: "The owner said: small and new.", settles: true });
  await say(key, { body: "One more thing.", settles: true });
  const last = await say(key, { body: "Is that all?", ask: true });
  await alex.post(`/issues/${key}/comments`, { decides: "1", settle: "1", reply_to: last });
  await alex.post(`/issues/${key}/comments`, { body: "It is.", back: "/issues" });
  await change(key, { waiting: true });
  await change(key, { decision: null });
  await api("GET", `/${key}`);
  await alex.get(`/issues/${key}`);
}

/** Where an issue stands, and on which branch somebody works on it. */
async function states({ site, alex, make, change }) {
  const lamp = await make({ title: "Hang the lamp", state: "in review", branch: "lamp" });
  await change(lamp, { branch: "other" });
  await change(lamp, { state: "in_progress" });
  await change(lamp, { state: "in_progress" });
  for (const word of ["triage", "later", "to do", "open", "doing", "started", "progress", "review"])
    await change(lamp, { state: word });
  for (const word of ["cancelled", "wont-do", "duplicate", "completed", "closed", "merged"])
    await change(lamp, { state: word });
  await change(lamp, { state: "done", decision: "Does it hang well?" });
  await change(lamp, { state: "done", priority: 2 });
  await change(lamp, { decision: "Does it hang well?" });
  await change(lamp, { priority: 0, title: "Hang the lamp" });
  await alex.post(`/issues/${lamp}`, { milestone: "", back: "nowhere" });
  await site.read([alex], [`/issues/${lamp}`]);
  await alex.post(`/issues/${lamp}/delete`, { back: "/issues?state=done" });
  await alex.post(`/issues/${lamp}/delete`, {});
  await change(lamp, { title: "x" });
}

/** Labels, task boxes, other issues and pages. */
async function links({ site, alex, robin, sam, laptop, api, make, change }) {
  const [first, second, third] = [
    await make({ title: "First", body: "- [x] lamp one\n- [ ] lamp two\n- [ ] **lamp** `three`\n" }),
    await make({ title: "Second" }),
    await make({ title: "Third" }),
  ];
  await change(first, { uncheck: [" lamp one "], check: ["lamp three"] });
  await change(first, { check: ["lamp"] });
  await change(second, { check: ["lamp"] });
  await change(first, { labels: Array.from({ length: 20 }, (_, n) => `Label ${n}`) });
  await change(first, { add_labels: ["One more"] });
  await change(first, { remove_labels: ["label 3"] });
  await change(first, { related: [first] });
  await change(first, { blocked_by: [third, second], blocks: [third] });
  await change(second, { blocks: [third] });
  for (const priority of [3, 1, 2]) await make({ title: `Part of the first, ${priority}`, parent: first, priority });
  await api("GET", `/${first}`);

  // A page that not everybody may see, a page of no project, and an issue of members only.
  const files = { "index.html": "<title>The plan</title>" };
  const plan = await laptop.publish("The plan", files, { project: "Lantern" });
  const loose = await laptop.publish("A page of no project", files);
  const gone = await laptop.publish("A page that is deleted", files);
  const crane = await make({ project: "Harbor", title: "Turn the crane" });
  await api("GET", "?project=Harbor&limit=1");
  const addresses = [plan, loose, gone].map((page, n) => ({
    url: `https://pages.example.com/a/${page}`,
    title: n === 1 ? undefined : `Page ${n}`,
  }));
  await change(first, { links: addresses, related: [crane] });
  await change(first, { links: addresses, remove_links: [`https://pages.example.com/a/${plan}?v=1`] });
  await change(first, { links: addresses });
  await laptop.send("DELETE", `/api/v1/artifacts/${gone}`);
  await alex.post(`/a/${plan}/access`, { restriction: "view" });
  await alex.post("/projects/Harbor", { access: "members" });
  await site.read([alex, robin, sam], [`/issues/${first}`, "/issues/HAR-1"]);
}

/** What an issue's page tells of the past, also of what this version does not know. */
async function histories({ site, alex, make, change }) {
  const key = await make({ title: "Written again and again", body: "one\ntwo\n\nthree" });
  await change(key, { body: "one\n2\n\nthree" });
  const [was] = /\/issues\/LAN-\d+\/was\/\w+/.exec((await alex.get(`/issues/${key}`)).text) ?? [];
  await site.read([alex], [was, `/issues/${key}/was/nothing`, "/issues/LAN-999/was/nothing"]);
  for (const [kind, detail] of [
    ["state", { from: "asleep", to: "awake" }],
    ["pull", { url: "nowhere", state: "burned" }],
    ["ref", { url: "nowhere" }],
    ["comment_deleted", {}],
    ["something new", {}],
  ])
    await site.change(
      `insert into issue_events (id, issue_id, at, actor_name, kind, detail)
       select ?1, id, updated_at, 'A newer version', ?1, ?2 from issues where title = 'Written again and again'`,
      kind,
      JSON.stringify(detail),
    );
  await alex.get(`/issues/${key}`);
}

async function milestones({ alex, site, api }) {
  const save = (milestone) => api("POST", "/milestones", { project: "Lantern", ...milestone });
  await save({ name: "Winter", rename: "Spring" });
  await save({ name: "Past", closed: true });
  await save({ name: "past", closed: false });
  await save({ name: "Past", closed: true, due: "2027-02-01" });
  await save({ name: "Past", rename: "The past", body: "It was fine." });
  await site.read([alex], ["/issues/settings", "/issues/new?project=Lantern", "/issues/new?milestone=Past"]);
}

async function pictures({ site, alex, sam, laptop, api, make }) {
  const send = (bytes) => alex.call("POST", "/issues/files?project=Lantern", bytes);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
  const riff = (kind) => Buffer.from(`RIFF\0\0\0\0${kind}VP8 \0\0\0\0`, "latin1");
  const paths = [];
  for (const bytes of [jpeg, riff("WEBP"), riff("WAVE"), Buffer.from("GIF87a and no more")])
    paths.push((await send(bytes)).json?.path);
  await make({ title: "With pictures", body: paths.map((path) => `![](${path})`).join("\n") });
  const hidden = (await alex.call("POST", "/issues/files?project=Harbor", PICTURE)).json?.path;
  await alex.post("/issues/new", { project: "Lantern", title: "By hand", labels: ["Bug", " "] });
  await site.read([alex, sam], [...paths.filter(Boolean), hidden, `/issues/files/${"0".repeat(64)}.png`]);
  await laptop.get(`/api/v1${paths[0].replace(/jpg$/, "zip")}`);

  // Too large, not there, and too many.
  const large = Buffer.concat([PICTURE, Buffer.alloc(15 * MB)]);
  await send(large);
  await laptop.put(sha256(large), large);
  for (const sha of [large, "nothing"].map(sha256))
    await api("POST", "/files", { project: "Lantern", sha256: sha, name: "crane.png" });
  await site.change(
    `with recursive numbers (n) as (select 1 union all select n + 1 from numbers where n < 200)
     insert into issue_files (sha256, project, type, size, name, uploaded_by, created_at)
     select printf('%064d', n), 'Lantern', 'image/png', 1, 'x', ?, ? from numbers`,
    alex.id,
    new Date(clock.now).toISOString(),
  );
  await send(PICTURE);
}

/** Numbers and signs that mean something to the database, and what a list shows of a long text. */
async function search({ alex, site, api, make }) {
  for (const decision of [
    "# Which one?\n\n---\n\nThe **old** one, or [the new one](https://example.com)?",
    "## Where to\n\n| Left | Right |\n|---|---|",
    `> ${"Is it far? ".repeat(30)}`,
    "- [ ] \\*Now\\* or later",
  ])
    await make({ title: "Ask for the way", decision });
  await alex.get("/issues?state=deciding");
  const long = `${"Nothing of interest here. ".repeat(5)}Then 100% oil_lamps \\ and MORE. ${"And so on. ".repeat(20)}`;
  await make({ title: "Read chapter 12 of 1001", body: long });
  for (const words of [
    "#2",
    "2",
    "12",
    "1001",
    "%",
    "_",
    "\\",
    "0%",
    "oil_lamps",
    "100% oil",
    "more",
    "UTF-8",
    "LAN-2 second",
  ]) {
    await api("GET", `?q=${encodeURIComponent(words)}`);
    await site.read([alex], [`/search?q=${encodeURIComponent(words)}`]);
  }
  await api("GET", "?limit=some");
  await api("GET", "/OIL-1");
}

/** Pull requests and commits that say in other words what they are for. */
async function pulls({ site, alex, api, make, change }) {
  const [lamp, wick] = [await make({ title: "Light it" }), await make({ title: "Watch the wick" })];
  let number = 0;
  const tell = (pull, ...more) =>
    api("POST", "/pulls", {
      pulls: [
        { url: `https://github.com/my-org/app/pull/${++number}`, title: "Work", branch: "x", state: "open", ...pull },
        ...more,
      ],
    });
  await tell({ body: `This does not close ${lamp}, and is part of ${lamp}. It closes ${lamp}, ${wick}.` });
  await tell({ body: `This doesn't fix ${lamp} yet. Skip ${wick}.`, branch: `${wick}-more` });
  await tell({ title: `Revert "${lamp}: Light it"` });
  await tell({ title: "Take it back", branch: `revert-3-${lamp}` });
  await tell({ body: `Related to ${lamp}.`, state: "draft" });
  await change(lamp, { links: [{ url: "https://github.com/my-org/app/pull/30" }] });
  await api("GET", `/${lamp}`);
  await site.read([alex], ["/issues?project=Lantern", `/issues/${lamp}`]);

  // One that is taken off stays off, whatever is told of it later.
  await change(lamp, { remove_links: ["https://github.com/my-org/app/pull/1/files"] });
  await change(wick, { state: "todo" });
  number = 0;
  await tell({ body: `Closes ${lamp}, ${wick}.`, state: "closed" });
  number = 0;
  await tell({ body: `Closes ${lamp}.`, state: "merged" });
  await api("GET", `/${lamp}`);

  // One that was linked by hand, before anybody told of it.
  await change(wick, { links: [{ url: "https://github.com/my-org/app/pull/20" }], state: "in_review" });
  await alex.get(`/issues/${wick}`);
  number = 19;
  await tell({ state: "closed" });
  await change(wick, { state: "done" });
  number = 20;
  await tell({ body: `Fixes ${wick}.` });
  await api("GET", `/${wick}`);
}

/** Computers of somebody who is not the owner, and of nobody, as old sites have them. */
async function others({ site, alex, sam, api, make }) {
  const key = await make({ title: "Who may?", decision: "May they?" });
  for (const [name, user] of [
    ["sams-laptop", sam.id],
    ["nobodys-laptop", null],
  ]) {
    const computer = await site.computer(name, alex);
    await site.change("update devices set user_id = ? where id = ?", user, computer.id);
    for (const more of [{ decides: true }, {}])
      await api("POST", `/${key}/comments`, { body: "They may.", as_me: true, ...more }, computer);
    await api("PATCH", `/${key}`, { title: `Who may? ${name} may.` }, computer);
  }
  await alex.get(`/issues/${key}`);
}

/** More than a badge can show. */
async function manyWait({ site, alex, sam, api }) {
  const at = new Date(clock.now).toISOString();
  for (const from of [1, 21, 41, 61, 81, 101])
    await api("POST", "/import", {
      project: "Ferry",
      key: "FER",
      from: "linear",
      highest: 120,
      issues: Array.from({ length: 20 }, (_, k) => ({
        id: `old-${from + k}`,
        number: from + k,
        title: `Chore ${from + k}`,
        body: "",
        state: "Todo",
        priority: 0,
        labels: [],
        author: "Kim",
        decision_at: at,
        refs: [],
        comments: [],
        created_at: at,
        updated_at: at,
      })),
    });
  clock.now += SECOND;
  await site.read([alex, sam], ["/", "/issues", "/issues?state=deciding&page=3"]);
  clock.now += DAY + MINUTE;
  await new Browser(site, "Nobody").get("/issues");
}
