import { describe, expect, it } from "@artifact/testing";
import {
  browserGet,
  browserPost,
  createDevice,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  uploadBlob,
} from "./support/helpers.ts";
import { overtakenBy } from "./support/overtaken.ts";
import { partOf, wordsOf } from "./support/project.ts";
import { env } from "./support/runtime.ts";

const PAGE = { "index.html": "<p>hi</p>" };

interface Summary {
  id: string;
  project: string | null;
  parent: string | null;
  position: number;
}

async function detail(id: string): Promise<Summary> {
  const res = await signedFetch(await createDevice(), "GET", `/api/v1/artifacts/${id}`);
  return (await res.json()) as Summary;
}

describe("the page tree in a project", () => {
  it("puts a new page under its parent, in the parent's project, after the siblings", async () => {
    const device = await createDevice();
    const top = await publish(device, PAGE, { project: "TreeA", title: "Top" });
    const first = await publish(device, PAGE, { parent: top.body.id, title: "First" });
    const second = await publish(device, PAGE, { parent: top.body.id, title: "Second" });
    expect(first.status).toBe(201);
    expect(await detail(first.body.id)).toMatchObject({ project: "TreeA", parent: top.body.id, position: 1 });
    expect(await detail(second.body.id)).toMatchObject({ project: "TreeA", parent: top.body.id, position: 2 });
  });

  it("refuses a parent in another project, a missing one, and the page itself or a page below it", async () => {
    const device = await createDevice();
    const a = await publish(device, PAGE, { project: "TreeB" });
    const b = await publish(device, PAGE, { project: "TreeC" });
    expect((await publish(device, PAGE, { project: "TreeC", parent: a.body.id })).status).toBe(400);
    expect((await publish(device, PAGE, { parent: "0000000000000000" })).status).toBe(400);
    const child = await publish(device, PAGE, { parent: b.body.id });
    const loop = await signedJson(device, "PATCH", `/api/v1/artifacts/${b.body.id}`, { parent: child.body.id });
    expect(loop.status).toBe(400);
    expect((await signedJson(device, "PATCH", `/api/v1/artifacts/${b.body.id}`, { parent: b.body.id })).status).toBe(
      400,
    );
  });

  it("moves a page under another one and to a place among its siblings", async () => {
    const device = await createDevice();
    const top = await publish(device, PAGE, { project: "TreeD" });
    const [x, y, z] = [
      await publish(device, PAGE, { parent: top.body.id }),
      await publish(device, PAGE, { parent: top.body.id }),
      await publish(device, PAGE, { project: "TreeD" }),
    ];
    const moved = await signedJson(device, "PATCH", `/api/v1/artifacts/${z.body.id}`, {
      parent: top.body.id,
      position: 1,
    });
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ parent: top.body.id, position: 1 });
    expect((await detail(x.body.id)).position).toBe(2);
    expect((await detail(y.body.id)).position).toBe(3);
  });

  it("takes the pages under a page along to another project, and lifts them up when it goes to the trash", async () => {
    const device = await createDevice();
    const top = await publish(device, PAGE, { project: "TreeE" });
    const mid = await publish(device, PAGE, { parent: top.body.id });
    const leaf = await publish(device, PAGE, { parent: mid.body.id });
    await signedJson(device, "PATCH", `/api/v1/artifacts/${mid.body.id}`, { project: "TreeF" });
    expect(await detail(mid.body.id)).toMatchObject({ project: "TreeF", parent: null });
    expect(await detail(leaf.body.id)).toMatchObject({ project: "TreeF", parent: mid.body.id });
    expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${mid.body.id}`)).status).toBe(200);
    expect(await detail(leaf.body.id)).toMatchObject({ project: "TreeF", parent: null });

    // Up to the page above the one that goes, where there is one.
    const [upper, middle] = [top.body.id, (await publish(device, PAGE, { parent: top.body.id })).body.id];
    const lower = (await publish(device, PAGE, { parent: middle })).body.id;
    expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${middle}`)).status).toBe(200);
    expect(await detail(lower)).toMatchObject({ project: "TreeE", parent: upper });
  });

  it("puts a front page that comes from another project under the one that is there", async () => {
    const device = await createDevice();
    await publish(device, PAGE, { project: "TreeY", title: "Before the front page" });
    const front = await publish(device, PAGE, { project: "TreeY", title: "Front page", labels: ["home"] });
    const other = await publish(device, PAGE, { project: "TreeZ", title: "Front page of another", labels: ["home"] });
    await signedJson(device, "PATCH", `/api/v1/artifacts/${other.body.id}`, { project: "TreeY" });
    expect(await detail(other.body.id)).toMatchObject({ project: "TreeY", parent: front.body.id });
  });

  it("finds the project however a name's letters are cased, so none opens beside a members-only one", async () => {
    const device = await createDevice();
    const [owner, other, editor] = [
      await sessionCookie("root"),
      await sessionCookie("viewer"),
      await sessionCookie("viewer"),
    ];
    const first = (await publish(device, PAGE, { project: "Harbor" })).body.id as string;
    const loose = (await publish(device, PAGE)).body.id as string;
    await browserPost("/projects/Harbor", owner.cookie, { csrf: owner.csrf, access: "members" });
    await browserPost("/projects/HARBOR/members", owner.cookie, {
      csrf: owner.csrf,
      user: editor.userId,
      role: "editor",
    });
    const inHarbor = async (id: string) => {
      expect((await detail(id)).project).toBe("Harbor");
      expect((await browserGet(`/a/${id}`, other.cookie)).status).toBe(404);
    };
    // Published into it, updated with it named, and moved to it, by an agent.
    await inHarbor((await publish(device, PAGE, { project: "harbor" })).body.id);
    expect((await publish(device, PAGE, { id: first, project: "HARBOR" })).status).toBe(200);
    await inHarbor(first);
    expect(
      await (await signedJson(device, "PATCH", `/api/v1/artifacts/${loose}`, { project: "harbor" })).json(),
    ).toMatchObject({ project: "Harbor" });
    await inHarbor(loose);
    const files = { "index.html": `sha256:${await uploadBlob(device, "<p>set</p>")}` };
    const set = async (project: string) =>
      (
        await signedJson(device, "POST", "/api/v1/sets", {
          key: "map",
          project,
          files,
          pages: [{ key: "map", title: "Map", entry: "index.html" }],
        })
      ).json() as Promise<any>;
    const [a, b] = [await set("Harbor"), await set("harbor")];
    expect(b).toMatchObject({ project: "Harbor", pages: [{ id: a.pages[0].id, status: "unchanged" }] });
    // Written, and moved, in the browser.
    const made = await browserPost("/new", editor.cookie, { csrf: editor.csrf, project: " harbor ", title: "Tides" });
    expect(made.status).toBe(303);
    await inHarbor(/\/a\/([^/]+)\/edit/.exec(made.headers.get("location")!)![1]!);
    const free = (await publish(device, PAGE)).body.id as string;
    await browserPost(`/a/${free}/project`, owner.cookie, { csrf: owner.csrf, project: "harbor" });
    await inHarbor(free);
    // Its issues, and what an agent asks for by that name.
    expect(
      await (await signedJson(device, "POST", "/api/v1/issues/trackers", { project: "harbor", key: "HAR" })).json(),
    ).toMatchObject({ project: "Harbor" });
    const listed = (await (await signedFetch(device, "GET", "/api/v1/artifacts?project=harbor")).json()) as {
      artifacts: { id: string }[];
    };
    expect(listed.artifacts.map((x) => x.id)).toContain(first);
    const { results } = await env.DB.prepare("select name from spaces where name = 'harbor' collate nocase").all<{
      name: string;
    }>();
    expect(results).toEqual([{ name: "Harbor" }]);
  });

  it("is one project, also when its first two pages come at once and spell it in two ways", async () => {
    const device = await createDevice();
    const files = { "index.html": `sha256:${await uploadBlob(device, "<p>pier</p>")}` };
    const first = async (project: string, send = signedJson) => {
      const answer = await send(device, "POST", "/api/v1/artifacts", {
        title: "Pier",
        entry: "index.html",
        project,
        files,
      });
      return [answer.status, await answer.json()];
    };
    const late = await first(
      "lagoon",
      overtakenBy(async () => expect((await first("Lagoon"))[0]).toBe(201)),
    );
    expect(late).toMatchObject([409, { error: { code: "overtaken" } }]);
    expect(await first("lagoon")).toMatchObject([201, { project: "Lagoon" }]);
    const { results } = await env.DB.prepare(
      "select project, count(*) as pages from artifacts where project like 'lagoon' group by project",
    ).all();
    expect(results).toEqual([{ project: "Lagoon", pages: 2 }]);
  });

  /** Two projects that differ in their letters' case only, as versions before 0.10.1 made them. */
  async function twins(
    device: Awaited<ReturnType<typeof createDevice>>,
    first: string,
    second: string,
  ): Promise<[string, string]> {
    const ids = [await publish(device, PAGE, { project: first }), await publish(device, PAGE)].map(
      (r) => r.body.id as string,
    ) as [string, string];
    await env.DB.batch([
      env.DB.prepare("insert into spaces (name, created_at) values (?, '')").bind(second),
      env.DB.prepare("update artifacts set project = ? where id = ?").bind(second, ids[1]),
    ]);
    return ids;
  }

  it("keeps two that are told apart by their letters already, until one of them is moved into the other", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const files = { "index.html": `sha256:${await uploadBlob(device, "<p>set</p>")}` };
    const set = async (project: string) =>
      (
        await signedJson(device, "POST", "/api/v1/sets", {
          key: "tides",
          project,
          files,
          pages: [{ key: "tides", title: "Tides", entry: "index.html" }],
        })
      ).json() as Promise<any>;
    const [stray] = await twins(device, "quay", "Quay");
    await browserPost("/projects/Quay", owner.cookie, { csrf: owner.csrf, access: "members" });
    for (const project of ["quay", "Quay"])
      expect((await publish(device, PAGE, { project })).body.project).toBe(project);
    // The build of one is not the other's; an issue for the one with members does not go into the open one.
    const built = await set("quay");
    expect((await set("Quay")).pages[0].id).not.toBe(built.pages[0].id);
    await env.DB.prepare("delete from page_sets where project = 'Quay'").run();
    await signedJson(device, "POST", "/api/v1/issues/trackers", { project: "quay", key: "QUA" });
    expect((await signedJson(device, "POST", "/api/v1/issues", { project: "Quay", title: "For members" })).status).toBe(
      400,
    );
    await env.DB.prepare("delete from issue_trackers where project = 'quay'").run();

    const { results } = await env.DB.prepare(
      "select id from artifacts where project = 'quay' and deleted_at is null",
    ).all<{ id: string }>();
    expect(results.map((r) => r.id)).toContain(stray);
    for (const { id } of results) await signedJson(device, "PATCH", `/api/v1/artifacts/${id}`, { project: "Quay" });
    // Nothing goes by "quay" now, though its row is still there: what comes in under it goes where its pages went.
    expect((await publish(device, PAGE, { project: "quay" })).body.project).toBe("Quay");
    expect((await publish(device, PAGE, { id: stray, project: "quay" })).body.project).toBe("Quay");
    expect(await set("quay")).toMatchObject({
      project: "Quay",
      pages: [{ id: built.pages[0].id, status: "unchanged" }],
    });
    expect(
      await (await signedJson(device, "POST", "/api/v1/issues/trackers", { project: "quay", key: "QUA" })).json(),
    ).toMatchObject({ project: "Quay" });
  });

  it("finds it by letters beyond A to Z too, and by an accent written on its own", async () => {
    const device = await createDevice();
    const other = await sessionCookie("viewer");
    for (const [name, asked] of [
      ["Études", "études"],
      ["Проект", "ПРОЕКТ"],
      ["Größe", "größe".toUpperCase().replace("SS", "ß")],
      ["ガイド", "ガイド".normalize("NFD")],
    ] as const) {
      expect(asked).not.toBe(name);
      await publish(device, PAGE, { project: name });
      await env.DB.prepare("update spaces set access = 'members' where name = ?").bind(name).run();
      const { body } = await publish(device, PAGE, { project: asked });
      expect(body.project).toBe(name);
      expect((await browserGet(`/a/${body.id}`, other.cookie)).status).toBe(404);
    }
  });

  it("says so when a move would only spell the project in another way, and takes the new spelling once nothing goes by the old", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const { id } = (await publish(device, PAGE, { project: "lockshop" })).body;
    const move = (to: object) => signedJson(device, "PATCH", `/api/v1/artifacts/${id}`, to);
    const refused = await move({ project: "Lockshop" });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      error: { code: "same_project", message: expect.stringMatching(/^The page is in lockshop already: /) },
    });
    const inBrowser = await browserPost(`/a/${id}/project`, owner.cookie, { csrf: owner.csrf, project: "Lockshop" });
    expect([inBrowser.status, await inBrowser.text()]).toEqual([
      409,
      expect.stringMatching(/^The page is in lockshop already: /),
    ]);
    // Its own spelling, or a place in the project as well, is a move as any other.
    expect((await move({ project: "lockshop" })).status).toBe(200);
    expect(await (await move({ project: "Lockshop", position: 1 })).json()).toMatchObject({
      project: "lockshop",
      position: 1,
    });
    // An update tells where the page is, not what was asked for.
    expect((await publish(device, PAGE, { id, project: "LOCKSHOP" })).body.project).toBe("lockshop");
    await move({ project: "Elsewhere" });
    expect(await (await move({ project: "Lockshop" })).json()).toMatchObject({ project: "Lockshop" });
  });

  it("brings a page back from the trash into the project that goes by its name by then", async () => {
    const device = await createDevice();
    const [owner, other] = [await sessionCookie("root"), await sessionCookie("viewer")];
    const files = { "index.html": `sha256:${await uploadBlob(device, "<p>set</p>")}` };
    const build = async () =>
      (
        await signedJson(device, "POST", "/api/v1/sets", {
          key: "berths",
          project: "wharf",
          files,
          pages: [{ key: "berths", title: "Berths", entry: "index.html" }],
        })
      ).json() as Promise<any>;
    const built = (await build()).pages[0].id as string;
    const top = (await publish(device, PAGE, { project: "wharf" })).body.id as string;
    const below = (await publish(device, PAGE, { parent: top })).body.id as string;
    // The last page of "wharf" goes to another spelling, which is then limited to its members.
    for (const id of [built, below])
      expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${id}`)).status).toBe(200);
    await signedJson(device, "PATCH", `/api/v1/artifacts/${top}`, { project: "Elsewhere" });
    expect(
      await (await signedJson(device, "PATCH", `/api/v1/artifacts/${top}`, { project: "Wharf" })).json(),
    ).toMatchObject({ project: "Wharf" });
    await browserPost("/projects/Wharf", owner.cookie, { csrf: owner.csrf, access: "members" });
    // By hand, and by a build that has the page again.
    expect(
      (await browserPost(`/settings/trash/pages/${below}/restore`, owner.cookie, { csrf: owner.csrf })).status,
    ).toBe(303);
    expect(await detail(below)).toMatchObject({ project: "Wharf" });
    expect((await build()).pages[0]).toMatchObject({ id: built, status: "restored" });
    expect(await detail(built)).toMatchObject({ project: "Wharf" });
    for (const id of [below, built]) expect((await browserGet(`/a/${id}`, other.cookie)).status).toBe(404);
  });

  it("shows a page with the way to it above, and its project's pages beside it", async () => {
    const device = await createDevice();
    const top = await publish(device, PAGE, { project: "TreeG", title: "Handbook" });
    const child = await publish(device, PAGE, { parent: top.body.id, title: "Chapter one" });
    const { cookie } = await sessionCookie("viewer");
    const page = await (await browserGet(`/a/${child.body.id}`, cookie)).text();
    expect(partOf(page, '<nav class="trail"')).toContain(`<a href="/a/${top.body.id}">Handbook</a>`);
    const beside = partOf(page, 'data-region="left"');
    expect(wordsOf(beside)).toContain("Handbook Chapter one");
    expect(beside).toMatch(new RegExp(`href="/a/${child.body.id}"[^>]* aria-current="true"`));
  });

  it("lets the owner move a page from the browser", async () => {
    const device = await createDevice();
    const a = await publish(device, PAGE, { project: "TreeH" });
    const b = await publish(device, PAGE, { project: "TreeH" });
    const { cookie, csrf } = await sessionCookie("root");
    expect((await browserPost(`/a/${b.body.id}/parent`, cookie, { csrf, parent: a.body.id })).status).toBe(303);
    expect((await detail(b.body.id)).parent).toBe(a.body.id);
    expect((await browserPost(`/a/${a.body.id}/parent`, cookie, { csrf, parent: b.body.id })).status).toBe(400);
    const viewer = await sessionCookie("viewer");
    expect(
      (await browserPost(`/a/${b.body.id}/parent`, viewer.cookie, { csrf: viewer.csrf, parent: "" })).status,
    ).not.toBe(303);
  });

  it("moves a page one place up or down from the browser, as far as there is one", async () => {
    const device = await createDevice();
    const ids: string[] = [];
    for (const title of ["One", "Two", "Three"])
      ids.push((await publish(device, PAGE, { project: "TreeJ", title })).body.id);
    const { cookie, csrf } = await sessionCookie("root");
    const places = async (dir: string) => {
      expect((await browserPost(`/a/${ids[2]}/order`, cookie, { csrf, dir })).status).toBe(303);
      return Promise.all(ids.map(async (id) => (await detail(id)).position));
    };
    expect(await places("up")).toEqual([1, 3, 2]);
    expect(await places("up")).toEqual([2, 3, 1]);
    expect(await places("up")).toEqual([2, 3, 1]);
    expect(await places("down")).toEqual([1, 3, 2]);
  });
});

describe("who rearranges a project", () => {
  it("lets the project's editors move its pages, and not its viewers or the editors of another project", async () => {
    const device = await createDevice();
    const a = await publish(device, PAGE, { project: "Edited" });
    const b = await publish(device, PAGE, { project: "Edited" });
    await publish(device, PAGE, { project: "Elsewhere" });
    const owner = await sessionCookie("root");
    const editor = await sessionCookie("viewer");
    const reader = await sessionCookie("viewer");
    const outsider = await sessionCookie("viewer");
    for (const [space, who, role] of [
      ["Edited", editor, "editor"],
      ["Edited", reader, "viewer"],
      ["Elsewhere", outsider, "editor"],
    ] as const) {
      expect(
        (await browserPost(`/projects/${space}/members`, owner.cookie, { csrf: owner.csrf, user: who.userId, role }))
          .status,
      ).toBe(303);
    }
    expect(
      (await browserPost(`/a/${b.body.id}/parent`, reader.cookie, { csrf: reader.csrf, parent: a.body.id })).status,
    ).toBe(403);
    expect(
      (await browserPost(`/a/${b.body.id}/parent`, outsider.cookie, { csrf: outsider.csrf, parent: a.body.id })).status,
    ).toBe(403);
    expect(
      (await browserPost(`/a/${b.body.id}/parent`, editor.cookie, { csrf: editor.csrf, parent: a.body.id })).status,
    ).toBe(303);
    expect((await detail(b.body.id)).parent).toBe(a.body.id);
    // An editor moves pages within the project; another project is the owner's call.
    expect(
      (await browserPost(`/a/${b.body.id}/project`, editor.cookie, { csrf: editor.csrf, project: "Elsewhere" })).status,
    ).not.toBe(303);
    const html = await (await browserGet(`/a/${b.body.id}?move=1`, editor.cookie)).text();
    expect(html).toContain(`action="/a/${b.body.id}/parent"`);
    expect(html).not.toContain(`action="/a/${b.body.id}/project"`);
  });
});

describe("who sees a project", () => {
  it("takes a name for the members-only one of two spellings, which older versions let in", async () => {
    const device = await createDevice();
    await publish(device, PAGE, { project: "Quarry" });
    await env.DB.prepare(
      "insert into spaces (name, access, created_at) values ('quarry', 'members', '2026-01-01')",
    ).run();
    expect(await detail((await publish(device, PAGE, { project: "QUARRY" })).body.id)).toMatchObject({
      project: "quarry",
    });
  });

  it("keeps a members-only project from viewers who are not members, and shows it to members and the owner", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, { project: "Secretive", title: "Plans" });
    const owner = await sessionCookie("root");
    const member = await sessionCookie("viewer");
    const stranger = await sessionCookie("viewer");

    expect(
      (
        await browserPost("/projects/Secretive", owner.cookie, {
          csrf: owner.csrf,
          description: "Not for all",
          access: "members",
        })
      ).status,
    ).toBe(303);
    expect(
      (
        await browserPost("/projects/Secretive/members", owner.cookie, {
          csrf: owner.csrf,
          user: member.userId,
          role: "viewer",
        })
      ).status,
    ).toBe(303);

    for (const who of [owner, member]) {
      expect((await browserGet(`/a/${page.body.id}`, who.cookie)).status).toBe(200);
      expect((await browserGet(`/a/${page.body.id}/token`, who.cookie)).status).toBe(200);
      expect(await (await browserGet("/", who.cookie)).text()).toContain("Plans");
    }
    expect((await browserGet(`/a/${page.body.id}`, stranger.cookie)).status).toBe(404);
    expect((await browserGet(`/a/${page.body.id}/token`, stranger.cookie)).status).toBe(404);
    const list = await (await browserGet("/", stranger.cookie)).text();
    expect(list).not.toContain("Plans");
    expect(list).not.toContain("Secretive");
    const project = await browserGet("/p/Secretive", stranger.cookie);
    expect(project.status).toBe(404);
    expect(await project.text()).not.toContain("Plans");

    const row = await env.DB.prepare("select description, access from spaces where name = 'Secretive'").first();
    expect(row).toEqual({ description: "Not for all", access: "members" });
  });

  it("shows others a members-only project like one that does not exist", async () => {
    const device = await createDevice();
    const kept = (await publish(device, PAGE, { project: "Boathouse", title: "Spare keys", labels: ["plan"] })).body.id;
    const moved = (await publish(device, PAGE, { project: "Boathouse", title: "Tide table" })).body.id;
    await signedJson(device, "PATCH", `/api/v1/artifacts/${moved}`, { project: "Jetty" });
    await signedJson(device, "POST", "/api/v1/issues", { project: "Boathouse", key: "BOAT", title: "Oil the locks" });
    const owner = await sessionCookie("root");
    const settings = { csrf: owner.csrf, access: "members", description: "Where the spare oars are" };
    await browserPost("/projects/Boathouse", owner.cookie, settings);
    const stranger = await sessionCookie("viewer");
    const shown = async (path: string, project: string) => {
      const answer = await browserGet(path.replace("*", project), stranger.cookie);
      const said = `${answer.status} ${answer.headers.get("location")} ${await answer.text()}`;
      return said.replace(/ nonce="[^"]+"/g, "").replaceAll(project, "it");
    };
    expect((await browserGet(`/a/${moved}`, stranger.cookie)).status).toBe(200);
    for (const path of [
      "/p/*",
      "/p/*/pages?pages.label=plan",
      "/p/*/issues",
      "/p/*/pulse",
      "/activity?project=*",
      "/?project=*",
      "/?label=plan&project=*",
    ])
      expect(await shown(path, "Boathouse"), path).toBe(await shown(path, "Nowhere"));
    expect(await shown("/activity?project=*", "Boathouse")).toMatch(/^404 /);
    for (const [kind, name] of [
      ["project", "Boathouse"],
      ["project", "Nowhere"],
      ["page", kept],
      ["page", "nowhere"],
    ])
      expect((await browserPost("/watch", stranger.cookie, { csrf: stranger.csrf, [kind]: name })).status).toBe(404);
  });

  it("lets only the owner change a project's settings", async () => {
    const device = await createDevice();
    await publish(device, PAGE, { project: "Guarded" });
    const viewer = await sessionCookie("viewer");
    expect((await browserGet("/projects/Guarded", viewer.cookie)).status).not.toBe(200);
    expect(
      (await browserPost("/projects/Guarded", viewer.cookie, { csrf: viewer.csrf, access: "members" })).status,
    ).not.toBe(303);
    const owner = await sessionCookie("root");
    expect((await browserGet("/projects/Guarded", owner.cookie)).status).toBe(200);
    expect(
      (
        await browserPost(
          "/projects/Guarded",
          owner.cookie,
          { csrf: owner.csrf, access: "members" },
          "https://evil.example",
        )
      ).status,
    ).not.toBe(303);
  });
});
