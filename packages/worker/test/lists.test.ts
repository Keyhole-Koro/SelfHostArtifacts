import { beforeAll, describe, expect, it } from "@artifact/testing";
import { all, batch, sql } from "../src/core/sql.ts";
import type { Actor, Reader } from "../src/core/work.ts";
import { listActivity } from "../src/pages/activity.ts";
import { homePages, listArtifacts, listLabels, listMarkdownPages, listProjects } from "../src/pages/lists.ts";
import { type NotificationRow, notificationsQuery } from "../src/pages/notifications.ts";
import { linkedFrom, linksTo, search } from "../src/pages/search.ts";
import { treeFor, wholeTree } from "../src/pages/tree.ts";
import { env } from "./support/runtime.ts";

/**
 * Ann was invited and is no member of "Closed", whose pages all changed after those that she sees. A list that is cut
 * to its limit before her pages are picked out of it would come back empty.
 */

const db = env.DB;
const ann: Actor = { type: "user", id: "ann", name: "Ann", role: "viewer" };
const forAnn: Reader = { db, actor: ann };
const forAgents: Reader = { db, actor: { type: "device", id: "d1", name: "claude" } };
const at = (minute: number) => new Date(Date.UTC(2030, 0, 1, 0, minute)).toISOString();

/** A page about otters with a label, a change to it, and Ann told of the change. */
const page = (id: string, project: string, minute: number, restriction: "view" | null = null) => [
  sql`insert into artifacts (id, title, project, restriction, current_version, created_at, updated_at)
    values (${id}, ${`Page ${id}`}, ${project}, ${restriction}, 1, ${at(minute)}, ${at(minute)})`,
  sql`insert into versions (artifact_id, version, entry, files, created_by, created_at)
    values (${id}, 1, 'index.md', '{}', 'd1', ${at(minute)})`,
  sql`insert into page_text (id, title, description, body) values (${id}, ${`Page ${id}`}, '', 'otters swim')`,
  sql`insert into labels (artifact_id, label) values (${id}, 'river'), (${id}, 'home')`,
  sql`insert into activity (id, at, artifact_id, project, kind, actor_name, version)
    values (${`change-${id}`}, ${at(minute)}, ${id}, ${project}, 'updated', 'claude', 1)`,
  sql`insert into notifications (id, user_id, activity_id, reason, created_at)
    values (${`told-${id}`}, 'ann', ${`change-${id}`}, 'watching', ${at(minute)})`,
];

const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

describe("what somebody invited gets to see", () => {
  beforeAll(async () => {
    await batch(db, [
      sql`insert into users (id, name, role, created_at) values ('ann', 'Ann', 'viewer', ${at(0)})`,
      sql`insert into devices (id, name, public_key, created_at) values ('d1', 'claude', '{}', ${at(0)})`,
      sql`insert into spaces (name, access, created_at) values ('Closed', 'members', ${at(0)}), ('Open', 'everyone', ${at(0)})`,
      ...page("o1", "Open", 1),
      ...page("o2", "Open", 2),
      ...page("o3", "Open", 3, "view"),
      ...["c1", "c2", "c3", "c4", "c5"].flatMap((id, i) => page(id, "Closed", 10 + i)),
      sql`insert into links (from_id, to_id) values ('o1', 'o2'), ('o1', 'c1'), ('c1', 'o1'), ('o2', 'o1'), ('o3', 'o1')`,
    ]);
  });

  it("fills a list up to its limit with what they may see", async () => {
    expect(ids(await listArtifacts(forAnn, { limit: 2 }))).toEqual(["o2", "o1"]);
    expect(ids(await listArtifacts(forAnn, { label: "river", limit: 2 }))).toEqual(["o2", "o1"]);
    expect(ids(await listArtifacts(forAgents, { limit: 2 }))).toEqual(["c5", "c4"]);
    expect((await listActivity(forAnn, { limit: 2 })).map((line) => line.artifact_id)).toEqual(["o2", "o1"]);
    expect((await all<NotificationRow>(env.DB, notificationsQuery(forAnn, 2))).map((line) => line.artifact_id)).toEqual(
      ["o2", "o1"],
    );
  });

  it("finds what they may see, however much else the words match", async () => {
    const found = async (q: string) => ids(await search({ DB: db }, ann, q, 2)).sort();
    expect(await found("otters")).toEqual(["o1", "o2"]);
    expect(await found("ot")).toEqual(["o1", "o2"]);
    expect(await found("label:river")).toEqual(["o1", "o2"]);
    expect(await found("label:river label:home otters")).toEqual(["o1", "o2"]);
    expect(await found("label:lake otters")).toEqual([]);
  });

  it("finds by meaning what they may see, with the labels that they ask for", async () => {
    const nearest = ["c1", "o3", "o1", "o2"].map((id) => ({ id: `${id}:0`, score: 1 }));
    const withMeaning = {
      DB: db,
      AI: { run: async () => ({ data: [[1]] }) },
      VECTORS: { query: async () => ({ matches: nearest }), upsert: async () => {}, deleteByIds: async () => {} },
    };
    const found = async (q: string) => ids(await search(withMeaning, ann, q, 5));
    expect(await found("fish")).toEqual(["o1", "o2"]);
    expect(await found("label:river fish")).toEqual(["o1", "o2"]);
    expect(await found("label:lake fish")).toEqual([]);
  });

  it("counts and names nothing else", async () => {
    expect((await listProjects(forAnn)).map(({ project, count }) => [project, count])).toEqual([["Open", 2]]);
    expect(await listLabels(forAnn)).toEqual([
      { label: "home", count: 2 },
      { label: "river", count: 2 },
    ]);
    expect(await listLabels(forAnn, "Closed")).toEqual([]);
    expect([...(await homePages(forAnn)).keys()]).toEqual(["Open"]);
    expect([...(await homePages(forAgents)).keys()]).toEqual(["Closed", "Open"]);
    expect(ids(await listMarkdownPages(forAnn, "Open"))).toEqual(["o1", "o2"]);
    expect(ids(await linksTo(forAnn, "o1"))).toEqual(["o2"]);
    expect(ids(await linkedFrom(forAnn, "o1"))).toEqual(["o2"]);
    expect(ids(await linkedFrom(forAgents, "o1"))).toEqual(["c1", "o2", "o3"]);
  });

  it("shows a project's tree without the pages kept from them, which changing the tree still needs", async () => {
    expect(ids(await treeFor(forAnn, "Open"))).toEqual(["o1", "o2"]);
    expect(ids(await treeFor(forAnn, "Closed"))).toEqual([]);
    expect(ids(await wholeTree(db, "Open"))).toEqual(["o1", "o2", "o3"]);
  });
});
