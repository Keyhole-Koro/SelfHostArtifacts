import { describe, expect, it } from "@artifact/testing";
import { changeableBy, visibleTo } from "../src/access/access.ts";
import { first, sql } from "../src/core/sql.ts";
import type { Actor } from "../src/core/work.ts";
import type { MacroData } from "../src/render/macros.ts";
import {
  browserGet,
  browserPost,
  contentSrc,
  createDevice,
  ORIGIN,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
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
        [`/a/${child}`, "/?project=Pier"].map(async (path) =>
          offers.test(await (await browserGet(path, owner.cookie)).text()),
        ),
      );
    expect(await offered()).toEqual([true, true]);
    await env.DB.prepare("update sessions set session_kind = 'device' where user_id = ?").bind(owner.userId).run();
    expect(await offered()).toEqual([false, false]);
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
    const list = await (await browserGet("/?project=Hush", other.cookie)).text();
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

  it("let everyone view but only the listed people change a page", async () => {
    const { owner, editor, other, parent, child } = await setup("Frozen");
    await browserPost(`/a/${parent}/access`, owner.cookie, { csrf: owner.csrf, restriction: "edit" });
    await browserPost(`/a/${parent}/access/people`, owner.cookie, {
      csrf: owner.csrf,
      user: editor.userId,
      can: "edit",
    });
    expect(await sees(other, child)).toBe(true);
    expect((await browserPost(`/a/${child}/labels`, other.cookie, { csrf: other.csrf, add: "x" })).status).toBe(403);
    expect((await browserPost(`/a/${child}/labels`, editor.cookie, { csrf: editor.csrf, add: "x" })).status).toBe(303);
    // The owner, whom nothing keeps out, is not among those to let in.
    const toLetIn = await (await browserGet(`/a/${parent}`, owner.cookie)).text();
    expect(toLetIn).toContain(`<option value="${other.userId}">`);
    expect(toLetIn).not.toContain(`<option value="${owner.userId}">`);
    const forOther = await (await browserGet(`/a/${child}`, other.cookie)).text();
    expect(forOther).toMatch(/class="badge public"[^>]*>\s*restricted\s*</);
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
    expect((await browserPost(`/a/${child}/labels`, editor.cookie, { csrf: editor.csrf, add: "y" })).status).toBe(403);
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
    // The comment box suggests only the people who may see it.
    const page = await (await browserGet(`/a/${child}`, editor.cookie)).text();
    const people = JSON.parse(/const people = (\[.*?\]);/.exec(page)![1]!) as { id: string }[];
    expect(people.map((p) => p.id)).toContain(editor.userId);
    expect(people.map((p) => p.id)).not.toContain(other.userId);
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

  it("hold for a page that comes back from the trash, whatever became of the pages above it", async () => {
    const { device, owner, editor, other, reader, parent, child } = await setup("Back");
    const under = async (id: string) => (await publish(device, PAGE, { parent: id, title: "Below" })).body.id as string;
    const trash = async (...ids: string[]) => {
      for (const id of ids) expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${id}`)).status).toBe(200);
    };
    const restore = async (id: string) => {
      expect((await browserPost(`/settings/trash/${id}/restore`, owner.cookie, { csrf: owner.csrf })).status).toBe(303);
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
