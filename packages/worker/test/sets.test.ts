import { describe, expect, it } from "@rolltop/testing";
import {
  browserGet,
  browserPost,
  contentSrc,
  createDevice,
  frameSrcOf,
  ORIGIN,
  publicLinkOf,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
  tokenOf,
  uploadBlob,
} from "./support/helpers.ts";
import { overtakenBy } from "./support/overtaken.ts";
import { wordsOf } from "./support/project.ts";
import { env } from "./support/runtime.ts";

/** A build: a map with a film of one flow under it, and a script they share. */
const BUILD: Record<string, string> = {
  "index.html": '<h1>Map</h1><a href="film/key.html">film</a>',
  "film/key.html": '<h1>Key</h1><a href="../index.html#flow=key">map</a>',
  "shared.js": "console.log('shared')",
};
const PAGES = [
  { key: "map", title: "Map", entry: "index.html", text: "the map" },
  { key: "film/key", title: "Typing a key", entry: "film/key.html", parent: "map", text: "the film" },
];

async function publishSet(
  device: TestDevice,
  files: Record<string, string>,
  body: Record<string, unknown> = {},
  send = signedJson,
): Promise<{ status: number; body: any }> {
  const refs: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) refs[path] = `sha256:${await uploadBlob(device, text)}`;
  const res = await send(device, "POST", "/api/v1/sets", {
    key: "atlas",
    project: "Sets",
    files: refs,
    pages: PAGES,
    ...body,
  });
  return { status: res.status, body: await res.json() };
}

async function detail(device: TestDevice, id: string): Promise<any> {
  return (await signedFetch(device, "GET", `/api/v1/artifacts/${id}`)).json();
}

const byKey = (body: any, key: string) => body.pages.find((p: any) => p.key === key);

describe("page sets", () => {
  it("makes a page of each, the film under the map, and each version holds all the files", async () => {
    const device = await createDevice();
    const source = { repo: "Harbor", commit: "4a9a5f5", generator: "Chartroom 3974836" };
    const { status, body } = await publishSet(device, BUILD, { source });
    expect(status).toBe(200);
    expect(body.pages.map((p: any) => [p.key, p.status, p.version])).toEqual([
      ["map", "created", 1],
      ["film/key", "created", 1],
    ]);
    // What each page's bar says now, read back, and what the page's versions say.
    expect(body.pages.map((p: any) => p.source)).toEqual([source, source]);
    expect(body.left).toEqual([]);
    const map = await detail(device, byKey(body, "map").id);
    const film = await detail(device, byKey(body, "film/key").id);
    expect(map.title).toBe("Map");
    expect(map.project).toBe("Sets");
    expect(film.parent).toBe(map.id);
    expect(film.versions[0].entry).toBe("film/key.html");
    expect(film.versions[0].source).toEqual(source);
    expect(Object.keys(film.versions[0].files).sort()).toEqual(["film/key.html", "index.html", "shared.js"]);
    expect(byKey(body, "film/key").url).toBe(`${ORIGIN}/a/${film.id}`);
  });

  it("publishing the same build again makes no versions; a changed page or shared file does", async () => {
    const device = await createDevice();
    const first = await publishSet(device, BUILD, { key: "again" });
    const same = await publishSet(device, BUILD, { key: "again" });
    expect(same.body.pages.map((p: any) => [p.key, p.status, p.version])).toEqual([
      ["map", "unchanged", 1],
      ["film/key", "unchanged", 1],
    ]);
    expect(same.body.pages.map((p: any) => p.source)).toEqual([null, null]); // a build that names no source: the bars say nothing
    expect(same.body.pages.map((p: any) => p.id)).toEqual(first.body.pages.map((p: any) => p.id));
    const filmChanged = await publishSet(
      device,
      { ...BUILD, "film/key.html": "<h1>Key, again</h1>" },
      { key: "again" },
    );
    expect(filmChanged.body.pages.map((p: any) => [p.key, p.status, p.version])).toEqual([
      ["map", "unchanged", 1],
      ["film/key", "updated", 2],
    ]);
    const sharedChanged = await publishSet(
      device,
      { ...BUILD, "film/key.html": "<h1>Key, again</h1>", "shared.js": "console.log(2)" },
      { key: "again" },
    );
    expect(sharedChanged.body.pages.map((p: any) => [p.key, p.status, p.version])).toEqual([
      ["map", "updated", 2],
      ["film/key", "updated", 3],
    ]);
    const retitled = await publishSet(
      device,
      { ...BUILD, "film/key.html": "<h1>Key, again</h1>", "shared.js": "console.log(2)" },
      {
        key: "again",
        pages: [PAGES[0], { ...PAGES[1], title: "Typing x" }],
      },
    );
    expect(retitled.body.pages.map((p: any) => p.status)).toEqual(["unchanged", "updated"]);
    expect((await detail(device, byKey(retitled.body, "film/key").id)).title).toBe("Typing x");
  });

  it("a file that the build no longer has is gone from its pages", async () => {
    const device = await createDevice();
    await publishSet(device, BUILD, { key: "less" });
    const { "shared.js": _, ...rest } = BUILD;
    const less = await publishSet(device, rest, { key: "less" });
    expect(less.body.pages.map((p: any) => [p.key, p.status, p.version])).toEqual([
      ["map", "updated", 2],
      ["film/key", "updated", 2],
    ]);
  });

  it("takes a page that exists into the set, keeping its URL", async () => {
    const device = await createDevice();
    const old = await publish(device, { "index.html": "<h1>Old map</h1>" }, { title: "Old map", project: "Sets" });
    const { status, body } = await publishSet(device, BUILD, {
      key: "adopted",
      project: undefined,
      adopt: { map: old.body.id },
    });
    expect(status).toBe(200);
    expect(byKey(body, "map")).toMatchObject({ id: old.body.id, status: "updated", version: 2 });
    const film = await detail(device, byKey(body, "film/key").id);
    expect(film.parent).toBe(old.body.id);
    expect(film.project).toBe("Sets");
    const again = await publishSet(device, BUILD, { key: "adopted", project: undefined, adopt: { map: old.body.id } });
    expect(again.body.pages.map((p: any) => p.status)).toEqual(["unchanged", "unchanged"]);
    // A page of one set cannot be taken into another.
    const other = await publishSet(device, BUILD, { key: "other", adopt: { map: old.body.id } });
    expect(other.status).toBe(400);
    expect(other.body.error.code).toBe("bad_adopt");
  });

  it("lists the pages a build no longer has, and keeps them", async () => {
    const device = await createDevice();
    const files = { ...BUILD, "film/cpu.html": "<h1>CPU</h1>" };
    const pages = [...PAGES, { key: "film/cpu", title: "CPU time", entry: "film/cpu.html", parent: "map" }];
    const first = await publishSet(device, files, { key: "shrinks", pages });
    const cpu = byKey(first.body, "film/cpu");
    const second = await publishSet(device, BUILD, { key: "shrinks" });
    expect(second.body.left).toEqual([{ key: "film/cpu", id: cpu.id, url: cpu.url }]);
    expect((await detail(device, cpu.id)).title).toBe("CPU time");
  });

  it("goes on from what another build of the set stored meanwhile", async () => {
    const device = await createDevice();
    const { body } = await publishSet(device, BUILD, { key: "busy" });
    const [map, film] = [byKey(body, "map").id, byKey(body, "film/key").id];
    // The other build gets to the film while this one stores the map.
    await env.DB.prepare(
      `create trigger meanwhile after insert on versions when new.artifact_id = '${map}' begin
         insert into versions (artifact_id, version, entry, files, created_by, created_at)
           select artifact_id, 2, entry, files, created_by, created_at from versions where artifact_id = '${film}';
         update artifacts set current_version = 2 where id = '${film}';
       end`,
    ).run();
    const again = await publishSet(device, { ...BUILD, "shared.js": "console.log(2)" }, { key: "busy" });
    await env.DB.prepare("drop trigger meanwhile").run();
    expect(again.status).toBe(200);
    expect(again.body.pages.map((page: any) => [page.key, page.version])).toEqual([
      ["map", 2],
      ["film/key", 3],
    ]);
  });

  it("leaves a page in the project that somebody moved it to, and still gives it what the build has", async () => {
    const device = await createDevice();
    const first = await publishSet(device, BUILD, { key: "moved" });
    const film = byKey(first.body, "film/key");
    await signedJson(device, "PATCH", `/api/v1/artifacts/${film.id}`, { project: "Loft" });
    const again = await publishSet(device, BUILD, { key: "moved" });
    expect(byKey(again.body, "film/key")).toMatchObject({ id: film.id, status: "unchanged" });
    expect(await detail(device, film.id)).toMatchObject({ project: "Loft", parent: null, version: 1 });
    const files = { ...BUILD, "film/key.html": "<h1>Another key</h1>" };
    const changed = await publishSet(device, files, { key: "moved" });
    expect(byKey(changed.body, "film/key")).toMatchObject({ id: film.id, status: "updated" });
    expect(await detail(device, film.id)).toMatchObject({ project: "Loft", parent: null, version: 2 });
  });

  it("puts a new page under its parent wherever somebody moved that, and moves no other page after it", async () => {
    const device = await createDevice();
    const files = { ...BUILD, "film/cpu.html": "<h1>CPU</h1>" };
    const first = await publishSet(device, BUILD, { key: "followed" });
    const [map, film] = [byKey(first.body, "map"), byKey(first.body, "film/key")];
    await signedJson(device, "PATCH", `/api/v1/artifacts/${film.id}`, { parent: null });
    await signedJson(device, "PATCH", `/api/v1/artifacts/${map.id}`, { project: "Attic" });
    const again = await publishSet(device, files, {
      key: "followed",
      pages: [...PAGES, { key: "film/cpu", title: "CPU time", entry: "film/cpu.html", parent: "map" }],
    });
    expect(again.status).toBe(200);
    expect(await detail(device, map.id)).toMatchObject({ project: "Attic", parent: null });
    expect(await detail(device, film.id)).toMatchObject({ project: "Sets", parent: null });
    expect(await detail(device, byKey(again.body, "film/cpu").id)).toMatchObject({ project: "Attic", parent: map.id });
  });

  it("brings a page of the set back from the trash, at its URL, when a build has its key again", async () => {
    const device = await createDevice();
    const files = { ...BUILD, "film/cpu.html": "<h1>CPU</h1>" };
    const pages = [...PAGES, { key: "film/cpu", title: "CPU time", entry: "film/cpu.html", parent: "map" }];
    const first = await publishSet(device, files, { key: "returns", pages });
    const cpu = byKey(first.body, "film/cpu");
    // Deleted by hand while the build still makes it (or pruned once when a build left it out).
    expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${cpu.id}`)).status).toBe(200);
    const again = await publishSet(device, files, { key: "returns", pages });
    expect(again.status).toBe(200);
    expect(byKey(again.body, "film/cpu")).toMatchObject({ id: cpu.id, url: cpu.url, status: "restored", version: 1 });
    expect(byKey(again.body, "map").status).toBe("unchanged");
    expect((await detail(device, cpu.id)).parent).toBe(byKey(first.body, "map").id);
    // Changed while it was away: it comes back with a new version.
    expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${cpu.id}`)).status).toBe(200);
    const changed = await publishSet(
      device,
      { ...files, "film/cpu.html": "<h1>CPU, again</h1>" },
      { key: "returns", pages },
    );
    expect(byKey(changed.body, "film/cpu")).toMatchObject({ id: cpu.id, status: "restored", version: 2 });
    expect(changed.body.left).toEqual([]);
    // Moved to another project by hand before it went to the trash: it comes back into its parent's.
    await signedJson(device, "PATCH", `/api/v1/artifacts/${cpu.id}`, { project: "Drawer" });
    await signedFetch(device, "DELETE", `/api/v1/artifacts/${cpu.id}`);
    await publishSet(device, files, { key: "returns", pages });
    const map = await detail(device, byKey(first.body, "map").id);
    expect(await detail(device, cpu.id)).toMatchObject({ project: map.project, parent: map.id });
  });

  it("keeps a page that comes back hidden from whom it was hidden, also where a build puts it elsewhere", async () => {
    const device = await createDevice();
    const [owner, other] = [await sessionCookie("root"), await sessionCookie("viewer")];
    const files = { ...BUILD, "film/cpu.html": "<h1>CPU</h1>" };
    const pages = (parent: string) => [
      ...PAGES,
      { key: "film/cpu", title: "CPU time", entry: "film/cpu.html", parent },
    ];
    const first = await publishSet(device, files, { key: "hidden", pages: pages("film/key") });
    const [key, cpu] = [byKey(first.body, "film/key"), byKey(first.body, "film/cpu")];
    await browserPost(`/a/${key.id}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    expect((await browserGet(`/a/${cpu.id}`, other.cookie)).status).toBe(404);
    await signedFetch(device, "DELETE", `/api/v1/artifacts/${cpu.id}`);
    const again = await publishSet(device, files, { key: "hidden", pages: pages("map") });
    expect(byKey(again.body, "film/cpu")).toMatchObject({ id: cpu.id, status: "restored" });
    expect((await detail(device, cpu.id)).parent).toBe(byKey(first.body, "map").id);
    expect((await browserGet(`/a/${cpu.id}`, other.cookie)).status).toBe(404);
  });

  it("gives the key to a page adopted for it, and the set's page in the trash leaves the set", async () => {
    const device = await createDevice();
    const first = await publishSet(device, BUILD, { key: "replaced" });
    const film = byKey(first.body, "film/key");
    expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${film.id}`)).status).toBe(200);
    const other = await publish(
      device,
      { "index.html": "<h1>Another film</h1>" },
      { title: "Another film", project: "Sets" },
    );
    const again = await publishSet(device, BUILD, { key: "replaced", adopt: { "film/key": other.body.id } });
    expect(again.status).toBe(200);
    expect(byKey(again.body, "film/key")).toMatchObject({ id: other.body.id, status: "updated", version: 2 });
    const row = await env.DB.prepare("select set_id, deleted_at from artifacts where id = ?")
      .bind(film.id)
      .first<{ set_id: string | null; deleted_at: string | null }>();
    expect(row).toMatchObject({ set_id: null });
    expect(row?.deleted_at).not.toBeNull();
  });

  it("a page that keeps its version takes the source of the build that made the same files again", async () => {
    const device = await createDevice();
    const first = await publishSet(device, BUILD, {
      key: "resourced",
      source: { repo: "Harbor", commit: "a719efe", dirty: true },
    });
    expect(first.body.pages.map((p: any) => p.source)).toEqual([
      { repo: "Harbor", commit: "a719efe", dirty: true },
      { repo: "Harbor", commit: "a719efe", dirty: true },
    ]);
    const source = { repo: "Harbor", commit: "28adebb", generator: "Chartroom e051dab" };
    const again = await publishSet(device, BUILD, { key: "resourced", source });
    expect(again.body.pages.map((p: any) => [p.status, p.version])).toEqual([
      ["unchanged", 1],
      ["unchanged", 1],
    ]);
    expect(again.body.pages.map((p: any) => p.source)).toEqual([source, source]);
    const { cookie } = await sessionCookie("root");
    const about = async () => (await browserGet(`/a/${byKey(again.body, "film/key").id}?about=1`, cookie)).text();
    expect(await about()).toContain("Harbor 28adebb");
    expect(await about()).not.toContain("not committed");
    // A build that says nothing of its source leaves what the version says, and the answer says what is there.
    const silent = await publishSet(device, BUILD, { key: "resourced" });
    expect(silent.body.pages.map((p: any) => p.source)).toEqual([source, source]);
    expect(await about()).toContain("Harbor 28adebb");
    expect((await detail(device, byKey(again.body, "film/key").id)).versions[0].source).toEqual(source);
  });

  it("a page that keeps its version takes new labels and links, and keeps those of which the build says nothing", async () => {
    const device = await createDevice();
    const other = (await publish(device, { "index.html": "tides" }, { project: "Sets" })).body.id;
    const labeled = (labels?: string[], links?: string[]) => ({
      key: "labeled",
      pages: [{ ...PAGES[0]!, labels, links }],
    });
    const { body } = await publishSet(device, BUILD, labeled(["draft"]));
    const { id } = body.pages[0];
    const now = async (more: Record<string, unknown>) => {
      expect((await publishSet(device, BUILD, more)).body.pages[0]).toMatchObject({ status: "unchanged", version: 1 });
      const { labels, links_to } = await detail(device, id);
      return { labels, links: links_to.map((link: { id: string }) => link.id) };
    };
    for (const _again of [1, 2])
      expect(await now(labeled(["final"], [other, id]))).toEqual({ labels: ["final"], links: [other] });
    expect(await now(labeled())).toEqual({ labels: ["final"], links: [other] });
    expect(await now(labeled([], []))).toEqual({ labels: [], links: [] });
    const told = await env.DB.prepare(
      "select metadata from audit_events where target_id = ? and action = 'artifact.labels' order by event_at",
    )
      .bind(id)
      .all<{ metadata: string }>();
    expect(told.results.map(({ metadata }) => JSON.parse(metadata))).toEqual([
      { labels: 1, set: "labeled" },
      { labels: 0, set: "labeled" },
    ]);
  });

  it("says so when a page that would keep its version has just gone to the trash", async () => {
    const device = await createDevice();
    const [map] = PAGES;
    const { id } = (await publishSet(device, BUILD, { key: "gone", pages: [map] })).body.pages[0];
    const trashed = overtakenBy(
      () => signedFetch(device, "DELETE", `/api/v1/artifacts/${id}`),
      /update versions set source/,
    );
    const source = { repo: "Harbor", commit: "28adebb" };
    const late = await publishSet(device, BUILD, { key: "gone", pages: [map], source }, trashed);
    expect(late).toMatchObject({ status: 404, body: { error: { code: "not_found" } } });
  });

  it("names the pages to which links between its files lead, but not by a public link of one of them", async () => {
    const device = await createDevice();
    const { body } = await publishSet(device, BUILD, { key: "linked" });
    const map = byKey(body, "map").id,
      film = byKey(body, "film/key").id;
    const owner = await sessionCookie("root");
    const scriptBeside = async (src: string) => (await browserGet(`/c/${tokenOf(src)}/!artifact/nav.js`)).text();
    const navOf = async (id: string) => scriptBeside(await contentSrc(id, owner.cookie));
    expect(await navOf(map)).toContain(`const PAGES = {"film/key.html":"${film}"}, IS_PUBLIC = false;`);
    expect(await navOf(film)).toContain(`const PAGES = {"index.html":"${map}"}, IS_PUBLIC = false;`);
    // A page outside any set knows of no other pages.
    const lone = await publish(device, { "index.html": "<p>lone</p>" });
    expect(await navOf(lone.body.id)).toContain("const PAGES = {}, IS_PUBLIC = false;");

    await browserPost(`/a/${map}/share`, owner.cookie, { csrf: owner.csrf });
    const shared = await frameSrcOf(await browserGet(await publicLinkOf(map, owner)));
    expect(await scriptBeside(shared)).toContain("const PAGES = {}, IS_PUBLIC = true;");
    // Its owner is told which links a reader of the public link cannot follow: not those between the files of the set.
    const link = env.DB.prepare("insert into links (from_id, to_id) values (?, ?)");
    await env.DB.batch([link.bind(map, film), link.bind(map, lone.body.id)]);
    expect(wordsOf(await (await browserGet(`/a/${map}?share=1`, owner.cookie)).text())).toContain(
      "The link also opens the pictures and data that they share. 1 page that this one links to stays closed",
    );
  });

  it("says beside the page what the version was made from", async () => {
    const device = await createDevice();
    const { body } = await publishSet(device, BUILD, {
      key: "sourced",
      source: { repo: "Harbor", commit: "4a9a5f5", generator: "Chartroom 3974836", dirty: true },
    });
    const { cookie } = await sessionCookie("root");
    const about = async (id: string) => wordsOf(await (await browserGet(`/a/${id}?about=1`, cookie)).text());
    expect(await about(byKey(body, "map").id)).toContain(
      "Made from Harbor 4a9a5f5 with changes that were not committed by Chartroom 3974836",
    );
    const plain = await publish(device, { "index.html": "<p>plain</p>" });
    expect(await about(plain.body.id)).not.toContain("Made from");
  });

  it("refuses a set whose pages do not hold together", async () => {
    const device = await createDevice();
    const bad = async (pages: unknown[]) => (await publishSet(device, BUILD, { key: "bad", pages })).status;
    expect(await bad([PAGES[0], { ...PAGES[1], key: "map" }])).toBe(400); // two pages with one key
    expect(await bad([{ ...PAGES[0], parent: "film/key" }, PAGES[1]])).toBe(400); // parents in a circle
    expect(await bad([PAGES[0], { ...PAGES[1], parent: "nowhere" }])).toBe(400); // a parent outside the set
    expect(await bad([PAGES[0], { ...PAGES[1], entry: "film/none.html" }])).toBe(400); // an entry not in the files
    expect(await bad([PAGES[0], { ...PAGES[1], entry: "index.html" }])).toBe(400); // two pages with one entry
    const elsewhere = await publish(device, { "index.html": "<p>x</p>" }, { project: "Elsewhere" });
    const moved = await publishSet(device, BUILD, { key: "bad", adopt: { map: elsewhere.body.id } });
    expect(moved.status).toBe(400);
    expect(moved.body.error.message).toContain("the project Elsewhere");
    const under = await publishSet(device, BUILD, { key: "bad", parent: elsewhere.body.id });
    expect(under.status).toBe(400);
    expect(under.body.error.message).toBe(
      "The parent page is in the project Elsewhere; the set's pages are in the project Sets.",
    );
  });
});
