// Issues: what is to be done, asked and decided, by agents and by people at the page.

import { readFileSync } from "node:fs";
import { clock } from "../fixed.mjs";
import { sha256 } from "../notes.mjs";
import { DAY, HOUR, MINUTE, PICTURE, PUBLIC } from "../site.mjs";

// Lines of nothing but spaces are written out, for editors take them away.
const SAMPLE = readFileSync(new URL("../sample.md", import.meta.url), "utf8").replaceAll("{spaces}", "   ");

export default async function issues(open) {
  const site = open(PUBLIC);
  const { nobody, alex, sam, robin, laptop, reader } = await site.everybody();
  const everybody = [nobody, alex, sam, robin, reader];
  const api = (method, path, body) =>
    method === "GET" ? laptop.get(`/api/v1/issues${path}`) : laptop.send(method, `/api/v1/issues${path}`, body);
  const make = async (issue) => (await api("POST", "", { project: "Lantern", ...issue })).json?.issue?.key;
  const change = (key, body) => api("PATCH", `/${key}`, body);
  const say = async (key, body) => (await api("POST", `/${key}/comments`, body)).json?.id;
  const page = await laptop.publish(
    "The plan <b>",
    { "index.html": "<title>The plan</title>" },
    { project: "Lantern" },
  );

  // No project keeps issues yet.
  await site.read(everybody, [
    "/issues",
    "/p/Lantern/issues",
    "/issues/new",
    "/pulse",
    "/issues/options",
    "/issues/LAN-1",
  ]);
  for (const path of ["", "/pulse", "/trackers", "/hooks", "/LAN-1"]) await api("GET", path);
  await make({ title: "Where?" });
  await api("POST", "/trackers", { project: "Harbor", key: "har" });
  await api("POST", "/trackers", { project: "Harbor", key: "HBR" });
  await api("POST", "/trackers", { project: "Other", key: "HAR" });
  await api("POST", "/trackers", { project: "Other", key: "1" });
  await alex.post("/projects/Ferry/issues", { key: "FER" });
  await alex.post("/projects/Ferry/issues", { key: "F" });
  await alex.get("/p/Ferry/issues");

  // An agent writes down what is to be done.
  await laptop.put(sha256(PICTURE), PICTURE);
  const picture = (await api("POST", "/files", { project: "Harbor", sha256: sha256(PICTURE), name: "crane.png" })).json
    ?.path;
  await make({ key: "LAN", title: "  Find   oil ", body: "Any oil." });
  await api("POST", "/milestones", {
    project: "Lantern",
    name: "Winter",
    due: "2027-12-01",
    body: "Before it is dark.",
  });
  await api("POST", "/milestones", { project: "Lantern", name: "Spring" });
  const all = await make({
    title: "A lamp that <never> goes out",
    body: SAMPLE.replaceAll("{page}", page).replace("{picture}", picture?.split("/").pop()),
    state: "in progress",
    priority: "high",
    labels: ["Bug", "監視・運用"],
    milestone: "winter",
    branch: "lamp/never-out",
    parent: "LAN-1",
    related: ["LAN-1"],
    links: [{ url: "https://example.com/spec", title: "Spec" }, { url: `https://pages.example.com/a/${page}` }],
    decision: "Which **oil**?\n\nLAN-1 has more.",
    choices: ["Whale", "Olive"],
  });
  const glass = await make({
    title: "Clean the glass",
    body: "- [ ] outside\n- [ ] inside\n- [x] cloth\n",
    labels: ["bug"],
    blocked_by: ["LAN-1"],
    priority: 1,
  });
  const wick = await make({ title: "Cut the wick", state: "backlog", blocks: [glass] });
  const old = await make({ title: "Light it by hand", state: "done" });
  const crane = await make({ project: "Harbor", title: "Turn the crane", body: `See ${all}.`, priority: 4 });
  for (const wrong of [
    { title: " " },
    { title: "x".repeat(301) },
    { title: "x", project: "Nowhere" },
    { title: "x", key: "OIL" },
    { title: "x", state: "later" },
    { title: "x", priority: "most" },
    { title: "x", labels: ["a,b"] },
    { title: "x", parent: "HAR-1" },
    { title: "x", parent: "LAN-99" },
    { title: "x", blocks: ["nothing"] },
    { title: "x", milestone: "Summer" },
    { title: "x", choices: ["a"] },
    { title: "x", state: "done", decision: "x?" },
    { title: "x", links: [{ url: "ftp://x" }] },
    { title: "x", branch: "a b" },
    { title: "x", body: "x".repeat(100_001) },
  ])
    await make(wrong);
  await api("POST", "", "{");

  // They change.
  await change(glass, {
    check: ["outside"],
    add_labels: ["Night"],
    remove_labels: ["bug"],
    state: "started",
    branch: "glass",
  });
  await change(glass, { state: "in_progress", branch: "other" });
  await change(glass, { branch: "other", take: true, state: "in_progress" });
  await change(glass, {
    uncheck: ["outside"],
    check: ["inside"],
    milestone: "Spring",
    parent: all,
    related: [old],
    links: [{ url: "https://example.com/glass" }],
  });
  await change(glass, {
    base: "- [ ] outside\n- [ ] inside\n- [x] cloth\n",
    body: "- [ ] outside\n- [ ] inside\n- [x] cloth\n\nAnd the frame.\n",
  });
  await change(glass, { base: "something else", body: "gone" });
  await change(glass, {
    milestone: null,
    parent: null,
    branch: null,
    unlink: [old, "LAN-1"],
    remove_links: ["https://example.com/glass"],
    labels: ["A", "b"],
  });
  await change(glass, { unlink: [crane], remove_links: ["https://example.com/other"] });
  await change(wick, { title: "Trim the wick", priority: 3, duplicate_of: "LAN-1" });
  await change("LAN-1", { state: "Done" });
  clock.now += HOUR;
  await change("lan-1", { state: "todo", body: "Any oil, but not whale." });
  clock.now += 40 * MINUTE;
  await change("LAN-1", { body: "Olive oil.\n\n- [ ] buy\n" });
  for (const wrong of [
    {},
    { check: ["nothing"] },
    { parent: glass, blocks: [glass] },
    { parent: "LAN-1" },
    { parent: crane },
    { milestone: "Summer" },
    { state: "x" },
    { choices: ["a"] },
    { base: "x" },
  ])
    await change("LAN-1", wrong);
  await change("LAN-99", { title: "x" });
  await change("nothing", { title: "x" });

  // Somebody has to decide, and everybody talks.
  const detail = (await api("GET", `/${all}`)).json;
  const [question] = detail?.questions ?? [];
  const comment = await say(all, { body: "Olive smells better.", reply_to: question?.id });
  await api("PATCH", `/${all}/comments/${comment}`, { body: `Olive smells **better** (${glass}).` });
  await api("PATCH", `/${all}/comments/nothing`, { body: "x" });
  const second = await say(glass, { body: "Who cleans it?", ask: true, choices: ["Sam", "Robin"] });
  await say(glass, { body: "Robin does.", reply_to: second, settles: true });
  await say(glass, { body: "I will.", as_me: true });
  const third = await say(glass, { body: "And when?", ask: true });
  await say(glass, { body: "On Monday.", as_me: true, decides: true, reply_to: third, as_of: "something old" });
  await say(glass, { body: "On Monday.", as_me: true, decides: true, reply_to: third });
  for (const wrong of [
    { body: " " },
    { body: "x", ask: true, settles: true },
    { body: "x", decides: true },
    { body: "x?", ask: true, as_me: true },
    { body: "x", choices: ["a"] },
    { body: "x", reply_to: "nothing" },
    { body: "x", decides: true, as_me: true },
  ])
    await say(glass, wrong);
  await say(old, { body: "Again?", ask: true });
  await change(crane, { decision: "Left or right?", choices: ["Left", "Right"] });
  await change(crane, { decision: null });
  await change(crane, { waiting: true });
  await change(await make({ project: "Harbor", title: "Only a heading", body: "# Nothing below it" }), {
    waiting: true,
  });

  // Everybody looks.
  await site.read(everybody, [
    "/issues",
    "/p/Lantern/issues",
    `/issues/${all}`,
    `/issues/${glass}`,
    "/projects/Lantern",
    "/issues/new?project=Lantern",
    "/pulse",
    "/",
    `/a/${page}`,
    picture,
  ]);
  const lists = [
    "/p/Lantern/issues?as=board",
    "/p/Lantern/issues?issues.label=Bug",
    "/p/Lantern/issues?issues.milestone=Winter",
    "/p/Lantern/issues?issues.priority=high",
    "/p/Nowhere/issues",
    "/issues?as=board",
    "/issues?issues.state=done",
    "/issues?issues.state=lost",
    "/issues?issues.waiting=true",
    "/issues?issues.waiting=true&page=2",
    "/issues?q=oil",
    "/issues?q=LAN-1",
    "/issues?q=%22",
  ];
  await site.read([alex, sam], lists);
  // Addresses of earlier versions, which notes and bookmarks still have.
  await site.read(
    [alex, sam],
    [
      "?view=board&project=Lantern",
      "?milestone=Winter&project=Lantern",
      "?state=deciding",
      "?label=Bug",
      "/settings",
    ].map((it) => `/issues${it}`),
  );
  await site.read(
    [alex],
    [
      `/issues/${all.toLowerCase()}`,
      `/issues/${all}?edit=1`,
      "/issues/LAN-1",
      `/issues/${wick}`,
      `/issues/${old}`,
      `/issues/${crane}`,
      "/issues/LAN-99",
      "/issues/LAN",
      `/issues/new?project=Lantern&parent=${all}`,
      "/issues/options",
      "/issues/options?project=Lantern",
    ],
  );
  for (const path of [
    "",
    `/${all}`,
    `/${glass}`,
    "/LAN-1",
    "/LAN-99",
    "/nothing",
    "/pulse",
    "/trackers",
    "?project=Lantern&state=all&limit=2",
    "?project=lantern&label=Bug",
    "?state=closed",
    "?state=todo,done",
    "?state=x",
    "?parent=LAN-1",
    "?milestone=none",
    "?milestone=Winter",
    "?deciding=1",
    "?q=oil",
    "?since=2027-03-01T10:00:00.000Z",
    `/files/${sha256(PICTURE)}.png`,
    `/files/${"0".repeat(64)}.png`,
  ])
    await api("GET", path);

  // People do it by hand.
  const by = (who, key, form) => who.post(`/issues/${key}`, form);
  await alex.post("/issues/new", {
    project: "Lantern",
    title: "By hand",
    body: "One\r\ntwo",
    state: "todo",
    priority: "2",
    parent: "LAN-1",
    milestone: "Winter",
  });
  await alex.post("/issues/new", { project: "Lantern", title: "" });
  await robin.post("/issues/new", { project: "Harbor", title: "An editor's" });
  await robin.post("/issues/new", { project: "Lantern", title: "Not an editor's" });
  await by(alex, glass, { title: "Clean the glass", title_was: "Clean the glass", state: "in_review" });
  await by(alex, glass, {
    title: "Clean all glass",
    title_was: "Clean the glass",
    priority: "3",
    milestone: "Spring",
    back: "/issues?view=board",
  });
  await by(alex, glass, { set_labels: "1", had: ["A", "b"], labels: ["A", "New one", ""] });
  await by(alex, glass, { link: "https://example.com/x", link_title: "X" });
  await by(alex, glass, { link_kind: "blocked_by", other: "LAN-1 Find oil" });
  await by(alex, glass, { link_kind: "parent", other: all });
  await by(alex, glass, { link_kind: "duplicate_of", other: "LAN-99" });
  await by(alex, glass, { unlink: "LAN-1" });
  await by(alex, glass, { remove_link: "https://example.com/x" });
  await by(alex, glass, { waiting: "1", back: "https://example.org/" });
  await by(alex, glass, { body: "New\r\ntext", base: "something else" });
  // What the text no longer names is no longer linked, and what one person writes in one sitting is one change.
  const { body } = (await api("GET", `/${all}`)).json ?? {};
  const shorter = body?.replace(/^.*(?:\/a\/|issues\/files).*$/gm, "Gone.");
  await by(alex, all, { body: shorter, base: body });
  await by(alex, all, { body: `${shorter}\nMore.`, base: shorter });
  await site.read([alex], [`/issues/${all}`, `/a/${page}`, "/projects/Lantern"]);
  await by(alex, glass, {});
  await by(robin, crane, { state: "canceled" });
  await by(robin, crane, { waiting: "1" });
  await by(sam, glass, { state: "done" });
  await alex.post("/issues/LAN-1/box", { line: "2", text: "buy", done: "1" });
  await alex.post("/issues/LAN-1/box", { line: "9", text: "buy", done: "0" });
  await alex.post("/issues/LAN-1/box", { line: "2", text: "sell", done: "1" });
  await alex.call("POST", "/issues/preview", { text: SAMPLE.replaceAll("{page}", page) });
  await sam.call("POST", "/issues/preview", {});
  await alex.call("POST", "/issues/files?project=Lantern&name=lamp.png", PICTURE);
  await sam.call("POST", "/issues/files?project=Lantern", Buffer.from("GIF89a and no more"));
  for (const wrong of [
    ["Lantern", "<svg/>"],
    ["Nowhere", "x"],
    ["Lantern", PICTURE.toString("latin1").padEnd(11 * 1024 * 1024)],
  ])
    await alex.call("POST", `/issues/files?project=${wrong[0]}`, Buffer.from(wrong[1], "latin1"));

  // They answer what is asked.
  const talk = async (who, key, form) =>
    /#c-(\w+)/.exec((await who.post(`/issues/${key}/comments`, form)).headers.get("location"))?.[1];
  const mine = await talk(sam, all, { body: "I like whale." });
  await talk(robin, all, { body: "Not I.", reply_to: mine });
  await talk(sam, all, { body: "x", decides: "1", reply_to: question?.id });
  await talk(alex, all, { decides: "1", reply_to: question?.id, as_of: "something old", choice: "Olive" });
  await talk(alex, all, { decides: "1", reply_to: question?.id, as_of: question?.as_of });
  await talk(alex, all, {
    decides: "1",
    reply_to: question?.id,
    as_of: question?.as_of,
    choice: "Olive",
    body: "But only this winter.",
  });
  await talk(alex, all, { decides: "1", reply_to: question?.id, as_of: question?.as_of, choice: "Whale" });
  await talk(alex, glass, { decides: "1", settle: "1", back: "/issues" });
  await talk(alex, glass, { decides: "1", settle: "1" });
  await sam.post(`/issues/${all}/comments/${mine}`, { body: "I like whale oil." });
  await alex.post(`/issues/${all}/comments/${mine}`, { body: "I do not." });
  await robin.post(`/issues/${all}/comments/${mine}/delete`, {});
  await sam.post(`/issues/${all}/comments/nothing/delete`, {});
  await site.read([alex, sam], [`/issues/${all}`, `/issues/${glass}`]);
  await alex.post(`/issues/${all}/comments/${mine}/delete`, {});
  const was = [...(await alex.get("/issues/LAN-1")).text.matchAll(/\/issues\/LAN-1\/was\/(\w+)/g)].map(
    ([path]) => path,
  );
  await site.read([alex, sam], [...was, "/issues/LAN-1/was/nothing"]);

  // The owner's settings: milestones, and what was deleted.
  const milestone = (form) => alex.post("/projects/Lantern/milestones", form);
  await milestone({ name: "Summer", due: "2027-06-01" });
  await milestone({ name: "Summer", closed: "1" });
  await milestone({ name: "", due: "x" });
  await alex.post("/projects/Nowhere/milestones", { name: "x" });
  await api("POST", "/milestones", {
    project: "Lantern",
    name: "Spring",
    rename: "Early spring",
    due: null,
    closed: true,
  });
  await api("POST", "/milestones", { project: "Lantern", name: "Winter", rename: "Summer" });
  await api("POST", "/milestones", { project: "Lantern", name: "x", due: "tomorrow" });
  await alex.get("/projects/Lantern");
  const winter = await site.env.DB.prepare("select id from issue_milestones where name = 'Winter'").first();
  await alex.post("/projects/Lantern/milestones/delete", { id: winter?.id });
  await alex.post("/projects/Lantern/milestones/delete", { id: "nothing" });
  await alex.post(`/issues/${old}/delete`, {});
  await site.read([alex, sam], [`/issues/${old}`, "/settings/trash", `/issues/${all}`, "/issues"]);
  const gone = /\/settings\/trash\/issues\/(\w+)\/restore/.exec((await alex.get("/settings/trash")).text)?.[1];
  for (const id of [gone, "nothing"]) await alex.post(`/settings/trash/issues/${id}/restore`, {});

  // A project of members only, of which nobody else hears.
  await alex.post("/projects/Harbor", { access: "members" });
  await site.read(
    [sam, robin],
    [
      "/issues",
      "/p/Harbor/issues",
      `/issues/${crane}`,
      `/issues/${all}`,
      "/issues/options",
      "/pulse",
      "/issues/new",
      picture,
      "/issues?q=crane",
    ],
  );
  await sam.post(`/issues/${crane}/comments`, { body: "Hello?" });

  // Many of them, over months.
  for (let n = 1; n <= 260; n += 20) {
    const old = Array.from({ length: 20 }, (_, k) => {
      const at = new Date(clock.now + k * MINUTE).toISOString();
      const state = ["Todo", "Backlog", "Done"][(n + k) % 7] ?? "Done";
      return {
        id: `old-${n + k}`,
        number: 200 + n + k,
        title: `Chore ${n + k}`,
        body: "",
        state,
        priority: k % 5,
        labels: [`l${k % 7}`],
        author: "Kim",
        refs: [],
        comments: [],
        created_at: at,
        updated_at: at,
        closed_at: state === "Done" ? at : null,
      };
    });
    await api("POST", "/import", { project: "Lantern", key: "LAN", from: "linear", highest: 500, issues: old });
    clock.now += DAY;
  }
  for (let n = 1; n <= 12; n++) await make({ title: `Which way, ${n}?`, decision: `Left or right, at crossing ${n}?` });
  await alex.signIn();
  await site.read(
    [alex],
    [
      "",
      "?issues.state=done",
      "?issues.state=done&page=2",
      "?issues.state=done&page=3",
      "?issues.state=done&page=9",
      "?issues.waiting=true",
      "?issues.waiting=true&page=2",
      "?as=board",
    ].map((it) => `/issues${it}`),
  );
  await site.read(
    [alex],
    [
      "/p/Lantern/issues?issues.state=done",
      "/projects/Lantern",
      "/pulse",
      "/search?q=Chore",
      "/search?q=lamp",
      "/p/Lantern",
    ],
  );
  await api("GET", "?limit=1000");

  await site.refuse(
    alex,
    [reader, sam],
    [
      ["/issues/new", { project: "Lantern", title: "x" }],
      [`/issues/${glass}`, { state: "done" }],
      [`/issues/${glass}/box`, { line: "0", text: "x", done: "1" }],
      [`/issues/${glass}/comments`, { body: "x" }],
      [`/issues/${glass}/comments/${third}`, { body: "x" }],
      [`/issues/${glass}/comments/${third}/delete`, {}],
      [`/issues/${glass}/delete`, {}],
      ["POST", "/issues/preview", { text: "x" }],
      ["POST", "/issues/files?project=Lantern", PICTURE],
    ],
  );
  await robin.signIn();
  await site.refuse(
    alex,
    [robin, sam, reader],
    [
      ["/projects/X/issues", { key: "XX" }],
      ["/projects/Lantern/milestones", { name: "x" }],
      ["/projects/Lantern/milestones/delete", { id: "x" }],
      ["/projects/Lantern/hooks", { source: "my-org/app" }],
      ["/projects/Lantern/hooks/approve", { id: "x" }],
      ["/projects/Lantern/hooks/refuse", { id: "x" }],
      ["/projects/Lantern/hooks/end", { id: "x" }],
      ["/settings/trash/issues/x/restore", {}],
      [`/issues/${glass}/delete`, {}],
    ],
  );
  await site.noteTables("at the end");
}
