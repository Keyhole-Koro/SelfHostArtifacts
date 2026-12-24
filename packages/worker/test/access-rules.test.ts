import { DESIGN_LABEL } from "@artifact/shared";
import { describe, expect, it } from "@artifact/testing";
import { changeableBy, projectChangeableBy, projectVisibleTo, visibleTo, whoSees } from "../src/access/access.ts";
import { all, batch, type Sql, sql } from "../src/core/sql.ts";
import type { Actor } from "../src/core/work.ts";
import { env } from "./support/runtime.ts";

/**
 * The rules of access.ts are SQL, so that lists come out of the database without what somebody may not see. Here they
 * are once more, page by page in plain words, and both have to agree on sites drawn by chance.
 */

const db = env.DB;
const AT = "2030-01-01T00:00:00.000Z";
const PROJECTS = [null, "Open", "Members", "Closed"];
const PEOPLE = ["owner", "ann", "ben", "cleo"];

interface Drawn {
  id: string;
  project: string | null;
  parent: string | null;
  restriction: "view" | "edit" | null;
  listed: Record<string, "view" | "edit">;
  design: boolean;
  trashed: boolean;
}

/** The same chance for the same number. */
function chance(seed: number): (sides: number) => number {
  let state = seed;
  return (sides) => {
    state = (state * 48271) % 2147483647;
    return state % sides;
  };
}

/** Ann edits all projects with members, Ben reads one of them and edits another, and Cleo was only invited. */
const ROLES: Record<string, Record<string, "editor" | "viewer">> = {
  Open: { ann: "editor", ben: "viewer" },
  Members: { ann: "editor", ben: "viewer" },
  Closed: { ann: "editor" },
};
const MEMBERS_ONLY = ["Members", "Closed"];

function drawSite(seed: number): Map<string, Drawn> {
  const draw = chance(seed);
  const pages = new Map<string, Drawn>();
  for (let i = 0; i < 40; i++) {
    const project = PROJECTS[draw(PROJECTS.length)]!;
    // What goes to the trash hands on what is under it, so a page in the trash has none.
    const above = [...pages.values()].filter((page) => page.project === project && !page.trashed);
    const listed: Drawn["listed"] = {};
    for (const person of PEOPLE.slice(1)) if (draw(3)) listed[person] = draw(2) ? "view" : "edit";
    pages.set(`s${seed}p${i}`, {
      id: `s${seed}p${i}`,
      project,
      parent: above.length && draw(4) ? above[draw(above.length)]!.id : null,
      restriction: ([null, null, null, "view", "edit"] as const)[draw(5)]!,
      listed,
      design: draw(8) === 0,
      trashed: draw(8) === 0,
    });
  }
  return pages;
}

async function build(pages: Map<string, Drawn>): Promise<void> {
  const statements: Sql[] = [];
  for (const { id, project, parent, restriction, listed, design, trashed } of pages.values()) {
    statements.push(sql`insert into artifacts (id, title, project, parent, restriction, deleted_at, current_version, created_at, updated_at)
      values (${id}, ${id}, ${project}, ${parent}, ${restriction}, ${trashed ? AT : null}, 1, ${AT}, ${AT})`);
    for (const [person, can] of Object.entries(listed))
      statements.push(sql`insert into page_access (artifact_id, user_id, can) values (${id}, ${person}, ${can})`);
    if (design) statements.push(sql`insert into labels (artifact_id, label) values (${id}, ${DESIGN_LABEL})`);
  }
  await batch(db, statements);
}

const person = (id: string): Actor => ({ type: "user", id, name: id, role: id === "owner" ? "root" : "viewer" });

describe("who may do what", () => {
  it("is the same in SQL as in plain words", async () => {
    await batch(db, [
      ...PEOPLE.map(
        (id) =>
          sql`insert into users (id, name, role, created_at) values (${id}, ${id}, ${id === "owner" ? "root" : "viewer"}, ${AT})`,
      ),
      ...Object.keys(ROLES).map(
        (name) =>
          sql`insert into spaces (name, access, created_at) values (${name}, ${MEMBERS_ONLY.includes(name) ? "members" : "everyone"}, ${AT})`,
      ),
      ...Object.entries(ROLES).flatMap(([space, members]) =>
        Object.entries(members).map(
          ([who, role]) => sql`insert into space_members (space, user_id, role) values (${space}, ${who}, ${role})`,
        ),
      ),
    ]);
    let hidden = 0;
    let locked = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const pages = drawSite(seed);
      await build(pages);
      const live = [...pages.values()].filter((page) => !page.trashed);
      const withAllAbove = (page: Drawn): Drawn[] =>
        page.parent ? [page, ...withAllAbove(pages.get(page.parent)!)] : [page];
      const sees = (who: string, page: Drawn) =>
        who === "owner" ||
        ((!page.project || !MEMBERS_ONLY.includes(page.project) || !!ROLES[page.project]![who]) &&
          withAllAbove(page).every((each) => each.restriction !== "view" || !!each.listed[who]));
      const changes = (who: string, page: Drawn) =>
        who === "owner" ||
        (!!page.project &&
          ROLES[page.project]![who] === "editor" &&
          withAllAbove(page).every((each) => !each.restriction || each.listed[who] === "edit") &&
          !page.design);

      const ids = async (where: Sql) =>
        (
          await all<{ id: string }>(
            db,
            sql`select a.id from artifacts a where a.id like ${`s${seed}p%`} and a.deleted_at is null and ${where} order by a.id`,
          )
        ).map((row) => row.id);
      const those = (rule: (page: Drawn) => boolean) =>
        live
          .filter(rule)
          .map((page) => page.id)
          .sort();
      for (const who of PEOPLE) {
        expect(await ids(visibleTo(person(who)))).toEqual(those((page) => sees(who, page)));
        expect(await ids(changeableBy(person(who)))).toEqual(those((page) => changes(who, page)));
        hidden += live.length - those((page) => sees(who, page)).length;
        locked += live.length - those((page) => changes(who, page)).length;
      }
      for (const page of live) {
        const audience = await all<{ id: string }>(db, sql`select u.id from users u where ${whoSees(page.id)}`);
        expect(audience.map((user) => user.id).sort()).toEqual(PEOPLE.filter((who) => sees(who, page)).sort());
      }
    }
    // Chance has drawn something to hide and to lock, and not everything.
    expect(hidden).toBeGreaterThan(200);
    expect(locked).toBeGreaterThan(hidden);
    expect(hidden).toBeLessThan(2000);
  });

  it("follows the project where there is no page yet", async () => {
    const projects = async (where: Sql) =>
      (await all<{ name: string }>(db, sql`select name from spaces where ${where} order by name`)).map(
        (row) => row.name,
      );
    const seen = (who: string) => projects(projectVisibleTo(person(who), sql`name`));
    const changed = (who: string) => projects(projectChangeableBy(person(who), sql`name`));
    expect(await seen("owner")).toEqual(["Closed", "Members", "Open"]);
    expect(await seen("ben")).toEqual(["Members", "Open"]);
    expect(await seen("cleo")).toEqual(["Open"]);
    expect(await changed("ann")).toEqual(["Closed", "Members", "Open"]);
    expect(await changed("ben")).toEqual([]);
    // What is in no project is seen by all who are signed in, and changed only by the owner.
    const none = (rule: Sql) => all(db, sql`select 1 from users where id = 'ann' and ${rule}`);
    expect(await none(projectVisibleTo(person("cleo"), sql`null`))).toHaveLength(1);
    expect(await none(projectChangeableBy(person("ann"), sql`null`))).toHaveLength(0);
  });

  it("lets agents and the daily cleanup do everything, and somebody not signed in nothing", async () => {
    const count = async (rule: Sql) => (await all(db, sql`select a.id from artifacts a where ${rule}`)).length;
    const total = await count(sql`true`);
    for (const who of [{ type: "device", id: "d", name: "d" }, { type: "system" }] as const) {
      expect(await count(visibleTo(who))).toBe(total);
      expect(await count(changeableBy(who))).toBe(total);
    }
    expect(await count(visibleTo({ type: "anonymous" }))).toBe(0);
    expect(await count(changeableBy({ type: "anonymous" }))).toBe(0);
  });
});
