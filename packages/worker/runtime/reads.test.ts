import { beforeEach, describe, expect, it } from "@rolltop/testing";
import { whoSees } from "../src/access/access.ts";
import { all, first, sql } from "../src/core/sql.ts";
import type { Work } from "../src/core/work.ts";
import { UNREAD } from "../src/pages/notifications.ts";
import { findPage, mayChange } from "../src/pages/pages.ts";
import { searchPages } from "../src/pages/search.ts";
import { getPage, moveToTrash } from "../src/pages/store.ts";
import { move, treeFor } from "../src/pages/tree.ts";
import { counted } from "../test/support/counted.ts";
import { createTestUser } from "../test/support/helpers.ts";
import { env } from "../test/support/runtime.ts";
import { useRealD1 } from "./real-d1.ts";

useRealD1();

/**
 * D1 counts the rows that a query reads, also those it only passes over, and the free plan has 5 million a day.
 * SQLite picks the index: a query that reads a whole project for each of its pages gives the right answer, and
 * uses up the day on a site with a few thousand pages. So these count.
 */

const PAGES = 400;
const FRONT = "front";

/** A project whose pages are all right under its front page, as new pages go there by themselves. */
beforeEach(async () => {
  const at = "2027-03-01T09:00:00.000Z";
  const numbers = `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${PAGES})`;
  await env.DB.batch([
    ...["artifacts", "page_text", "spaces"].map((table) => env.DB.prepare(`delete from ${table}`)),
    env.DB.prepare("insert into spaces (name, created_at) values ('Harbor', ?1), ('Ferry', ?1)").bind(at),
    env.DB.prepare(
      "insert into artifacts (id, title, project, position, current_version, created_at, updated_at) values (?, 'Front', 'Harbor', 1, 1, ?, ?)",
    ).bind(FRONT, at, at),
    env.DB.prepare(
      `${numbers} insert into artifacts (id, title, project, parent, position, current_version, created_at, updated_at) select 'page' || i, 'Page ' || i, 'Harbor', ?1, i, 1, ?2, ?2 from n`,
    ).bind(FRONT, at),
    env.DB.prepare(
      `${numbers} insert into page_text (id, title, description, body) select 'page' || i, 'Page ' || i, '', 'Low tide at six' from n`,
    ),
  ]);
});

describe("on a site with many pages, the rows that are read grow with the pages, not with their square", () => {
  it("when a page with many under it moves to another project", async () => {
    const { db, spent } = counted(env.DB);
    const actor = { type: "device", id: "laptop", name: "laptop" } as const;
    await move({ db, actor }, (await getPage(db, FRONT))!, { project: "Ferry" });
    expect(await env.DB.prepare("select count(*) as n from artifacts where project = 'Ferry'").first()).toEqual({
      n: PAGES + 1,
    });
    expect(spent.read / PAGES).toBeLessThan(100);
  });

  it("when a page that restricts many goes to the trash", async () => {
    await env.DB.prepare("update artifacts set restriction = 'view' where id = ?").bind(FRONT).run();
    const { db, spent } = counted(env.DB);
    await moveToTrash(db, FRONT);
    expect(
      await env.DB.prepare(
        "select count(*) as n from artifacts where restriction = 'view' and deleted_at is null",
      ).first(),
    ).toEqual({ n: PAGES });
    expect(spent.read / PAGES).toBeLessThan(250);
  });

  it("when an invited person may see none of a project's pages", async () => {
    await env.DB.prepare("update artifacts set restriction = 'view' where id = ?").bind(FRONT).run();
    const id = await createTestUser("viewer");
    const { db, spent } = counted(env.DB);
    expect(await treeFor({ db, actor: { type: "user", id, name: "Ann", role: "viewer" } }, "Harbor")).toEqual([]);
    expect(spent.read / PAGES).toBeLessThan(20);
    expect(await treeFor({ db, actor: { type: "device", id: "d", name: "claude" } }, "Harbor")).toHaveLength(PAGES + 1);
  });

  it("when an invited person opens a page: only the restricted ones are read, and those under them", async () => {
    await env.DB.batch([
      env.DB.prepare("update artifacts set restriction = 'view' where id = 'page7'"),
      env.DB.prepare("update artifacts set parent = 'page7' where id in ('page8', 'page9')"),
    ]);
    const { db, spent } = counted(env.DB);
    const id = await createTestUser("viewer");
    const work = { db, actor: { type: "user", id, name: "Ann", role: "viewer" } } as Work;
    expect((await findPage(work, "page6"))?.title).toBe("Page 6");
    expect(await findPage(work, "page9")).toBe(undefined);
    expect(await mayChange(work, "page6")).toBe(false);
    expect(await all(db, sql`select u.name from users u where ${whoSees("page9")}`)).toEqual([]);
    expect(spent.read).toBeLessThan(60);
  });

  it("when somebody has not read thousands of notifications: only so many are counted for the bell", async () => {
    const at = new Date().toISOString();
    const [invited, owner] = [await createTestUser("viewer"), await createTestUser("root")];
    await env.DB.batch([
      env.DB.prepare(
        `with recursive n(i) as (select 0 union all select i + 1 from n where i < 4999) insert into activity
          (id, at, artifact_id, project, kind, actor_name) select 'did' || i, ?1, 'page' || (i % 400 + 1), 'Harbor', 'updated', 'Sam' from n`,
      ).bind(at),
      ...[invited, owner].map((id) =>
        env.DB.prepare(
          "insert into notifications (id, user_id, activity_id, reason, created_at) select ?1 || id, ?1, id, 'watching', at from activity",
        ).bind(id),
      ),
    ]);
    for (const [id, most] of [
      [owner, 5],
      [invited, 15],
    ] as const) {
      const { db, spent } = counted(env.DB);
      expect(await first(db, sql`select ${UNREAD} as unread from users u where u.id = ${id}`)).toEqual({ unread: 200 });
      expect(spent.read / 200).toBeLessThan(most);
    }
  });

  it("when a search has a short word", async () => {
    const { db, spent } = counted(env.DB);
    const everyone = { db, actor: { type: "system" } } as const;
    expect((await searchPages(everyone, "at six", { limit: 1000 })).length).toBe(PAGES);
    expect(await searchPages(everyone, "zz")).toEqual([]);
    expect(spent.read / PAGES).toBeLessThan(10);
  });
});
