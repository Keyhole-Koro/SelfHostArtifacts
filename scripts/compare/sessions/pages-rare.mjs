// Pages, once more: what is rare, what is at most, and what goes wrong. The usual is in pages.mjs and writing.mjs.

import { clock } from "../fixed.mjs";
import { sha256 } from "../notes.mjs";
import { DAY, HOUR, MB, PUBLIC, tokenIn } from "../site.mjs";

const page = (title, body = "") => ({ "index.html": `<title>${title}</title><h1>${title}</h1>${body}\n` });

export default async function rarePages(open) {
  const site = open(PUBLIC);
  const people = await site.everybody();
  await numbers(people.laptop);
  await kinds(site, people);
  await moves(site, people);
  await sets(site, people);
  await written(site, people);
  await lost(site, people);
  await site.noteTables("at the end");
}

/** Numbers that are none. */
async function numbers(laptop) {
  for (const path of ["artifacts", "activity", "search", "secrets"])
    for (const limit of ["some", "0", "1000"]) await laptop.get(`/api/v1/${path}?limit=${limit}`);
}

/** A file of each kind that a page may have, and some that it may not. */
async function kinds(site, { alex, laptop }) {
  const files = { "index.html": "<title>All kinds</title>\n", "PHOTO.JPG": "A photo" };
  for (const kind of "css js mjs json svg png jpg jpeg webp gif woff2 mp4 pdf txt md csv".split(" "))
    files[`files/one.${kind}`] = `A file of the kind ${kind}\n`;
  const all = await laptop.publish("All kinds", files);
  const frame = tokenIn(await alex.get(`/a/${all}/token`));
  for (const path of Object.keys(files)) await site.ask("The frame", "HEAD", `/c/${frame}/${path}`);
  for (const wrong of ["one.exe", "one", ".css", "files/", "a.css/one"])
    await laptop.publish("Another kind", { "index.html": "<title>All kinds</title>\n", [wrong]: "?" });
}

/** From one project to another, by hand and with a new version. */
async function moves(site, { alex, sam, robin, laptop }) {
  const plan = await laptop.publish("Plan", page("Plan"), { project: "Harbor", labels: ["home"], description: "All" });
  const crane = await laptop.publish("Crane", page("Crane"), { project: "Harbor", labels: ["plan"] });
  const loose = await laptop.publish("Loose", page("Loose"), { labels: ["plan"], description: "Of no project" });
  await site.read(
    [alex, sam],
    ["/pages?project=&pages.label=plan", "/p/Harbor/pages?pages.label=plan", "/pages?pages.label=home"],
  );
  await alex.post(`/a/${crane}/project`, { project: "Harbor" });
  await alex.post("/a/0123456789abcdef/project", { project: "Harbor" });
  await laptop.publish("Crane", page("Crane"), { id: crane, parent: loose });
  await laptop.publish("Crane", page("Crane"), { id: crane, project: "Ferry" });
  await laptop.publish("Crane", page("Crane"), { id: crane, parent: plan });
  await laptop.publish("Crane", page("Crane"), { id: crane, project: "Harbor", parent: plan });
  await alex.get("/projects/Ferry");
  await alex.post("/projects/Ferry", { access: "everyone" });
  for (const project of ["ebb", "Ebb and flow", "Übersee", "灯台"])
    await laptop.publish("Tides", page("Tides"), { project });
  await site.read([alex, robin], ["/", `/a/${crane}?move=1`, "/projects/ebb"]);

  // Below a page that is not open to everybody, and the front page of the project too.
  const hook = await laptop.publish("Hook", page("Hook"), { project: "Harbor", parent: crane });
  const hidden = { project: "Harbor", title: "Mine", parent: crane };
  await alex.post(`/a/${crane}/access`, { restriction: "edit" });
  await robin.post("/new", hidden);
  await alex.post(`/a/${plan}/access`, { restriction: "edit" });
  await robin.post("/new", { project: "Harbor", title: "On top" });
  await alex.post(`/a/${plan}/share`, {});
  for (const [who, can] of [
    [sam, "view"],
    [robin, "edit"],
  ])
    await alex.post(`/a/${crane}/access/people`, { user: who.id, can });
  await alex.post(`/a/${hook}/access`, { restriction: "edit" });
  await alex.post(`/a/${hook}/access/people`, { user: robin.id, can: "edit" });
  await laptop.send("DELETE", `/api/v1/artifacts/${crane}`);
  await site.read([alex, sam, robin], [`/a/${hook}?access=1`, `/a/${plan}?share=1`]);
  await robin.post(`/a/${crane}/order`, { dir: "up" });
}

/** What one build makes: names that two have, pages that come back, and a page that would lie below itself. */
async function sets(site, { alex, laptop }) {
  const build = {
    "index.html": "<title>Map</title>",
    "a.html": "<title>A</title>",
    "b.html": "<title>B</title>",
    "site.css": "p {}\n",
  };
  const files = await laptop.upload(build);
  const set = (pages, more) =>
    laptop.send("POST", "/api/v1/sets", { key: "map", title: "The map", files, pages, ...more });
  const [map, a, b] = Object.keys(build).map((entry) => ({ key: entry.replace(/\..*/, ""), title: entry, entry }));
  const [mapId, aId, bId] = (await set([map, { ...a, parent: "index" }, b])).json?.pages.map(({ id }) => id) ?? [];
  await set([{ ...map, parent: "a" }, a, b]);
  await laptop.send("DELETE", `/api/v1/artifacts/${bId}`);
  await set([map, a, b]);
  await laptop.send("DELETE", `/api/v1/artifacts/${bId}`);
  await set([map, a, { ...b, title: "B again" }]);
  const other = await laptop.publish("Of a project", page("Of a project"), { project: "Harbor" });
  const free = await laptop.publish("Free", page("Free"));
  await set([map, a, b], { parent: other });
  await set([map, a, b], { adopt: { b: bId }, parent: free, source: { generator: "mapper" } });
  await set([map, a, b], { adopt: { b: other } });
  await set([map, a, b], { project: "Harbor", parent: free });
  await set([map, a, b], { title: undefined, source: { repo: "harbor", commit: "0a1b2c3" } });
  await site.read([alex], [`/a/${mapId}`]);
  await set([map, a, b], { source: { commit: "0a1b2c3" } });
  await set([map, a, b], { adopt: { c: free } });
  await set([map, a, b], { key: "other", adopt: { b: bId } });
  await set([map, a, b], { key: "harbor", adopt: { index: other }, source: { commit: "0a1b2c3" } });
  await set([map, { ...a, entry: "index.html" }]);
  await set([map], { key: "a b/c" });
  await set([map], { files: { ...files, "c.html": `sha256:${sha256("never sent")}` } });
  await set([map], {
    files: { ...files, "../c.html": files["a.html"], [`${"x/".repeat(256)}y.html`]: files["a.html"] },
  });
  await set([map], { files: { ...files, "": files["a.html"] } });
  const many = Array.from({ length: 501 }, (_, n) => [`${n}.html`, files["a.html"]]);
  await set([map], { files: { ...files, ...Object.fromEntries(many) } });
  await laptop.publish("Again", page("Again"), { id: free, files: { "index.html": `sha256:${sha256("never sent")}` } });
  await laptop.publish("Again", page("Again"), { id: free, source: { repo: "harbor" } });
  await laptop.publish("Again", page("Again"), { id: free, files: { "": files["a.html"] } });
  await site.read([alex], ["/", ...[mapId, aId, bId, free].map((id) => `/a/${id}`)]);
}

/** Texts with signs that HTML has other words for, and a page that is too large to be shown within another. */
async function written(site, { alex, laptop }) {
  const text = [
    "<!-- not this --><title>Signs &amp; words</title><style>p {}</style><template>nor this</template>",
    "<p>caf&eacute; &#233; &#x1F41F; &NBSP; &nothing; &#0; &#x110000; &lt;b&gt;</p><script>nor()</script>",
    '<p title="nor this">one<br>two <a href="https://[">no address</a></p><ul><li>three<li>four</ul>',
  ].join("\n");
  const drawn = await laptop.publish("Signs", page("Signs"), { project: "Harbor", labels: ["signs"] });
  const save = (id, change) => alex.call("POST", `/a/${id}/edit`, { title: "Signs", base_version: 1, ...change });
  await save(drawn, { files: { "index.html": text } });
  await save(drawn, { base_version: 2, files: { "index.html": `${"<p>All of it. </p>".repeat(8000)}\n` } });
  await alex.get(`/a/${drawn}/diff?from=2&to=3`);
  await save(drawn, { base_version: 3, files: { "index.html": text } });
  await site.read([alex], ["/search?q=words", "/search?q=caf%C3%A9", '/search?q=%3Cb%3E+"%26']);
  await laptop.send("PUT", `/api/v1/artifacts/${drawn}/text`, {
    version: 4,
    text: 'A <b>\u0003 & "what" isn\'t\u0000 there',
    links: [],
  });
  await site.read([alex], ["/search?q=what", "/search?q=%25", "/search?q=_", `/search?q=${"x".repeat(300)}`]);

  const { location } = Object.fromEntries((await alex.post("/new", { title: "Large", project: "Harbor" })).headers);
  const large = /\w{16}/.exec(location)?.[0];
  await save(large, { title: "Large", markdown: `# Large\n\n${"All of it. ".repeat(20_000)}\n` });
  const around = await laptop.publish(
    "Around",
    { "around.md": `{{include /a/${large}}}\n{{include ${large}}}\n` },
    { project: "Harbor" },
  );
  const frame = tokenIn(await alex.get(`/a/${around}/token`));
  for (const path of ["!artifact/macros.json", "!artifact/doc.html", ""])
    await site.ask("The frame", "GET", `/c/${frame}/${path}`);
  const long = { "index.html": `<p>${"x".repeat(MB)}</p>\n`, "site.css": "p {}\n" };
  await alex.get(`/a/${await laptop.publish("Too long to be changed by hand", long)}/edit`);
}

/** A site that lacks something that must be there, after a repair by hand for example. */
async function lost(site, { nobody, alex, laptop }) {
  const files = { ...page("Lost"), "logo.svg": "<svg/>", "tides.pdf": "%PDF-1.4\n", "notes.md": "# Lost notes\n" };
  const some = await laptop.publish("Lost", files, { project: "Harbor", labels: ["signs"] });
  const notes = await laptop.publish("Lost notes", { "notes.md": "# Lost notes\n" }, { project: "Harbor" });
  await alex.post(`/a/${some}/share`, {});
  const link = new URL(/https:[^"]*\/s\/[\w/-]+/.exec((await alex.get(`/a/${some}?share=1`)).text)?.[0]).pathname;
  const frame = tokenIn(await alex.get(`/a/${some}/token`));
  const shared = tokenIn(await nobody.get(link));
  const inside = async () => {
    for (const path of ["", "logo.svg", "!artifact/preview.html", "!artifact/nav.js", "!artifact/macros.json"])
      for (const token of [frame, shared]) await site.ask("The frame", "GET", `/c/${token}/${path}`);
    for (const path of ["", "/token", "/open"]) await nobody.get(`${link}${path}`);
    await site.read(
      [alex],
      [some, notes].flatMap((id) => ["", "/edit", "/links", "/diff", "/open", "/v/1"].map((path) => `/a/${id}${path}`)),
    );
    await alex.get(`/a/${some}/file?path=tides.pdf`);
    await laptop.get(`/api/v1/artifacts/${some}/files/logo.svg`);
    await alex.post("/new", { title: "Like it", project: "Harbor", template: `page:${notes}` });
    await alex.call("POST", `/a/${notes}/edit`, { title: "x", base_version: 1, merge: true, markdown: "x\n" });
  };

  // The first of two versions, with which a change is compared that was made meanwhile.
  for (const [id, entry] of [
    [some, "index.html"],
    [notes, "notes.md"],
  ]) {
    const change = (n) => (entry === "notes.md" ? { markdown: `${n}\n` } : { files: { [entry]: `<p>${n}</p>\n` } });
    const save = (n) =>
      alex.call("POST", `/a/${id}/edit`, { title: "Lost", base_version: 1, merge: true, ...change(n) });
    await save(2);
    await site.env.BLOBS.delete(`blobs/${sha256(files[entry])}`);
    await save(3);
    await site.read([alex], [`/a/${id}/diff?from=1&to=2`, `/a/${id}/v/1`]);
  }

  // Who saved a version, and what a project says of itself.
  await site.change("update devices set user_id = null where id like 'web-%'");
  await site.read([alex], [`/a/${notes}`, `/a/${notes}/pulse`]);
  await site.change("update versions set created_by = 'nobody' where artifact_id in (?, ?)", some, notes);
  await site.change("delete from spaces where name = 'ebb'");
  await site.read([alex], [`/a/${some}`, `/a/${some}/pulse`, `/a/${notes}/diff`, "/projects/ebb"]);
  await alex.call("POST", `/a/${notes}/edit`, { title: "x", base_version: 1, merge: true, markdown: "x\n" });

  // The bytes of the files, then the versions.
  for (const file of Object.values(files)) await site.env.BLOBS.delete(`blobs/${sha256(file)}`);
  await inside();
  await site.change("update versions set entry = 'tides.pdf' where artifact_id = ?", some);
  await site.read([alex], [`/a/${some}`, `/a/${some}/edit`]);
  await site.change("delete from versions where artifact_id in (?, ?)", some, notes);
  await inside();

  // The record of what happened, and every passkey.
  await site.change("update audit_events set result = 'denied', actor_label = null");
  await alex.get("/settings/log");
  await site.change("delete from audit_events");
  await site.change("delete from passkeys");
  await site.read([alex], ["/settings", "/settings/people", "/settings/log", "/account"]);
  clock.now += DAY + HOUR;
  await site.cleanUp();
}
