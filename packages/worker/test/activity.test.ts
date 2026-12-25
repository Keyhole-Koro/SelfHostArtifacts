import { describe, expect, it } from "@artifact/testing";
import {
  browserGet,
  browserPost,
  createDevice,
  ORIGIN,
  publish,
  sessionCookie,
  signedJson,
  uploadBlob,
} from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

const PAGE = { "index.html": "<p>hi</p>" };

async function inbox(
  userId: string,
): Promise<{ kind: string; reason: string; artifact_id: string; read_at: string | null }[]> {
  const { results } = await env.DB.prepare(
    "select v.kind, n.reason, v.artifact_id, n.read_at from notifications n join activity v on v.id = n.activity_id where n.user_id = ? order by n.created_at",
  )
    .bind(userId)
    .all<{ kind: string; reason: string; artifact_id: string; read_at: string | null }>();
  return results;
}

describe("activity and notifications", () => {
  it("tells the people watching a page about its changes, not the one who made them, and counts them on the bell", async () => {
    const device = await createDevice("laptop");
    const page = await publish(device, PAGE, { title: "Watched page" });
    const alice = await sessionCookie("viewer");
    expect((await browserPost("/watch", alice.cookie, { csrf: alice.csrf, page: page.body.id })).status).toBe(303);
    await publish(device, PAGE, { id: page.body.id, title: "Watched page" });
    expect(await inbox(alice.userId)).toEqual([
      expect.objectContaining({ kind: "updated", reason: "watching", artifact_id: page.body.id }),
    ]);
    const home = await (await browserGet("/", alice.cookie)).text();
    expect(home).toContain('class="count quiet">1<');
    // Her own comment does not come back to her.
    const comment = (who: typeof alice) =>
      browserPost(`/a/${page.body.id}/comments`, who.cookie, { csrf: who.csrf, body: "Looks good" });
    expect((await comment(alice)).status).toBe(303);
    expect((await inbox(alice.userId)).length).toBe(1);
    // Whoever writes one watches the page from then on.
    const kim = await sessionCookie("viewer");
    expect((await comment(kim)).status).toBe(303);
    await publish(device, PAGE, { id: page.body.id, title: "Watched page" });
    expect(await inbox(kim.userId)).toEqual([expect.objectContaining({ kind: "updated", reason: "watching" })]);
  });

  it("tells of what somebody saves an hour later once more, and of what they save in one sitting once", async () => {
    const [owner, sam] = [await sessionCookie("root"), await sessionCookie("viewer")];
    const page = await publish(await createDevice(), { "index.md": "a" }, { entry: "index.md" });
    await browserPost("/watch", sam.cookie, { csrf: sam.csrf, page: page.body.id });
    const save = async (base_version: number, markdown: string) => {
      const res = await SELF.fetch(`${ORIGIN}/a/${page.body.id}/edit`, {
        method: "POST",
        headers: { cookie: owner.cookie, origin: ORIGIN, "x-csrf": owner.csrf, "content-type": "application/json" },
        body: JSON.stringify({ base_version, title: "T", markdown, autosave: true }),
      });
      expect(res.status).toBe(200);
    };
    await save(1, "b");
    await save(2, "c");
    expect((await inbox(sam.userId)).length).toBe(1);
    // It came up again with the second one. Whoever opens the page then has read it.
    await browserGet(`/a/${page.body.id}`, sam.cookie);
    expect((await inbox(sam.userId)).map(({ read_at }) => read_at === null)).toEqual([false]);
    // An hour goes by. All else is long ago, so that it is the time since the last save that counts.
    await env.DB.prepare("update activity set at = iif(kind = 'updated', ?, '2020-01-01') where artifact_id = ?")
      .bind(new Date(Date.now() - 36e5).toISOString(), page.body.id)
      .run();
    await save(3, "d");
    expect((await inbox(sam.userId)).length).toBe(2);
  });

  it("tells whoever a comment names, and the people in a thread about replies, if they may see the page", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, { project: "Mentioned", title: "Plan" });
    const owner = await sessionCookie("root");
    const bob = await sessionCookie({ userId: await namedUser("Bob Tanaka") });
    const carol = await sessionCookie({ userId: await namedUser("Carol Ito") });
    const res = await browserPost(`/a/${page.body.id}/comments`, owner.cookie, {
      csrf: owner.csrf,
      body: "@Bob Tanaka and @Carol Ito, please look",
      mentions: `${bob.userId},${carol.userId}`,
    });
    expect(res.status).toBe(303);
    expect((await inbox(bob.userId)).map((n) => n.reason)).toEqual(["mentioned"]);
    // Once the project is members only, Carol (not a member) is no longer told.
    await browserPost("/projects/Mentioned", owner.cookie, { csrf: owner.csrf, access: "members" });
    await browserPost("/projects/Mentioned/members", owner.cookie, {
      csrf: owner.csrf,
      user: bob.userId,
      role: "viewer",
    });
    const thread = (await env.DB.prepare("select id from comments where artifact_id = ? and reply_to is null")
      .bind(page.body.id)
      .first<{ id: string }>())!.id;
    await browserPost(`/a/${page.body.id}/comments`, owner.cookie, {
      csrf: owner.csrf,
      body: "@Carol Ito ping",
      mentions: carol.userId,
    });
    expect((await inbox(carol.userId)).length).toBe(1);
    // Bob replies; the owner, who started the thread, hears about it.
    await browserPost(`/a/${page.body.id}/comments`, bob.cookie, { csrf: bob.csrf, body: "Done", reply_to: thread });
    expect((await inbox(owner.userId)).map((n) => [n.kind, n.reason])).toContainEqual(["replied", "thread"]);
    // An agent's reply that resolves the thread tells its people too.
    await signedJson(device, "POST", `/api/v1/artifacts/${page.body.id}/comments`, {
      body: "Fixed",
      reply_to: thread,
      resolve: true,
    });
    const told = (await inbox(bob.userId)).map((n) => n.kind);
    expect(told).toEqual(expect.arrayContaining(["replied", "resolved"]));
    // That it is open again is no news.
    await browserPost(`/a/${page.body.id}/comments/${thread}/resolve`, owner.cookie, {
      csrf: owner.csrf,
      resolved: "0",
    });
    expect((await inbox(bob.userId)).length).toBe(told.length);
  });

  it("lists, opens and clears notifications, and shows activity only on pages one may see", async () => {
    const device = await createDevice();
    const open = await publish(device, PAGE, { project: "FeedOpen", title: "Open news" });
    const shut = await publish(device, PAGE, { project: "FeedShut", title: "Shut news" });
    const owner = await sessionCookie("root");
    await browserPost("/projects/FeedShut", owner.cookie, { csrf: owner.csrf, access: "members" });
    const dave = await sessionCookie("viewer");
    await browserPost("/watch", dave.cookie, { csrf: dave.csrf, project: "FeedOpen" });
    await publish(device, PAGE, { project: "FeedOpen", title: "Second open page" });
    const list = await (await browserGet("/notifications", dave.cookie)).text();
    expect(list).toContain("Second open page");
    const nid = /\/notifications\/([0-9a-z]{16})\/open/.exec(list)![1];
    const opened = await browserGet(`/notifications/${nid}/open`, dave.cookie);
    expect(opened.status).toBe(303);
    expect((await inbox(dave.userId))[0]!.read_at).not.toBeNull();
    const feed = await (await browserGet("/activity", dave.cookie)).text();
    expect(feed).toContain(`/a/${open.body.id}`);
    expect(feed).not.toContain(`/a/${shut.body.id}`);
    await publish(device, PAGE, { project: "FeedOpen", title: "Third open page" });
    const unread = async () => (await inbox(dave.userId)).filter((n) => !n.read_at).length;
    expect(await unread()).toBe(1);
    await browserPost("/notifications/read", dave.cookie, { csrf: dave.csrf });
    expect(await unread()).toBe(0);
  });

  it("tells a person once, for the most direct reason, and that they are named only if the text still names them", async () => {
    const { id } = (await publish(await createDevice(), PAGE)).body;
    const owner = await sessionCookie("root");
    const robin = await sessionCookie({ userId: await namedUser("Robin Park") });
    // Whoever comments on a page watches it from then on.
    const asked = await browserPost(`/a/${id}/comments`, robin.cookie, { csrf: robin.csrf, body: "Is this still so?" });
    const reply_to = asked.headers.get("location")!.split("#c-")[1]!;
    const say = (form: Record<string, string>) =>
      browserPost(`/a/${id}/comments`, owner.cookie, { csrf: owner.csrf, mentions: robin.userId, ...form });
    await say({ body: "It is, @Robin Park", reply_to });
    await say({ body: "Since the spring", reply_to });
    await say({ body: "Another matter" });
    const reasons = (await inbox(robin.userId)).map(({ reason }) => reason);
    expect(reasons.sort()).toEqual(["mentioned", "thread", "watching"]);
  });

  it("marks read what somebody has seen of a page or opened, and nothing of anybody else", async () => {
    const device = await createDevice();
    const { id } = (await publish(device, PAGE)).body;
    const [sam, alex] = [await sessionCookie("viewer"), await sessionCookie("viewer")];
    for (const { cookie, csrf } of [sam, alex]) await browserPost("/watch", cookie, { csrf, page: id });
    await publish(device, PAGE, { id });
    await signedJson(device, "POST", `/api/v1/artifacts/${id}/comments`, { body: "Please look" });
    const unread = async ({ userId }: { userId: string }) =>
      (await inbox(userId)).flatMap((n) => (n.read_at ? [] : [n.kind])).sort();
    expect([await unread(sam), await unread(alex)]).toEqual(Array(2).fill(["commented", "updated"]));
    await browserGet(`/a/${id}`, sam.cookie);
    expect(await unread(sam)).toEqual(["commented"]);
    await browserGet(`/a/${id}?comments=1`, sam.cookie);
    expect([await unread(sam), await unread(alex)]).toEqual([[], ["commented", "updated"]]);
    await signedJson(device, "POST", `/api/v1/artifacts/${id}/comments`, { body: "And here" });
    await browserPost("/notifications/read", sam.cookie, { csrf: sam.csrf });
    expect([await unread(sam), await unread(alex)]).toEqual([[], ["commented", "commented", "updated"]]);
    const list = await (await browserGet("/notifications", alex.cookie)).text();
    const newest = /\/notifications\/[0-9a-z]{16}\/open/.exec(list)![0];
    expect((await browserGet(newest, sam.cookie)).headers.get("location")).toBe("/notifications");
    expect((await browserGet(newest, alex.cookie)).headers.get("location")).toContain(`/a/${id}`);
    expect((await unread(alex)).length).toBe(2);
  });

  it("counts on the bell what the list shows, without pages that are in the trash or were closed to them", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const mika = await sessionCookie("viewer");
    const published = async (project: string) => (await publish(device, PAGE, { project, title: project })).body.id;
    const [kept, trashed, closed, restricted] = await Promise.all(["Quay", "Slip", "Locker", "Jetty"].map(published));
    for (const page of [kept!, trashed!, closed!, restricted!]) {
      await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page });
      await publish(device, PAGE, { id: page, title: "Changed" });
    }
    const unread = async () => {
      const list = await (await browserGet("/notifications", mika.cookie)).text();
      const bell = Number(/class="count quiet">(\d+)</.exec(list)?.[1] ?? 0);
      expect(list.split('class="row news"').length - 1).toBe(bell);
      return bell;
    };
    expect(await unread()).toBe(4);
    await signedJson(device, "DELETE", `/api/v1/artifacts/${trashed}`, {});
    expect(await unread()).toBe(3);
    await browserPost("/projects/Locker", owner.cookie, { csrf: owner.csrf, access: "members" });
    expect(await unread()).toBe(2);
    await browserPost(`/a/${restricted}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    expect(await unread()).toBe(1);
    // Back from the trash, it is in the list and on the bell again.
    await browserPost(`/settings/trash/pages/${trashed}/restore`, owner.cookie, { csrf: owner.csrf });
    expect(await unread()).toBe(2);
  });

  it("goes on in the feed with what happened before a given time", async () => {
    const device = await createDevice();
    const [old, recent] = [(await publish(device, PAGE)).body.id, (await publish(device, PAGE)).body.id];
    await env.DB.prepare("update activity set at = '2001-01-01T00:00:00.000Z' where artifact_id = ?").bind(old).run();
    const { cookie } = await sessionCookie("viewer");
    const older = await (await browserGet("/activity?before=2002-01-01", cookie)).text();
    expect([older.includes(`/a/${old}`), older.includes(`/a/${recent}`)]).toEqual([true, false]);
  });

  it("answers that a change is stored even when the feed cannot take it down", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const save = (id: string, body: unknown) =>
      SELF.fetch(`${ORIGIN}/a/${id}/edit`, {
        method: "POST",
        headers: { cookie: owner.cookie, origin: ORIGIN, "content-type": "application/json", "x-csrf": owner.csrf },
        body: JSON.stringify(body),
      });
    const html = (await publish(device, PAGE, { title: "Source" })).body.id;
    const md = (await publish(device, { "index.md": "- [ ] one" }, { title: "List", entry: "index.md" })).body.id;
    const film = `sha256:${await uploadBlob(device, "<p>film</p>")}`;
    await env.DB.prepare(
      "create trigger stuck before insert on activity begin select raise(abort, 'stuck'); end",
    ).run();
    try {
      const created = await publish(device, PAGE, { title: "New" });
      expect(created.status).toBe(201);
      expect((await publish(device, PAGE, { id: created.body.id, title: "Newer" })).status).toBe(200);
      expect(
        (
          await signedJson(device, "POST", "/api/v1/sets", {
            key: "k",
            files: { "index.html": film },
            pages: [{ key: "a", title: "A", entry: "index.html" }],
          })
        ).status,
      ).toBe(200);
      const thread = await signedJson(device, "POST", `/api/v1/artifacts/${md}/comments`, { body: "Is this right?" });
      expect(thread.status).toBe(201);
      const { id } = (await thread.json()) as { id: string };
      expect((await browserPost("/new", owner.cookie, { csrf: owner.csrf, title: "Written" })).status).toBe(303);
      expect((await save(md, { base_version: 1, title: "List", markdown: "- [x] one" })).status).toBe(200);
      expect((await save(md, { base_version: 2, title: "List", markdown: "- [ ] one", autosave: true })).status).toBe(
        200,
      );
      expect(
        (await save(html, { base_version: 1, title: "Source", files: { "index.html": "<p>new</p>" } })).status,
      ).toBe(200);
      expect(
        (await browserPost(`/a/${md}/comments`, owner.cookie, { csrf: owner.csrf, body: "Yes", reply_to: id })).status,
      ).toBe(303);
      expect((await browserPost(`/a/${md}/comments/${id}/resolve`, owner.cookie, { csrf: owner.csrf })).status).toBe(
        303,
      );
    } finally {
      await env.DB.prepare("drop trigger stuck").run();
    }
  });
});

async function namedUser(name: string): Promise<string> {
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 21);
  await env.DB.prepare("insert into users (id, name, role, created_at) values (?, ?, 'viewer', ?)")
    .bind(id, name, new Date().toISOString())
    .run();
  return id;
}
