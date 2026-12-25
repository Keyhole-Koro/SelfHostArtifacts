import { describe, expect, it } from "@artifact/testing";
import { loadConfig } from "../src/core/env.ts";
import { cleanup } from "../src/cron.ts";
import type { Embedder, VectorStore } from "../src/pages/semantic.ts";
import { createDevice, publish, signedFetch, signedJson, uploadBlob } from "./support/helpers.ts";
import { env } from "./support/runtime.ts";

/** D1 binds at most 100 parameters to a statement; every list here is longer. */
const MANY = 120;
const NUMBERS = `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${MANY})`;
const PAGE = { "index.html": "<p>hi</p>" };

/** Pages <prefix>1 to <prefix>120: under a page, or in the trash since `deleted`. */
async function manyPages(
  prefix: string,
  where: { project?: string; parent?: string; deleted?: string },
): Promise<void> {
  await env.DB.prepare(
    `${NUMBERS} insert into artifacts (id, title, project, parent, current_version, created_at, updated_at, deleted_at)
       select ?1 || i, 'Page ' || i, ?2, ?3, 1, ?4, ?4, ?5 from n`,
  )
    .bind(prefix, where.project ?? null, where.parent ?? null, new Date().toISOString(), where.deleted ?? null)
    .run();
}
const count = async (sql: string, ...binds: unknown[]) =>
  (await env.DB.prepare(sql)
    .bind(...binds)
    .first<{ n: number }>())!.n;

describe("lists longer than D1 takes parameters", () => {
  it("empties the trash of many pages at once, and forgets their vectors a part at a time", async () => {
    await manyPages("old", { deleted: new Date(Date.now() - 31 * 864e5).toISOString() });
    await env.DB.prepare(
      `${NUMBERS} insert into page_vectors (artifact_id, version, chunks, indexed_at) select 'old' || i, 1, 2, '2026-01-01' from n`,
    ).run();
    const forgotten: string[][] = [];
    const AI: Embedder = { run: async (_model, input) => ({ data: input.text.map(() => [1]) }) };
    const VECTORS: VectorStore = {
      upsert: async () => 0,
      deleteByIds: async (ids) => forgotten.push(ids),
      query: async () => ({ matches: [] }),
    };
    const report = await cleanup({ ...env, AI, VECTORS } as unknown as typeof env, loadConfig(env));
    expect(report.purgedArtifacts).toBe(MANY);
    expect(new Set(forgotten.flat()).size).toBe(2 * MANY);
    expect(Math.max(...forgotten.map((ids) => ids.length))).toBeLessThanOrEqual(100);
    expect(await count("select count(*) as n from page_vectors where artifact_id like 'old%'")).toBe(0);
  });

  it("moves a page with many under it to another project", async () => {
    const device = await createDevice();
    const top = await publish(device, PAGE, { project: "Shipyard", title: "Top" });
    await manyPages("child", { project: "Shipyard", parent: top.body.id });
    await manyPages("grandchild", { project: "Shipyard", parent: "child7" });
    const other = await publish(device, PAGE, { project: "Shipyard", title: "Stays" });
    const res = await signedJson(device, "PATCH", `/api/v1/artifacts/${top.body.id}`, { project: "Lighthouse" });
    expect(res.status, await res.text()).toBe(200);
    expect(await count("select count(*) as n from artifacts where project = 'Lighthouse'")).toBe(1 + 2 * MANY);
    expect((await env.DB.prepare("select id from artifacts where project = 'Shipyard'").all()).results).toEqual([
      { id: other.body.id },
    ]);
  });

  it("puts a restricted page with many under it in the trash", async () => {
    const device = await createDevice();
    const top = await publish(device, PAGE, { project: "Archive", title: "Closed" });
    await env.DB.prepare("update artifacts set restriction = 'view' where id = ?").bind(top.body.id).run();
    await manyPages("closed", { project: "Archive", parent: top.body.id });
    expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${top.body.id}`)).status).toBe(200);
    // They are the project's own pages now, and as closed as they were under it.
    expect(
      await count(
        "select count(*) as n from artifacts where project = 'Archive' and parent is null and deleted_at is null and restriction = 'view'",
      ),
    ).toBe(MANY);
  });

  it("tells many people who watch a page", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, { project: "Newsroom", title: "News" });
    await env.DB.prepare(
      `${NUMBERS} insert into users (id, name, role, created_at) select 'reader' || i, 'Reader ' || i, 'viewer', '2026-01-01' from n`,
    ).run();
    await env.DB.prepare(
      `insert into watches (user_id, target, created_at) select id, ?1, '2026-01-01' from users where id like 'reader%'`,
    )
      .bind(`a:${page.body.id}`)
      .run();
    // The project is for its members: all the readers but one, who is not told.
    await env.DB.prepare("update spaces set access = 'members' where name = 'Newsroom'").run();
    await env.DB.prepare(
      "insert into space_members (space, user_id, role) select 'Newsroom', id, 'viewer' from users where id like 'reader%' and id <> 'reader1'",
    ).run();
    const res = await publish(device, PAGE, { id: page.body.id, title: "News" });
    expect(res.status).toBe(200);
    expect(await count("select count(*) as n from notifications where user_id like 'reader%'")).toBe(MANY - 1);
    expect(await count("select count(*) as n from notifications where user_id = 'reader1'")).toBe(0);
  });
});

it("publishes the largest set in one request, also when all of its pages change and move", async () => {
  const device = await createDevice();
  const build = async (files: number, pages: { title: string; parent?: string }[]) => {
    const names = Array.from({ length: files }, (_, n) => `${n}.html`);
    const hashes = await Promise.all(names.map((name) => uploadBlob(device, `${name} of ${pages[0]!.title}`)));
    const res = await signedJson(device, "POST", "/api/v1/sets", {
      key: "large",
      project: "Large",
      files: Object.fromEntries(names.map((name, n) => [name, `sha256:${hashes[n]}`])),
      pages: pages.map((page, n) => ({ key: `${n}`, entry: `${n}.html`, text: page.title, ...page })),
    });
    const body = (await res.json()) as { pages?: { status: string }[] };
    expect(res.status, JSON.stringify(body).slice(0, 300)).toBe(200);
    return new Set(body.pages!.map(({ status }) => status));
  };
  const first = Array.from({ length: 100 }, () => ({ title: "One" }));
  expect(await build(500, first)).toEqual(new Set(["created"]));
  const second = first.map((_, n) => ({ title: "Two", ...(n ? { parent: `${n - 1}` } : {}) }));
  expect(await build(500, second)).toEqual(new Set(["updated"]));
});
