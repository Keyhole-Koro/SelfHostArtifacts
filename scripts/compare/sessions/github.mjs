// What GitHub tells the site, and issues that come from another tracker.

import { clock } from "../fixed.mjs";
import { DAY, HOUR, MINUTE, PUBLIC } from "../site.mjs";

const APP = { full_name: "my-org/app", html_url: "https://github.com/my-org/app", default_branch: "main" };

export default async function github(open) {
  const site = open(PUBLIC);
  const { alex, sam, laptop } = await site.everybody();
  const api = (method, path, body) =>
    method === "GET" ? laptop.get(`/api/v1/issues${path}`) : laptop.send(method, `/api/v1/issues${path}`, body);
  const look = async (...keys) => {
    for (const key of keys) await api("GET", `/${key}`);
  };
  for (const title of ["Find oil", "Clean the glass", "Cut the wick", "Light it", "Watch it"])
    await api("POST", "", { project: "Lantern", key: "LAN", title });
  await api("POST", "", { project: "Harbor", key: "HAR", title: "Turn the crane" });

  // A computer asks to be connected, and the owner says yes, or does it by hand.
  const ask = (body) => api("POST", "/hooks", body);
  const app = (await ask({ source: "https://github.com/my-org/app.git", project: "lantern" })).json;
  await ask({ source: "my-org/app", project: "Lantern" });
  await ask({ source: "another/one", project: "Harbor" });
  for (const wrong of [{}, { source: "a b", project: "Lantern" }, { source: "my-org/app", project: "Nowhere" }])
    await ask(wrong);
  await site.gitHub(app?.id, "ping", {});
  await alex.get("/issues/settings");
  await alex.post("/issues/settings/hook/approve", { id: app?.id });
  await alex.post("/issues/settings/hook/approve", { id: app?.id });
  await ask({ source: "my-org/app", project: "Lantern" });
  await alex.post("/issues/settings/hook", { source: "my-org", project: "" });
  await alex.post("/issues/settings/hook", { source: "my-org/app", project: "Nowhere" });
  await alex.post("/issues/settings/hook", { source: "?" });
  await api("GET", "/hooks");
  const whole = /\/hooks\/github\/(\w+)/.exec(
    (await alex.get("/issues/settings")).text.split("What to enter on GitHub").at(-1),
  )?.[1];
  const tell = (event, body, id = app?.id) => site.gitHub(id, event, body);

  // Pull requests come, change, and are merged.
  const pull = (number, branch, more = {}, repository = APP) => ({
    pull_request: {
      html_url: `${repository.html_url}/pull/${number}`,
      title: `Work ${number}`,
      body: null,
      state: "open",
      merged: false,
      draft: false,
      updated_at: new Date(clock.now).toISOString(),
      head: { ref: branch, repo: repository },
      base: { ref: "main", repo: repository },
      ...more,
    },
    repository,
    sender: { login: "robin" },
  });
  const merged = () => ({ state: "closed", merged: true, merged_at: new Date(clock.now).toISOString() });
  await tell("ping", { zen: "Keep it simple." });
  await tell("pull_request", pull(1, "robin/lan-1-oil", { draft: true }));
  await tell("pull_request", pull(1, "robin/lan-1-oil"));
  clock.now += HOUR;
  await tell(
    "pull_request",
    pull(2, "glass", { title: "Clean it (LAN-2)", body: "Fixes LAN-3. Part of LAN-4, related to LAN-5." }),
  );
  await look("LAN-1", "LAN-2", "LAN-3", "LAN-4", "LAN-5");
  await tell("pull_request", pull(1, "robin/lan-1-oil", merged()));
  await tell(
    "pull_request",
    pull(2, "glass", { title: "Clean it (LAN-2)", body: "Fixes LAN-3. Part of LAN-4.", state: "closed" }),
  );
  await tell("pull_request", pull(2, "glass", { title: "Clean it (LAN-2)", updated_at: "2020-01-01T00:00:00Z" }));
  await api("PATCH", "/LAN-2", { state: "todo" });
  await tell(
    "pull_request",
    pull(3, "wick", { title: "Into another branch, LAN-3", base: { ref: "next", repo: APP }, ...merged() }),
  );
  await look("LAN-1", "LAN-2", "LAN-3", "LAN-4", "LAN-5");

  const says =
    "<!-- Closes LAN-1 -->\nCloses https://pages.example.com/issues/LAN-5\n\n```\nFixes LAN-4\n```\n<!-- Fixes LAN-4";
  await tell("pull_request", pull(12, "words", { title: "See https://pages.example.com/issues/LAN-4", body: says }));

  // Pushes.
  const push = (more) => ({
    ref: "refs/heads/main",
    repository: APP,
    sender: { login: "robin" },
    commits: [
      { url: `${APP.html_url}/commit/${"a1".repeat(20)}`, message: "Trim it\n\nCloses LAN-3" },
      { url: "x", message: "LAN-1" },
      { url: `${APP.html_url}/commit/${"d4".repeat(20)}`, message: "Into another branch (#3)" },
      { url: `${APP.html_url}/commit/${"e5".repeat(20)}`, message: 'Revert "Light it"\n\nCloses LAN-4' },
    ],
    ...more,
  });
  await tell("push", push());
  await tell("push", push({ ref: "refs/heads/next" }));
  await tell("push", push({ deleted: true }));
  await tell(
    "push",
    push({
      commits: [
        { url: `${APP.html_url}/commit/${"b2".repeat(20)}`, message: "Nothing named, HAR-1 of another project" },
      ],
    }),
  );

  // What it leaves out, or refuses.
  const fork = { full_name: "somebody/app", html_url: "https://github.com/somebody/app" };
  await tell("pull_request", pull(4, "lan-4", { head: { ref: "lan-4", repo: fork } }));
  await tell(
    "pull_request",
    pull(5, "lan-4", {}, { ...APP, full_name: "my-org/other", html_url: "https://github.com/my-org/other" }),
  );
  await tell("pull_request", { repository: APP });
  await tell("pull_request", pull(6, "x", { html_url: "nowhere" }));
  await tell("pull_request", pull(7, "no-issue"));
  await tell("issues", { repository: APP });
  await tell(undefined, '"text"');
  await tell(undefined, { repository: APP });
  await tell("push", { ref: "refs/heads/main" });
  const short = pull(14, "x", { title: "LAN-5", ...merged() }, { ...APP, default_branch: undefined });
  await tell("pull_request", { ...short, sender: undefined });
  await tell("ping", "zen=Keep+it+simple");
  await tell("ping", `"${"x".repeat(5 * 1024 * 1024)}"`);
  await site.gitHub(app?.id, "ping", `"${"x".repeat(5 * 1024 * 1024)}"`, { length: null });
  await tell("ping", {}, "0123456789abcdef");
  await tell("ping", {}, "nothing");
  for (const headers of [
    {},
    { "x-hub-signature-256": `sha256=${"0".repeat(64)}` },
    { "x-hub-signature-256": "sha1=0" },
  ])
    await site.ask("Somebody", "POST", `/hooks/github/${app?.id}`, { headers, body: "{}" });
  await site.ask("Somebody", "GET", "/hooks/github/nothing");
  await site.ask("Somebody", "POST", "/hooks/other", { body: "{}" });
  await tell("pull_request", pull(8, "har-1-crane"), whole);
  await tell(
    "pull_request",
    pull(9, "har-1-crane", merged(), {
      ...APP,
      full_name: "my-org/other",
      html_url: "https://github.com/my-org/other",
    }),
    whole,
  );
  await alex.get("/issues/settings");
  await look("HAR-1", "LAN-3");

  // What an agent has read with `gh`.
  const told = (...pulls) => api("POST", "/pulls", { pulls });
  await told(
    { url: `${APP.html_url}/pull/10`, title: "LAN-5 at night", branch: "night", state: "open", by: "robin" },
    { url: `${APP.html_url}/pull/11`, title: "Nothing", branch: "x", state: "merged" },
  );
  await told({
    url: `${APP.html_url}/pull/10`,
    title: "LAN-5 at night",
    branch: "night",
    state: "merged",
    since: "2020-01-01T00:00:00Z",
    into_default: true,
  });
  await told();
  await told({ url: "x", title: "x", branch: "x", state: "x" });
  await look("LAN-5");
  await site.read([alex, sam], ["/issues", "/issues/LAN-1", "/issues/LAN-3", "/issues/LAN-5"]);
  await alex.post("/issues/settings/hook/delete", { id: whole });
  await tell("ping", {}, whole);
  await laptop.get("/api/v1/issues/hooks");

  // Issues of another tracker, with their numbers and all that hangs on them.
  const at = (day) => `2026-11-${String(day).padStart(2, "0")}T08:00:00.000Z`;
  const issue = (number, more = {}) => ({
    id: `old-${number}`,
    number,
    title: `Old issue ${number}`,
    body: "",
    state: "Todo",
    priority: 0,
    labels: [],
    author: "Kim",
    created_at: at(1),
    updated_at: at(2),
    refs: [],
    comments: [],
    ...more,
  });
  const bring = (portion, query = "") =>
    api("POST", `/import${query}`, { project: "Ferry", key: "FER", from: "linear", ...portion });
  const first = {
    highest: 12,
    milestones: [
      { id: "m1", name: "Launch", body: "Go", due: "2027-05-01", created_at: at(1) },
      { id: "m2", name: "Past", closed_at: at(3), created_at: at(1) },
      { id: "m4", name: "Some day", created_at: at(1) },
    ],
    issues: [
      issue(7, {
        title: "Paint the ferry",
        body: "- [x] white\n- [ ] blue\n\nSee FER-9 and LAN-1.",
        state: "In Review",
        priority: 2,
        labels: ["Bug", "監視・運用"],
        milestone: "m1",
        decision_at: at(3),
        started_at: at(2),
        branch: "paint",
        refs: [
          { url: `${APP.html_url}/pull/3`, kind: "pull", title: "Paint", state: "open", closes: true },
          { url: "https://example.com/colors", kind: "link", title: "Colors" },
          { url: `${APP.html_url}/commit/${"c3".repeat(20)}`, kind: "commit", closes: false },
          { url: `${APP.html_url}/pull/4`, kind: "pull" },
        ],
        comments: [
          { id: "c1", author: "Kim", body: "First", created_at: at(2) },
          { id: "c2", reply_to: "c1", author: "robin", body: "Second", created_at: at(3), edited_at: at(4) },
        ],
      }),
      issue(9, { state: "Done", closed_at: at(5) }),
      issue(10, { state: "Canceled", closed_at: at(5), milestone: "m2" }),
    ],
  };
  const relations = {
    parents: [{ child: "old-9", parent: "old-7" }],
    links: [
      { from: "old-9", to: "old-7", kind: "blocks" },
      { from: "old-10", to: "old-7", kind: "duplicate" },
      { from: "old-10", to: "old-9", kind: "related" },
    ],
  };
  await bring({});
  await api("POST", "/milestones", { project: "Ferry", name: "Launch", body: "From before" });
  await bring(first);
  await bring({ relations });
  await bring({ milestones: first.milestones.map((m) => ({ ...m, body: "Changed there" })) });
  await api("POST", "/milestones", { project: "Ferry", name: "Past", body: "Changed here" });
  await bring({ milestones: first.milestones });
  await bring({ milestones: [{ id: "m3", name: "Launch", created_at: at(4) }] });
  await look("FER-7", "FER-9", "FER-10");
  await api("POST", "", { project: "Ferry", title: "New here" });
  await api("PATCH", "/FER-9", { title: "Changed here" });
  await api("POST", "/FER-7/comments", { body: "Said here" });
  clock.now += 2 * DAY;
  await bring({
    issues: [
      issue(7, {
        title: "Paint the ferry green",
        labels: ["Bug"],
        comments: [{ id: "c1", author: "Kim", body: "First, edited", created_at: at(2) }],
      }),
      issue(9),
      issue(13, { title: "The number is taken" }),
    ],
  });
  await bring({ issues: [issue(9, { title: "By force" })] }, "?force=1");
  await bring({
    relations: {
      parents: [],
      links: [
        { from: "old-9", to: "old-7", kind: "related" },
        { from: "old-9", to: "gone", kind: "blocks" },
      ],
    },
  });
  await bring({ key: "LAN" });
  await bring({ issues: Array.from({ length: 21 }, (_, n) => issue(n + 20)) });
  await bring({ from: "?" });
  await look("FER-7", "FER-9", "FER-13");
  await site.read([alex], ["/issues?project=Ferry&state=all", "/issues/FER-7", "/issues/FER-9", "/issues/settings"]);

  // A request that nobody answers is forgotten.
  await ask({ source: "yet/another", project: "Harbor" });
  clock.now += 8 * DAY + MINUTE;
  await site.cleanUp();
  await laptop.get("/api/v1/issues/hooks");
  await site.noteTables("at the end");
}
