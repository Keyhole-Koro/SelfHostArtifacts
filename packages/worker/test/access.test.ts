import { describe, expect, it } from "@codesk/testing";
import { changeableBy, visibleTo } from "../src/access/access.ts";
import { first, sql } from "../src/core/sql.ts";
import type { Actor } from "../src/core/work.ts";
import { app } from "../src/index.ts";
import type { MacroData } from "../src/render/macros.ts";
import {
  browserGet,
  browserPost,
  contentSrc,
  createDevice,
  frameSrcOf,
  ORIGIN,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
  tokenOf,
} from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

type Who = { cookie: string; csrf: string; userId: string };
const PAGE = { "index.html": "<p>plan</p>" };

/** A project with an editor and a reader, a parent page and a child under it. */
async function setup(name: string) {
  const device = await createDevice();
  const owner = await sessionCookie("root");
  const editor = await sessionCookie("viewer");
  const other = await sessionCookie("viewer");
  const reader = await sessionCookie("viewer");
  const parent = (await publish(device, PAGE, { project: name, title: `${name} salaries`, text: "salary bands" })).body
    .id as string;
  const child = (await publish(device, PAGE, { parent, title: `${name} details`, text: "salary details" })).body
    .id as string;
  for (const who of [editor, other])
    await browserPost(`/projects/${name}/members`, owner.cookie, {
      csrf: owner.csrf,
      user: who.userId,
      role: "editor",
    });
  return { device, owner, editor, other, reader, parent, child };
}

const sees = async (who: Who, id: string) => (await browserGet(`/a/${id}`, who.cookie)).status === 200;

describe("a session that only looks", () => {
  it("is offered nothing to do, on a page or in a project", async () => {
    const { owner, child } = await setup("Pier");
    // Everything that changes something is a form or leads to the editor. Signing out is all that is left.
    const offers = /<form method="post" action="(?!\/auth\/logout")|href="\/a\/\w+\/edit"/;
    const offered = () =>
      Promise.all(
        [`/a/${child}?about=1`, `/a/${child}?comments=1`, "/activity?project=Pier"].map(async (path) =>
          offers.test(await (await browserGet(path, owner.cookie)).text()),
        ),
      );
    expect(await offered()).toEqual([true, true, true]);
    await env.DB.prepare("update sessions set session_kind = 'device' where user_id = ?").bind(owner.userId).run();
    expect(await offered()).toEqual([false, false, false]);
  });
});

describe("page restrictions", () => {
  it("hide a page and the pages under it from everyone not listed, everywhere", async () => {
    const { device, owner, editor, reader, other, parent, child } = await setup("Hush");
    expect(
      (await browserPost(`/a/${parent}/access`, editor.cookie, { csrf: editor.csrf, restriction: "view" })).status,
    ).toBe(303);
    await browserPost(`/a/${parent}/access/people`, editor.cookie, {
      csrf: editor.csrf,
      user: reader.userId,
      can: "view",
    });
    // The one who restricted it, the owner and the person let in see both pages; the other editor neither.
    for (const who of [editor, owner, reader])
      expect([await sees(who, parent), await sees(who, child)]).toEqual([true, true]);
    expect([await sees(other, parent), await sees(other, child)]).toEqual([false, false]);
    expect((await browserGet(`/a/${child}/token`, other.cookie)).status).toBe(404);
    // Nor in the list, the tree, search, a label's pages or the activity.
    const list = await (await browserGet("/p/Hush/pages", other.cookie)).text();
    expect(list).not.toContain(`/a/${parent}`);
    expect(list).not.toContain(`/a/${child}`);
    const all = await (await browserGet("/", other.cookie)).text();
    expect(all).not.toContain("Hush salaries");
    expect(await (await browserGet(`/search?q=salary`, other.cookie)).text()).not.toContain("Hush");
    expect(await (await browserGet("/activity", other.cookie)).text()).not.toContain("Hush");
    expect(await (await browserGet(`/search?q=salary`, reader.cookie)).text()).toContain("Hush salaries");
    // A page that lists its project's pages leaves them out for him.
    const hub = await publish(
      device,
      { "index.md": "# Hub\n\n{{recent}}\n" },
      { entry: "index.md", project: "Hush", title: "Hub" },
    );
    const res = await SELF.fetch(
      `${ORIGIN}${(await contentSrc(hub.body.id, other.cookie)).replace(/doc\.html$/, "macros.json")}`,
    );
    expect(((await res.json()) as MacroData).recent?.map((p) => p.title)).toEqual(["Hub"]);
    // Agents act for the owner and still see the page.
    expect((await signedFetch(device, "GET", `/api/v1/artifacts/${child}`)).status).toBe(200);
  });

  it("hold from the first moment for a page that is published closed, until the owner lets somebody in", async () => {
    const { device, owner, editor, reader } = await setup("Quiet");
    const words = { title: "Quiet wages", labels: ["pay"], closed: true };
    const { status, body } = await publish(device, { "index.html": "<p>salary</p>" }, { ...words, project: "Quiet" });
    expect(status).toBe(201);
    expect([await sees(owner, body.id), await sees(editor, body.id)]).toEqual([true, false]);
    expect(await (await browserGet("/activity", editor.cookie)).text()).not.toContain("Quiet wages");
    // The next version changes nothing about that.
    const next = await publish(device, { "index.html": "<p>pay</p>" }, { title: "Quiet wages", id: body.id });
    expect(next.body.version).toBe(2);
    expect(await sees(editor, body.id)).toBe(false);
    const detail = await signedFetch(device, "GET", `/api/v1/artifacts/${body.id}`);
    expect(await detail.json()).toMatchObject({ restriction: "view", labels: ["pay"] });
    const letIn = { csrf: owner.csrf, user: reader.userId, can: "view" };
    await browserPost(`/a/${body.id}/access/people`, owner.cookie, letIn);
    expect([await sees(reader, body.id), await sees(editor, body.id)]).toEqual([true, false]);
  });

  it("let everyone view but only the listed people change a page", async () => {
    const { owner, editor, other, parent, child } = await setup("Frozen");
    await browserPost(`/a/${parent}/access`, owner.cookie, { csrf: owner.csrf, restriction: "edit" });
    await browserPost(`/a/${parent}/access/people`, owner.cookie, {
      csrf: owner.csrf,
      user: editor.userId,
      can: "edit",
    });
    expect(await sees(other, child)).toBe(true);
    const label = async (who: Who, labels: string) =>
      (await browserPost(`/a/${child}/labels`, who.cookie, { csrf: who.csrf, labels })).status;
    expect([await label(other, "x"), await label(editor, "x")]).toEqual([403, 303]);
    // The owner, whom nothing keeps out, is not among those to let in.
    const toLetIn = await (await browserGet(`/a/${parent}?access=1`, owner.cookie)).text();
    expect(toLetIn).toContain(`<option value="${other.userId}">`);
    expect(toLetIn).not.toContain(`<option value="${owner.userId}">`);
    const forOther = await (await browserGet(`/a/${child}`, other.cookie)).text();
    expect(forOther).toContain(`href="/a/${child}?access=1">Limited</a>`);
    // Nobody can lock themselves out, and only people who may see the project can be let in.
    expect(
      (await browserPost(`/a/${parent}/access/remove`, editor.cookie, { csrf: editor.csrf, user: editor.userId }))
        .status,
    ).toBe(400);
    const outsider = await sessionCookie("viewer");
    await browserPost("/projects/Frozen", owner.cookie, { csrf: owner.csrf, access: "members" });
    expect(
      (
        await browserPost(`/a/${parent}/access/people`, owner.cookie, {
          csrf: owner.csrf,
          user: outsider.userId,
          can: "edit",
        })
      ).status,
    ).toBe(400);
    // A page cannot be put under one its mover may not change.
    const free = (await publish(await createDevice(), PAGE, { project: "Frozen", title: "Free" })).body.id as string;
    expect((await browserPost(`/a/${free}/parent`, other.cookie, { csrf: other.csrf, parent })).status).toBe(403);
    expect((await browserPost("/new", other.cookie, { csrf: other.csrf, parent, title: "Under" })).status).toBe(403);
    // Taken off, somebody reads it like everyone else.
    const { csrf, cookie } = owner;
    expect((await browserPost(`/a/${parent}/access/remove`, cookie, { csrf, user: editor.userId })).status).toBe(303);
    expect(await label(editor, "y")).toBe(403);
  });

  it("tell only the people who may see the page", async () => {
    const { device, owner, editor, other, parent, child } = await setup("Quiet");
    for (const who of [editor, other]) await browserPost("/watch", who.cookie, { csrf: who.csrf, project: "Quiet" });
    await browserPost(`/a/${parent}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    await browserPost(`/a/${parent}/access/people`, owner.cookie, {
      csrf: owner.csrf,
      user: editor.userId,
      can: "edit",
    });
    await publish(device, PAGE, { id: child, title: "Quiet details" });
    const told = async (who: Who) =>
      (await env.DB.prepare(
        "select count(*) as n from notifications n join activity v on v.id = n.activity_id where n.user_id = ? and v.artifact_id = ?",
      )
        .bind(who.userId, child)
        .first<{ n: number }>())!.n;
    expect(await told(editor)).toBe(1);
    expect(await told(other)).toBe(0);
    // Only those who may see it are offered to be named in a comment, and nobody is offered their own name.
    const namesFor = async (who: Who) =>
      /data-names="([^"]*)"/.exec(await (await browserGet(`/a/${child}?comments=1`, who.cookie)).text())![1]!;
    expect(await namesFor(owner)).toContain(editor.userId);
    expect(await namesFor(owner)).not.toContain(other.userId);
    expect(await namesFor(editor)).toContain(owner.userId);
    expect(await namesFor(editor)).not.toContain(editor.userId);
    expect(await namesFor(editor)).not.toContain(other.userId);
  });

  it("are asked at every address of a page, also of somebody who was taken off while it was open", async () => {
    const { owner, editor: sam, child } = await setup("Asked");
    const token = tokenOf(await frameSrcOf(await browserGet(`/a/${child}`, sam.cookie)));
    await browserPost(`/a/${child}/comments`, sam.cookie, { csrf: sam.csrf, body: "Mine" });
    const comment = await first<{ id: string }>(env.DB, sql`select id from comments where artifact_id = ${child}`);
    await browserPost(`/a/${child}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    const addresses = app.routes
      .filter(({ method, path }) => method !== "ALL" && path.startsWith("/a/:id"))
      .map(({ method, path }) => `${method} ${path}`);
    expect(addresses.length).toBeGreaterThan(20);
    const let_in: string[] = [];
    for (const address of new Set([...addresses, "POST /watch"])) {
      const [method, path] = address.split(" ") as [string, string];
      const at = path
        .replace(":id", child)
        .replace(":cid", comment!.id)
        .replace(/:\w+(\{.*?\})?/g, "1");
      // As a form, and as what a script sends, for those that take only that.
      const form = { csrf: sam.csrf, page: child, user: sam.userId, can: "edit" };
      let res = method === "GET" ? await browserGet(at, sam.cookie) : await browserPost(at, sam.cookie, form);
      if (method !== "GET" && res.status === 403)
        res = await SELF.fetch(ORIGIN + at, {
          method,
          headers: { cookie: sam.cookie, origin: ORIGIN, "x-csrf": sam.csrf, "content-type": "application/json" },
          body: JSON.stringify({ token }),
          redirect: "manual",
        });
      if (res.status !== 403 && res.status !== 404) let_in.push(address);
    }
    // This one only takes away that Sam was editing.
    expect(let_in).toEqual(["DELETE /a/:id/presence"]);
  });

  it("decide what is embedded in another page", async () => {
    const { device, owner, reader } = await setup("Embedded");
    const markdown = async (text: string) =>
      (await publish(device, { "index.md": text }, { entry: "index.md", project: "Embedded" })).body.id as string;
    const plan = await markdown("Secret plan");
    const hub = await markdown(`{{include /a/${plan}}}`);
    await browserPost(`/a/${plan}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    const included = async (who: Who) => {
      const macros = (await contentSrc(hub, who.cookie)).replace(/doc\.html$/, "macros.json");
      return Object.values(((await (await browserGet(macros)).json()) as MacroData).include ?? {});
    };
    expect(JSON.stringify(await included(owner))).toContain("Secret plan");
    expect(await included(reader)).toEqual([{ error: "elsewhere" }]);
  });

  it("decide which pages an open page names, in the tree and among those that link to it", async () => {
    const { device, owner, reader, parent } = await setup("Named");
    const shut = (await publish(device, PAGE, { project: "Named", title: "Payroll", links: [parent] })).body
      .id as string;
    const seen = async () => (await browserGet(`/a/${parent}?about=1`, reader.cookie)).text();
    expect(await seen()).toContain("Linked from");
    await browserPost(`/a/${shut}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    expect(await seen()).not.toContain("Payroll");
    expect(await seen()).not.toContain("Linked from");
  });

  it("leave everybody the lesser of two rights when the page above goes to the trash", async () => {
    const { device, owner, editor, parent, child } = await setup("Lesser");
    for (const [id, can] of [
      [parent, "view"],
      [child, "edit"],
    ] as const) {
      await browserPost(`/a/${id}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
      await browserPost(`/a/${id}/access/people`, owner.cookie, { csrf: owner.csrf, user: editor.userId, can });
    }
    expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${parent}`)).status).toBe(200);
    expect(await sees(editor, child)).toBe(true);
    const label = await browserPost(`/a/${child}/labels`, editor.cookie, { csrf: editor.csrf, label: "draft" });
    expect(label.status).toBe(403);
  });

  it("stay on the pages under a restricted page when it goes to the trash", async () => {
    const { device, owner, editor, other, parent, child } = await setup("Kept");
    await browserPost(`/a/${parent}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    await browserPost(`/a/${parent}/access/people`, owner.cookie, {
      csrf: owner.csrf,
      user: editor.userId,
      can: "view",
    });
    expect((await signedFetch(device as TestDevice, "DELETE", `/api/v1/artifacts/${parent}`)).status).toBe(200);
    expect(await sees(other, child)).toBe(false);
    expect(await sees(editor, child)).toBe(true);
    const row = await env.DB.prepare("select restriction from artifacts where id = ?")
      .bind(child)
      .first<{ restriction: string }>();
    expect(row!.restriction).toBe("view");
    const detail = (await (await signedFetch(device, "GET", `/api/v1/artifacts/${child}`)).json()) as {
      restriction: string;
      parent: string | null;
    };
    expect(detail).toMatchObject({ restriction: "view", parent: null });
  });

  it("go along with a page that an agent moves, and not with one that the owner moves", async () => {
    const { device, owner, editor, other, parent, child } = await setup("Carried");
    const move = async (to: object) =>
      (await signedJson(device, "PATCH", `/api/v1/artifacts/${child}`, to)).json() as Promise<object>;
    await browserPost(`/a/${parent}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    const let_in = { csrf: owner.csrf, user: editor.userId, can: "view" };
    await browserPost(`/a/${parent}/access/people`, owner.cookie, let_in);
    const inside = (await publish(device, PAGE, { parent, title: "Beside" })).body.id;
    expect(await move({ parent: inside })).toMatchObject({ parent: inside, restriction: null });
    expect(await move({ parent: null })).toMatchObject({ parent: null, restriction: "view" });
    expect([await sees(editor, child), await sees(other, child)]).toEqual([true, false]);
    // Publishing moves pages as well.
    expect((await publish(device, PAGE, { id: inside, title: "Beside", project: "Carried away" })).status).toBe(200);
    expect([await sees(editor, inside), await sees(other, inside)]).toEqual([true, false]);
    const below = (await publish(device, PAGE, { parent, title: "Below" })).body.id;
    await browserPost(`/a/${below}/parent`, owner.cookie, { csrf: owner.csrf, parent: "" });
    expect(await sees(other, below)).toBe(true);
  });

  it("keep an agent from taking a page out of a project for members to where others see it", async () => {
    const { device, owner, editor, reader, child } = await setup("Members");
    const member = { csrf: owner.csrf, user: reader.userId, role: "viewer" };
    for (const project of ["Members", "Cabin", "Galley"]) {
      await publish(device, PAGE, { project, title: "First" });
      await browserPost(`/projects/${project}`, owner.cookie, { csrf: owner.csrf, access: "members" });
    }
    await browserPost("/projects/Cabin/members", owner.cookie, member);
    const move = async (project: string | null) =>
      (await signedJson(device, "PATCH", `/api/v1/artifacts/${child}`, { project })).status;
    await publish(device, PAGE, { project: "Deck", title: "Open to all" });
    expect([await move("Deck"), await move(null), await move("Cabin")]).toEqual([403, 403, 403]);
    expect((await publish(device, PAGE, { id: child, title: "Child", project: "Deck" })).status).toBe(403);
    expect([await move("Galley"), await sees(editor, child)]).toEqual([200, false]);
    await browserPost(`/a/${child}/project`, owner.cookie, { csrf: owner.csrf, project: "Deck" });
    expect(await sees(editor, child)).toBe(true);
  });

  it("hold for the pages under a page that comes back from the trash, which stand under it again", async () => {
    const { device, owner, editor, other, parent, child } = await setup("Again");
    await browserPost(`/a/${parent}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    await browserPost(`/a/${parent}/access/people`, owner.cookie, {
      csrf: owner.csrf,
      user: editor.userId,
      can: "view",
    });
    expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${parent}`)).status).toBe(200);
    await browserPost(`/settings/trash/pages/${parent}/restore`, owner.cookie, { csrf: owner.csrf });
    const detail = (await (await signedFetch(device, "GET", `/api/v1/artifacts/${child}`)).json()) as {
      parent: string | null;
    };
    expect(detail.parent).toBe(parent);
    expect([await sees(editor, child), await sees(other, child)]).toEqual([true, false]);
    // What it took over on its way up it keeps: opening the page above opens nothing that was closed meanwhile.
    await browserPost(`/a/${parent}/access`, owner.cookie, { csrf: owner.csrf, restriction: "" });
    expect([await sees(other, parent), await sees(other, child)]).toEqual([true, false]);
  });

  it("hold for a page that comes back from the trash, whatever became of the pages above it", async () => {
    const { device, owner, editor, other, reader, parent, child } = await setup("Back");
    const under = async (id: string) => (await publish(device, PAGE, { parent: id, title: "Below" })).body.id as string;
    const trash = async (...ids: string[]) => {
      for (const id of ids) expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${id}`)).status).toBe(200);
    };
    const restore = async (id: string) => {
      expect(
        (await browserPost(`/settings/trash/pages/${id}/restore`, owner.cookie, { csrf: owner.csrf })).status,
      ).toBe(303);
      return (await (await signedFetch(device, "GET", `/api/v1/artifacts/${id}`)).json()) as {
        parent: string | null;
        project: string;
      };
    };
    // parent, for the editor and the reader only > child, which only the editor changes > the pages below.
    await browserPost(`/a/${parent}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    for (const [who, can] of [
      [editor, "edit"],
      [reader, "view"],
    ] as const)
      await browserPost(`/a/${parent}/access/people`, owner.cookie, { csrf: owner.csrf, user: who.userId, can });
    await browserPost(`/a/${child}/access`, owner.cookie, { csrf: owner.csrf, restriction: "edit" });
    await browserPost(`/a/${child}/access/people`, owner.cookie, {
      csrf: owner.csrf,
      user: editor.userId,
      can: "edit",
    });
    const [one, two, three] = [await under(child), await under(child), await under(child)];
    const allowed = (id: string) =>
      Promise.all(
        [editor, reader, other].map(({ userId }) => {
          const who: Actor = { type: "user", id: userId, name: "", role: "viewer" };
          return first(
            env.DB,
            sql`select ${visibleTo(who)} as view, ${changeableBy(who)} as edit from artifacts a where a.id = ${id}`,
          );
        }),
      );
    const before = await allowed(one);
    expect(before).toEqual([
      { view: 1, edit: 1 },
      { view: 1, edit: 0 },
      { view: 0, edit: 0 },
    ]);
    // The page it was under is in the trash: it comes back under the one above that.
    await trash(one, two, child);
    expect(await restore(one)).toMatchObject({ parent });
    expect(await allowed(one)).toEqual(before);
    // Nothing above it is left: it comes back at the top.
    await trash(one, parent);
    for (const id of [one, two]) {
      expect(await restore(id)).toMatchObject({ parent: null });
      expect(await allowed(id)).toEqual(before);
    }
    // The page it was under went to another project: it stays in the one it was in.
    await restore(parent);
    await restore(child);
    await signedJson(device, "PATCH", `/api/v1/artifacts/${three}`, { parent: child });
    await signedJson(device, "PATCH", `/api/v1/artifacts/${child}`, { parent });
    await trash(three);
    await signedJson(device, "PATCH", `/api/v1/artifacts/${child}`, { project: "Elsewhere" });
    expect(await restore(three)).toMatchObject({ project: "Back", parent });
    expect(await allowed(three)).toEqual(before);
  });
});
