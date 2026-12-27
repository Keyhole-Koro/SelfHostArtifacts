import { describe, expect, it } from "@rolltop/testing";
import { sha256Hex, utf8 } from "../src/core/encoding.ts";
import { loadConfig } from "../src/core/env.ts";
import { cleanup } from "../src/cron.ts";
import {
  browserPost,
  createDevice,
  createTestUser,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  uploadBlob,
} from "./support/helpers.ts";
import { overtakenBy } from "./support/overtaken.ts";
import { env } from "./support/runtime.ts";

const DAY = 864e5;

describe("daily cleanup", () => {
  it("purges pages that have been in the trash for TRASH_DAYS, and their unused blobs", async () => {
    const device = await createDevice();
    const kept = await publish(device, { "index.html": "kept" });
    const trashed = await publish(device, { "index.html": "trashed only" });
    await env.DB.prepare("update artifacts set deleted_at = ? where id = ?")
      .bind(new Date(Date.now() - 31 * DAY).toISOString(), trashed.body.id)
      .run();

    const report = await cleanup(env, loadConfig(env), new Date(Date.now() + 2 * DAY));
    expect(report.purgedPages).toBe(1);
    expect(await env.DB.prepare("select 1 from artifacts where id = ?").bind(trashed.body.id).first()).toBeNull();
    expect(await env.DB.prepare("select 1 from artifacts where id = ?").bind(kept.body.id).first()).not.toBeNull();
    expect(report.deletedBlobs).toBe(1);
  });

  it("leaves nothing of a page that it purges but what the audit log says", async () => {
    const device = await createDevice();
    const [owner, reader] = [await sessionCookie("root"), await sessionCookie("viewer")];
    const page = { "index.html": "<p>Tides</p>" };
    const other = (await publish(device, page)).body.id;
    const { id } = (await publish(device, page, { labels: ["old"], text: "Tides", links: [other] })).body;
    await publish(device, page, { id: other, links: [id] });
    await browserPost("/watch", reader.cookie, { csrf: reader.csrf, page: id });
    await signedJson(device, "POST", `/api/v1/artifacts/${id}/comments`, { body: "Still so?" });
    const access = { csrf: owner.csrf, restriction: "view", user: reader.userId, can: "view" };
    for (const path of ["access", "access/people"]) await browserPost(`/a/${id}/${path}`, owner.cookie, access);

    const rows = async <Row>(query: string) => (await env.DB.prepare(query).all<Row>()).results;
    const tables = await rows<{ name: string }>("select name from sqlite_master where type = 'table'");
    const tablesWith = async (word: string) => {
      const found = [];
      for (const { name } of tables)
        if (JSON.stringify(await rows(`select * from ${name}`)).includes(word)) found.push(name);
      return found.sort();
    };
    const [told] = await rows<{ id: string }>("select activity_id as id from notifications");
    expect(await tablesWith(told!.id)).toEqual(["activity", "notifications"]);
    expect(await tablesWith(id)).toEqual(
      expect.arrayContaining(["activity", "comments", "labels", "links", "page_access", "page_text", "watches"]),
    );
    await signedFetch(device, "DELETE", `/api/v1/artifacts/${id}`);
    await cleanup(env, loadConfig(env), new Date(Date.now() + 31 * DAY));
    expect(await tablesWith(told!.id)).toEqual([]);
    expect(await tablesWith(id)).toEqual(["audit_events"]);
  });

  it("goes on when a step fails, and makes up for it the next day", async () => {
    const device = await createDevice();
    const { body } = await publish(device, { "index.html": "gone although two steps fail" });
    await env.DB.prepare("update artifacts set deleted_at = ? where id = ?")
      .bind(new Date(Date.now() - 31 * DAY).toISOString(), body.id)
      .run();
    await env.DB.prepare(
      "insert into page_vectors (artifact_id, version, chunks, indexed_at) values (?, 1, 1, '2026-01-01')",
    )
      .bind(body.id)
      .run();
    await env.DB.prepare("insert into nonces (nonce, expires_at) values ('stuck', '2026-01-01')").run();
    const later = new Date(Date.now() + 2 * DAY);
    const withVectors = (deleteByIds: (ids: string[]) => Promise<unknown>) =>
      ({ ...env, VECTORS: { deleteByIds } }) as unknown as typeof env;

    await env.DB.prepare("create trigger stuck before delete on nonces begin select raise(abort, 'stuck'); end").run();
    const first = await cleanup(
      withVectors(() => Promise.reject(new Error("no answer"))),
      loadConfig(env),
      later,
    ).finally(() => env.DB.prepare("drop trigger stuck").run());
    expect(first).toMatchObject({ expired: 0, purgedPages: 1, deletedBlobs: 1 });

    const forgotten: string[] = [];
    const second = await cleanup(
      withVectors(async (ids) => forgotten.push(...ids)),
      loadConfig(env),
      later,
    );
    expect(second).toMatchObject({ purgedPages: 0, deletedBlobs: 0 });
    expect(second.expired).toBeGreaterThan(0);
    expect(forgotten).toEqual([`${body.id}:0`]);
  });

  it("keeps recently trashed pages", async () => {
    const device = await createDevice();
    const { body } = await publish(device, { "index.html": "recent" });
    await env.DB.prepare("update artifacts set deleted_at = ? where id = ?")
      .bind(new Date().toISOString(), body.id)
      .run();
    const report = await cleanup(env, loadConfig(env));
    expect(report.purgedPages).toBe(0);
  });

  it("drops frame leases that have ended", async () => {
    await env.DB.prepare("insert into content_leases (id, expires_at) values ('ended', ?), ('open', ?)")
      .bind(new Date(Date.now() - 1000).toISOString(), new Date(Date.now() + 600_000).toISOString())
      .run();
    await cleanup(env, loadConfig(env));
    const { results } = await env.DB.prepare("select id from content_leases where id in ('ended', 'open')").all<{
      id: string;
    }>();
    expect(results.map((r) => r.id)).toEqual(["open"]);
  });

  it("keeps blobs uploaded in the last day even when nothing references them yet", async () => {
    await env.BLOBS.put("blobs/" + "c".repeat(64), "in flight");
    const report = await cleanup(env, loadConfig(env));
    expect(report.deletedBlobs).toBe(0);
  });

  it("asks nobody to send a file again that stays", async () => {
    const device = await createDevice();
    const missing = async (hash: string) => {
      const res = await signedJson(device, "POST", "/api/v1/blobs/check", { hashes: [hash] });
      return ((await res.json()) as { missing: string[] }).missing;
    };
    const fresh = await uploadBlob(device, "for a page that is still being published");
    await cleanup(env, loadConfig(env));
    expect(await missing(fresh)).toEqual([]);
    const text = "of a page that is there";
    await publish(device, { "index.html": text });
    await cleanup(env, loadConfig(env), new Date(Date.now() + 2 * DAY));
    expect(await missing(await sha256Hex(utf8(text)))).toEqual([]);
    expect(await missing(fresh)).toEqual([fresh]);
  });

  it("keeps a file that somebody publishes again while it runs", async () => {
    const device = await createDevice();
    const files = { "index.html": "gone, and back at the same moment" };
    const gone = (await publish(device, files)).body.id;
    await env.DB.prepare("update artifacts set deleted_at = ? where id = ?")
      .bind(new Date(Date.now() - 31 * DAY).toISOString(), gone)
      .run();
    let back = "";
    const list: R2Bucket["list"] = async (options) => {
      back ||= (await publish(device, files)).body.id;
      return env.BLOBS.list(options);
    };
    const BLOBS = { list, delete: (keys: string[]) => env.BLOBS.delete(keys) } as unknown as R2Bucket;
    const report = await cleanup({ ...env, BLOBS }, loadConfig(env), new Date(Date.now() + 2 * DAY));
    expect(report.purgedPages).toBe(1);
    const file = await signedFetch(device, "GET", `/api/v1/artifacts/${back}/files/index.html`);
    expect(await file.text()).toBe(files["index.html"]);
  });

  it("is not overlooked by a version whose files it takes away before that is stored", async () => {
    const device = await createDevice();
    const text = "uploaded two days ago, and used only now";
    const files = { "index.html": `sha256:${await uploadBlob(device, text)}` };
    const send = (by = signedJson) =>
      by(device, "POST", "/api/v1/artifacts", { title: "Late", entry: "index.html", files });
    const late = await send(overtakenBy(() => cleanup(env, loadConfig(env), new Date(Date.now() + 2 * DAY))));
    expect([late.status, await late.json()]).toMatchObject([409, { error: { code: "overtaken" } }]);
    expect(await env.DB.prepare("select 1 from artifacts where title = 'Late'").first()).toBeNull();
    // Whoever tries again is told what to send again.
    expect(await (await send()).json()).toMatchObject({ error: { code: "missing_blobs" }, missing: ["index.html"] });
  });

  it("keeps a file that a version has, though the table of the files does not know it", async () => {
    const device = await createDevice();
    const { id } = (await publish(device, { "index.html": "from while the site was updated" })).body;
    await env.DB.prepare("delete from blobs").run();
    await cleanup(env, loadConfig(env), new Date(Date.now() + 2 * DAY));
    expect((await signedFetch(device, "GET", `/api/v1/artifacts/${id}/files/index.html`)).status).toBe(200);
  });

  it("asks for a file again that the bucket has lost, which mends the pages that have it", async () => {
    const device = await createDevice();
    const files = { "index.html": "lost, and sent again" };
    const { id } = (await publish(device, files)).body;
    const read = async () => (await signedFetch(device, "GET", `/api/v1/artifacts/${id}/files/index.html`)).text();
    const sha256 = await sha256Hex(utf8(files["index.html"]));
    // Others before and after it, more than the bucket lists at once.
    for (const page of ["first", "second", "third"])
      await publish(device, {
        "index.html": page,
        ...Object.fromEntries(Array.from({ length: 340 }, (_, n) => [`${n}.txt`, `${page} ${n}`])),
      });
    await env.BLOBS.delete(`blobs/${sha256}`);
    const known = async () => (await env.DB.prepare("select sha256 from blobs").all()).results.length;
    const before = await known();
    await cleanup(env, loadConfig(env));
    expect(await known(), "within the day of grace").toBe(before);
    await cleanup(env, loadConfig(env), new Date(Date.now() + 2 * DAY));
    expect(await known()).toBe(before - 1);
    await publish(device, files);
    expect(await read()).toBe(files["index.html"]);
  });

  it("looks at every file, also past the first thousand", async () => {
    for (let n = 0; n < 1001; n++) await env.BLOBS.put(`blobs/${n.toString(16).padStart(64, "0")}`, "x");
    await cleanup(env, loadConfig(env), new Date(Date.now() + 2 * DAY));
    expect((await env.BLOBS.list({ prefix: "blobs/0000" })).objects).toEqual([]);
  });

  it("prunes to KEEP_VERSIONS and never drops the current version", async () => {
    const device = await createDevice();
    const first = await publish(device, { "index.html": "1" });
    await publish(device, { "index.html": "2" }, { id: first.body.id, base_version: 1 });
    await publish(device, { "index.html": "3" }, { id: first.body.id, base_version: 2 });
    const report = await cleanup(env, { ...loadConfig(env), keepVersions: 2 });
    expect(report.prunedVersions).toBe(1);
    const { results } = await env.DB.prepare("select version from versions where artifact_id = ? order by version")
      .bind(first.body.id)
      .all();
    expect(results.map((r) => r["version"])).toEqual([2, 3]);
  });

  it("removes expired nonces and sessions", async () => {
    const past = new Date(Date.now() - 1000).toISOString();
    await env.DB.prepare("insert into nonces (nonce, expires_at) values ('n1', ?)").bind(past).run();
    const userId = await createTestUser();
    await env.DB.prepare("insert into sessions (id, user_id, csrf, expires_at) values ('s1', ?, 'c', ?)")
      .bind(userId, past)
      .run();
    const report = await cleanup(env, loadConfig(env));
    expect(report.expired).toBeGreaterThanOrEqual(2);
  });

  it("removes audit events after the retention period", async () => {
    const old = new Date(Date.now() - 181 * DAY).toISOString();
    await env.DB.prepare(
      `insert into audit_events
       (id, event_at, request_id, actor_type, action, target_type, result)
       values ('old-audit', ?, 'request', 'system', 'cleanup.test', 'system', 'success')`,
    )
      .bind(old)
      .run();
    await cleanup(env, loadConfig(env));
    expect(await env.DB.prepare("select 1 from audit_events where id = 'old-audit'").first()).toBeNull();
  });
});
