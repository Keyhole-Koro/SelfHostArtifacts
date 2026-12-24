// Pages that agents publish, and how people read them: the list, a page, its versions and files, moves, labels, sets
// and the trash.

import { clock } from "../fixed.mjs";
import { sha256 } from "../notes.mjs";
import { Browser, Computer, DAY, HOUR, MB, MINUTE, PUBLIC, tokenIn } from "../site.mjs";

const html = (title, body) =>
  `<!doctype html>\n<html lang="en"><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>\n`;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>';

/** Publishes pages, each below the one before, and gives their ids, the deepest first. */
async function below(computer, parent, titles) {
  const ids = [parent];
  for (const title of titles)
    ids.unshift(
      await computer.publish(title, { "index.html": html(title, "") }, { project: "Harbor", parent: ids[0] }),
    );
  return ids;
}

export default async function pages(open) {
  const site = open(PUBLIC);
  const { nobody } = site;
  const alex = await site.owner("Alex Kim");
  const sam = await site.viewer("Sam Lee", alex);
  const laptop = await site.computer("work-laptop", alex);
  const link = await laptop.send("POST", "/api/v1/login-links", { next: "/" });
  const reader = new Browser(site, "Opened by work-laptop");
  await reader.get(new URL(link.json?.url).pathname);
  const everybody = [nobody, alex, sam, reader];

  // Nothing is here yet.
  await site.read(everybody, [
    "/",
    "/?all=1",
    "/?project=Harbor",
    "/?label=plan",
    "/?project=",
    "/activity",
    "/notifications",
    "/search",
    "/search?q=lantern",
  ]);
  for (const path of ["artifacts", "projects", "design", "activity", "search?q=lantern", "artifacts?project=Harbor"])
    await laptop.get(`/api/v1/${path}`);

  // An agent publishes pages, one after the other.
  const plan = await laptop.publish(
    "Harbor plan",
    { "index.html": html("Harbor plan", "<p>Where the lantern goes.</p>") },
    {
      project: "Harbor",
      description: "What is built in which order",
      labels: ["Plan", "q3 goals"],
      text: "Harbor plan\nWhere the lantern goes.",
    },
  );
  clock.now += HOUR;
  const files = {
    "index.html": html(
      "Tide tables",
      '<link rel="stylesheet" href="css/site.css"><a href="docs/tides 2027.pdf#page=3">Tides</a>',
    ),
    "css/site.css": "h1 { color: teal }\n",
    "docs/tides 2027.pdf": PDF,
    "logo.svg": LOGO,
    "data/tides.json": '{"high": [4.1, 3.9]}\n',
  };
  const tides = await laptop.publish("Tide tables", files, {
    parent: plan,
    links: [plan],
    text: "Tide tables\nTides",
    allow_connect: ["api.example.com", "*.example.org"],
  });
  clock.now += DAY;
  const berths = await laptop.publish(
    'Berths <b>&</b> "moorings"',
    { "berths.html": html("Berths", "") },
    { project: "Harbor", labels: ["plan"], text: "Berths and moorings", links: [tides] },
  );
  const loose = await laptop.publish("A page of no project", { "index.html": html("Loose", "") }, { labels: ["home"] });
  const old = await laptop.publish(
    "Lantern notes",
    { "notes.md": "# Lantern\n\n- [ ] oil\n- [x] glass\n" },
    { project: "Lantern", text: "Lantern oil glass" },
  );
  for (let n = 1; n <= 12; n++)
    await laptop.publish(
      `Log ${n}`,
      { "index.html": html(`Log ${n}`, "") },
      { project: "Lantern", parent: n > 9 ? old : undefined },
    );

  const [deep] = await below(laptop, tides, ["Quay", "Pier", "Buoy"]);

  // More versions of one page.
  await laptop.publish(
    "Harbor plan",
    { "index.html": html("Harbor plan", "<p>Where the lantern stands.</p><p>And the crane.</p>") },
    {
      id: plan,
      base_version: 1,
      text: "Harbor plan\nWhere the lantern stands.\nAnd the crane.",
    },
  );
  await laptop.publish("Harbor plan, late", { "index.html": html("Late", "") }, { id: plan, base_version: 1 });
  await laptop.publish(
    "Harbor plan 2027",
    { "index.html": html("Harbor plan 2027", "<p>The crane.</p>"), "logo.svg": LOGO },
    {
      id: plan,
      description: "",
      labels: [],
      text: "Harbor plan 2027\nThe crane.",
      links: [tides, berths, "0123456789abcdef"],
    },
  );

  // Everybody reads.
  const at = (id, ...rest) => rest.map((it) => `/a/${id}${it}`);
  await site.read(everybody, [
    "/",
    "/?all=1",
    "/?project=Harbor",
    `/?project=Harbor&parent=${plan}`,
    "/?project=Harbor&label=plan",
    "/?label=plan",
    "/?label=PLAN",
    "/?project=",
    "/?project=Nowhere",
    "/?label=%00",
  ]);
  await site.read(everybody, [
    "/activity",
    "/activity?project=Harbor",
    "/activity?before=2027-03-02T00:00:00.000Z",
    "/search?q=crane",
    "/search?q=lantern+oil",
    "/search?q=%22",
    "/search?q=label:plan",
    "/search?q=nothing-like-this",
  ]);
  await site.read(
    everybody,
    at(
      plan,
      "",
      "/v/1",
      "/v/3",
      "/v/9",
      "/text",
      "/text?v=1",
      "/text?v=9",
      "/diff",
      "/diff?from=1&to=2",
      "/diff?from=9&to=x",
      "/state",
      "/token",
      "/token?lease=1",
      "/token?v=9",
      "/file?path=logo.svg",
      "/open",
      "/open?v=1",
      "/open?v=9",
    ),
  );
  await site.read([alex, sam], at(plan, "?comments=1", "?labels=1", "?access=1", "?share=1", "?move=1", "?new=1"));
  await site.read(everybody, [
    ...at(tides, "", "/file?path=docs/tides+2027.pdf", "/file?path=docs/none.pdf"),
    ...at(berths, ""),
    ...at(old, "", "/text"),
    ...at(loose, ""),
    ...at(deep, ""),
    ...at("0123456789abcdef", "", "/v/1", "/text", "/diff", "/state", "/token", "/file?path=x.pdf", "/open"),
  ]);

  // What is in the frame: the page's own files, and those that come with every page.
  const token = tokenIn(await alex.get(`/a/${tides}/token?lease=1`));
  const content = (path, method = "GET", as = token) => site.ask("The frame", method, `/c/${as}/${path}`);
  for (const path of [
    "",
    "index.html",
    "css/site.css",
    "css/",
    "docs/tides%202027.pdf",
    "logo.svg",
    "data/tides.json",
    "none.html",
    "%E0%A4%A",
    "!artifact/nothing",
  ]) {
    await content(path);
    await content(path, "HEAD");
  }
  const own = [
    "nav.js",
    "doc.html",
    "doc.js",
    "doc.css",
    "editor.html",
    "editor.js",
    "source.html",
    "source.js",
    "raw/index.html",
    "raw/css/site.css",
    "raw/logo.svg",
    "raw/docs/tides%202027.pdf",
    "pdf.html",
    "pdf.js",
    "pdf.css",
    "macros.json",
  ];
  for (const file of own) await content(`!artifact/${file}`);
  for (const file of own) await content(`!artifact/${file}`, "HEAD");
  await site.ask("The frame", "POST", `/c/${token}/`);
  await content("", "GET", "nothing");
  await content("", "GET", `${token?.slice(0, -1)}A`);

  // A frame's token runs out, unless the page around it says that it is still open.
  clock.now += 9 * MINUTE;
  await alex.call("POST", `/a/${tides}/lease`, { token });
  await alex.call("POST", `/a/${tides}/lease`, { token: "nothing" });
  await alex.call("POST", `/a/${tides}/lease`, {});
  await alex.call("POST", `/a/${plan}/lease`, { token });
  const short = tokenIn(await alex.get(`/a/${tides}/token`));
  await alex.call("POST", `/a/${tides}/lease`, { token: short });
  clock.now += 9 * MINUTE;
  await content("logo.svg");
  await content("logo.svg", "GET", short);
  clock.now += 2 * MINUTE;
  await content("logo.svg");
  await content("logo.svg", "GET", short);

  // An agent reads, and changes where a page is.
  for (const path of [
    `artifacts/${plan}`,
    `artifacts/${tides}`,
    "artifacts?limit=3",
    "artifacts?label=plan",
    "artifacts?project=Harbor",
    "artifacts?project=",
    "projects",
    "design",
    "design?project=Harbor",
    "activity",
    "activity?limit=2",
    "activity?project=Lantern",
    `activity?page=${plan}`,
    "search?q=crane",
    "search?q=harbor+plan&limit=1",
    "search?q=",
    `artifacts/${plan}/comments`,
  ])
    await laptop.get(`/api/v1/${path}`);
  for (const path of [
    "",
    "index.html",
    "logo.svg",
    "none.html",
    "constructor",
    "%ff",
    "index.html?version=1",
    "index.html?version=9",
  ])
    await laptop.get(`/api/v1/artifacts/${plan}/files/${path}`);
  const patch = (id, move) => laptop.send("PATCH", `/api/v1/artifacts/${id}`, move);
  await patch(berths, { parent: plan });
  await patch(berths, { position: 1 });
  await patch(plan, { parent: tides });
  await patch(plan, { parent: plan });
  await patch(loose, { parent: plan });
  await patch(loose, { project: "Harbor", parent: null, position: 1 });
  await patch(tides, { project: "Lantern" });
  await patch(tides, { project: null });
  await patch(tides, { project: "Harbor", parent: plan });
  for (const wrong of [{}, { project: "a/b" }, { position: 0 }, { parent: "x" }]) await patch(tides, wrong);
  const label = (id, change) => laptop.send("POST", `/api/v1/artifacts/${id}/labels`, change);
  await label(plan, { add: ["Two Words", "plan"] });
  await label(plan, { remove: ["plan"], add: ["done"] });
  await label(berths, { set: ["z", "a"] });
  for (const wrong of [{}, { add: ["!"] }, { set: Array.from({ length: 21 }, (_, n) => `l${n}`) }])
    await label(plan, wrong);
  await laptop.send("PUT", `/api/v1/artifacts/${plan}/text`, {
    version: 3,
    text: "The crane and the ferry",
    links: [berths],
  });
  await laptop.send("PUT", `/api/v1/artifacts/${plan}/text`, { version: 1, text: "", links: [] });
  await laptop.send("PUT", `/api/v1/artifacts/${plan}/text`, {});
  await site.read([alex], ["/?project=Harbor", `/a/${plan}`, `/a/${tides}`, "/search?q=ferry"]);

  // The owner does the same by hand.
  await alex.post(`/a/${berths}/project`, { project: "Lantern" });
  await alex.post(`/a/${berths}/project`, { project: "" });
  await alex.post(`/a/${berths}/project`, { project: "a/b" });
  await alex.post(`/a/${berths}/project`, { project: "Harbor" });
  await alex.post(`/a/${berths}/parent`, { parent: plan });
  await alex.post(`/a/${berths}/parent`, { parent: berths });
  await alex.post(`/a/${berths}/parent`, { parent: loose });
  await alex.post(`/a/${berths}/parent`, { parent: old });
  await alex.post(`/a/${berths}/parent`, { parent: "" });
  await alex.post(`/a/${berths}/order`, { dir: "up" });
  await alex.post(`/a/${berths}/order`, { dir: "up" });
  await alex.post(`/a/${berths}/order`, { dir: "down" });
  await alex.post(`/a/${berths}/labels`, { add: "one, Two  three!" });
  await alex.post(`/a/${berths}/labels`, { add: "one two" });
  await alex.post(`/a/${berths}/labels/remove`, { label: "one" });
  await alex.post(`/a/${berths}/labels/remove`, { label: "!" });
  await site.read([alex, sam], ["/?project=Harbor", `/a/${berths}`, "/?all=1"]);
  const robin = await site.viewer("Robin Fox", alex);
  await alex.post("/projects/Harbor/members", { user: robin.id, role: "editor" });
  await site.refuse(
    alex,
    [sam, robin, reader],
    [
      [`/a/${berths}/project`, { project: "Lantern" }],
      [`/a/${berths}/parent`, { parent: plan }],
      [`/a/${berths}/order`, { dir: "up" }],
      [`/a/${berths}/labels`, { add: "x" }],
      [`/a/${berths}/labels/remove`, { label: "two" }],
      ["POST", `/a/${berths}/lease`, { token }],
    ],
  );

  // Pages that one build makes together.
  const build = {
    "index.html": html("Map", '<a href="flows/a.html">A</a>'),
    "flows/a.html": html("Flow A", ""),
    "flows/b.html": html("Flow B", ""),
    "shared.css": "body { margin: 0 }\n",
  };
  const set = async (files, change = {}) =>
    laptop.send("POST", "/api/v1/sets", {
      key: "map",
      title: "The map",
      project: "Harbor",
      source: { repo: "harbor", commit: "0a1b2c3", generator: "mapper 2", dirty: true },
      files: await laptop.upload(files),
      pages: [
        { key: "flow/a", title: "Flow A", entry: "flows/a.html", parent: "map", labels: ["flow"] },
        {
          key: "map",
          title: "Map",
          entry: "index.html",
          description: "All flows",
          text: "Map of flows",
          links: [plan],
        },
        { key: "flow/b", title: "Flow B", entry: "flows/b.html", parent: "map" },
      ],
      ...change,
    });
  const made = (await set(build)).json?.pages ?? [];
  await set(build);
  await set(build, { source: { repo: "harbor", commit: "4d5e6f7" } });
  await set({ ...build, "flows/a.html": html("Flow A", "<p>longer</p>") }, { source: undefined });
  await set({ ...build, "shared.css": "body { margin: 1px }\n" }, { allow_connect: ["api.example.com"], parent: plan });
  await site.read([alex, sam], ["/?project=Harbor", ...made.map(({ id }) => `/a/${id}`)]);
  const frame = tokenIn(await alex.get(`/a/${made[1]?.id}/token`));
  await content("!artifact/nav.js", "GET", frame);
  await content("flows/a.html", "GET", frame);
  const only = (...keys) => ({
    pages: [
      { key: "map", title: "Map", entry: "index.html" },
      ...keys.map((key) => ({ key, title: key, entry: "flows/b.html" })),
    ],
  });
  await set(build, only());
  const flowB = made.find(({ key }) => key === "flow/b")?.id;
  await laptop.send("DELETE", `/api/v1/artifacts/${flowB}`);
  await set(build, only("flow/b"));
  await laptop.send("DELETE", `/api/v1/artifacts/${flowB}`);
  await set(build, { ...only("flow/b"), adopt: { "flow/b": loose } });
  await set(build, { ...only("berths"), adopt: { berths } });
  await set(build, { ...only("other"), adopt: { other: berths } });
  await set(build, { ...only("old"), adopt: { old } });
  await set(build, { ...only("none"), adopt: { none: "0123456789abcdef" } });
  await set(build, { ...only(), key: "second", adopt: { map: berths } });
  await set(build, { parent: old });
  await set(build, { parent: "0123456789abcdef" });
  await set({}, {});
  await set(build, { pages: [] });
  await set(build, {
    pages: [
      { key: "a", title: "A", entry: "index.html", parent: "b" },
      { key: "b", title: "B", entry: "none.html", parent: "a" },
      { key: "b", title: "C", entry: "x.css", parent: "z" },
    ],
  });
  await site.read([alex], [`/a/${berths}`, "/?project=Harbor"]);

  // What the API does not take.
  const manifest = { title: "Wrong", entry: "index.html", files: await laptop.upload({ "index.html": "x" }) };
  for (const wrong of [
    "{",
    "[]",
    {},
    { ...manifest, title: " " },
    { ...manifest, title: "x".repeat(201) },
    { ...manifest, files: {} },
    { ...manifest, entry: "other.html" },
    { ...manifest, entry: "a.css" },
    { ...manifest, project: "a/b" },
    { ...manifest, project: "" },
    { ...manifest, parent: "0123456789abcdef" },
    { ...manifest, project: "Lantern", parent: plan },
    { ...manifest, allow_connect: ["http://x"] },
    { ...manifest, files: { "index.html": `sha256:${"0".repeat(64)}` } },
    {
      ...manifest,
      files: Object.fromEntries(Array.from({ length: 501 }, (_, n) => [`${n}.html`, manifest.files["index.html"]])),
      entry: "0.html",
    },
    ...["/x.html", "../x.html", "a//b.html", "a\\b.html", "x.exe", "x", "a?b.html", `${"x".repeat(300)}.html`].map(
      (path) => ({ ...manifest, files: { ...manifest.files, [path]: manifest.files["index.html"] } }),
    ),
  ])
    await laptop.send("POST", "/api/v1/artifacts", wrong);
  await laptop.send("PUT", "/api/v1/artifacts/0123456789abcdef", manifest);
  await laptop.send("PUT", `/api/v1/artifacts/${plan}`, { ...manifest, parent: tides });
  for (const path of ["", "/files/index.html", "/comments"])
    await laptop.get(`/api/v1/artifacts/0123456789abcdef${path}`);
  await laptop.send("PUT", "/api/v1/artifacts/0123456789abcdef/text", {});
  await laptop.send("PATCH", "/api/v1/artifacts/0123456789abcdef", {});
  await laptop.send("POST", "/api/v1/artifacts/0123456789abcdef/labels", {});
  await laptop.send("POST", "/api/v1/artifacts/0123456789abcdef/comments", {});
  await laptop.send("POST", "/api/v1/blobs/check", { hashes: ["x"] });
  await laptop.put(sha256("a blob"), "a blob", { length: null });
  await laptop.put(sha256("a blob"), "a blob");
  await laptop.put(sha256("a blob"), "a blob");
  await laptop.put(sha256("another"), "another", { length: 25 * MB + 1 });
  await laptop.put(sha256("one"), "two", { hash: sha256("one") });
  await laptop.put(sha256("one"), "one", { hash: sha256("two") });
  const large = Buffer.alloc(21 * MB);
  await laptop.put(sha256(large), large);
  const five = Object.fromEntries(["a", "b", "c", "d", "e"].map((name) => [`${name}.html`, `sha256:${sha256(large)}`]));
  await laptop.send("POST", "/api/v1/artifacts", { title: "Too large", entry: "a.html", files: five });

  // Signatures that are not right.
  const stranger = new Computer(site, "strange-laptop");
  stranger.id = laptop.id;
  await stranger.get("/api/v1/projects");
  for (const wrong of [
    { key: "nobody" },
    { ts: Math.floor(clock.now / 1000) - 301 },
    { ts: Math.floor(clock.now / 1000) + 299 },
    { nonce: "once" },
    { nonce: "once" },
    { nonce: "with a space" },
    { sig: "x" },
    { hash: "x" },
    { hash: sha256("x") },
    { untold: true },
  ])
    await laptop.get("/api/v1/projects", wrong);
  await site.ask("Nobody", "GET", "/api/v1/projects", { headers: { authorization: "Bearer x" } });
  await laptop.send("POST", "/api/v1/artifacts", `"${"x".repeat(MB)}"`);
  await laptop.send("POST", "/api/v1/artifacts", `"${"x".repeat(MB)}"`, { length: null });
  await laptop.send("POST", "/api/v1/artifacts", {}, { untold: true });

  // Pages are thrown away, and come back.
  await laptop.send("DELETE", `/api/v1/artifacts/${old}`);
  await laptop.send("DELETE", `/api/v1/artifacts/${old}`);
  const gone = tokenIn(await alex.get(`/a/${tides}/token`));
  await laptop.send("DELETE", `/api/v1/artifacts/${tides}`);
  await content("logo.svg", "GET", gone);
  await site.read(
    [alex, sam],
    ["/", `/a/${old}`, "/settings", `/a/${plan}`, `/a/${berths}`, "/activity", "/search?q=lantern"],
  );
  await laptop.get(`/api/v1/artifacts/${plan}`);
  await alex.post(`/settings/trash/${old}/restore`, {});
  await alex.post(`/settings/connect/${plan}/revoke`, {});
  await site.read([alex, sam], ["/", `/a/${old}`, "/settings"]);
  await site.noteTables("at the end");
}
