/** A project that is there to be read: its pages in their order, how far somebody has come, and where they go on. */
import type { FrontStep } from "@rolltop/shared";
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { signedFetch } from "./support/helpers.ts";
import {
  agent,
  begin,
  below,
  change,
  front,
  guest,
  issue,
  owner,
  page,
  partOf,
  read,
  see,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

/** The titles in a part of a screen, each with a ">" for every step that it stands in. */
const listed = (html: string): string[] =>
  [...html.matchAll(/<a class="row"([^>]*)>[\s\S]*?<span class="w"[^>]*>([^<]*)</g)].map(
    ([, about, title]) => ">".repeat(Number(/--d:(\d)/.exec(about!)?.[1] ?? 0)) + title,
  );
const tree = (html: string): string[] => listed(partOf(html, 'class="rows route"'));

/** Many pages at once, without a text: "Page 7" is Atlas7 in the project Atlas. `parent` gives the number of the one above k. */
const fill = (project: string, n: number, parent: string) =>
  env.DB.batch([
    env.DB.prepare("insert into spaces (name, created_at) values (?, '2027-01-01T09:00:00.000Z')").bind(project),
    env.DB.prepare(
      `with recursive n(k) as (select 1 union all select k + 1 from n where k < ${n})
        insert into artifacts (id, title, project, parent, position, current_version, created_at, updated_at)
        select '${project}' || k, 'Page ' || k, '${project}', '${project}' || (${parent}), k, 1,
          '2027-01-01T09:00:00.000Z', '2027-01-01T09:00:00.000Z' from n`,
    ),
  ]);

beforeAll(begin);

describe("a project that is there to be read", () => {
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    ids["Tides"] = await page("Almanac", "Tides");
    ids["Cover"] = await page("Almanac", "Cover", { labels: ["home"] });
    ids["Winds"] = await page("Almanac", "Winds", { parent: ids["Cover"], labels: ["weather"] });
    ids["Storms"] = await page("Almanac", "Storms", { parent: ids["Winds"], labels: ["weather"] });
  });
  const offered = async (who = owner) => read((await see("/p/Almanac", who)).html, "centre");

  it("begins with its home page, and offers what comes after the page that one read last", async () => {
    expect(await offered()).toBe("Cover Read");
    expect(read((await see("/p/Almanac")).html, "left")).toMatch(/^Pages 4 Tides /);
    await see(`/a/${ids["Cover"]}`);
    expect(await offered()).toBe("Winds Read on");
    await see(`/a/${ids["Storms"]}`);
    expect(await offered(), "after the last page it is the first that is left").toBe("Tides Read on");
    const { html } = await see("/p/Almanac");
    expect(tree(html)).toEqual(["Tides", "Cover", ">Winds", ">>Storms"]);
    expect(read(html, "left")).toMatch(/^Pages 2 of 4 Tides /);
    const left = partOf(html, 'data-region="left"');
    expect(left.match(/class="way done/g), "the line through them tells it as well").toHaveLength(2);
    expect(read(html, "footer"), "those around the page that is offered").toBe("Cover");
    expect(read((await see(`/a/${ids["Tides"]}`)).html, "footer")).toBe("Cover");
    await see(`/a/${ids["Winds"]}`);
    expect(await offered(), "simply the next one, when they have read all").toBe("Storms Read");
  });

  it("has the pages under the one in the centre too, for while there is no left pane", async () => {
    const { html } = await see("/p/Almanac");
    const [pages, ...others] = below(html, "of-left");
    expect(wordsOf(pages!)).toBe("Pages 4 of 4 Tides Cover Winds Storms");
    expect(tree(pages!)).toEqual(tree(partOf(html, 'data-region="left"')));
    expect(others).toEqual([]);
    const list = (await see("/p/Almanac/pages")).html;
    expect(read(list, "left"), "beside the full list they are not there again").toBe("Top Pages 4");
    expect(list, "and the pane stays").toContain('class="proj has-left"');
  });

  it("does not tell others who read what, and counts neither agents nor older versions", async () => {
    expect(await offered(guest)).toBe("Cover Read");
    await see(`/a/${ids["Cover"]}/v/1`, guest);
    await signedFetch(agent, "GET", `/api/v1/artifacts/${ids["Cover"]}`);
    expect(await offered(guest)).toBe("Cover Read");
    expect((await front("Almanac")).shows).toContain('centre.page: the page "Cover"');
    expect((await see("/a/nowhere")).status).toBe(404);
  });

  it("has a tree of the pages that a front and the reader want, while the steps go through all", async () => {
    const weather: FrontStep = { put: { id: "pages", where: { label: "weather" } } };
    const pick: FrontStep = { put: { id: "label", show: "pick", of: "pages", field: "label" }, in: "left" };
    await change("Almanac", 0, [weather, { put: { id: "page", page: ids["Winds"] } }, pick], { asked: "The weather" });
    const { html } = await see("/p/Almanac");
    expect(tree(html)).toEqual(["Winds", "Storms"]);
    expect(read(html, "left"), "it does not hold all pages, so there is a way to them").toMatch(/^Top Pages 4 /);
    expect(read(html, "footer")).toBe("Cover Storms");
    await change("Almanac", 1, [{ put: { id: "pages", where: null } }], { asked: "All of them" });
    const all = (await see("/p/Almanac")).html;
    expect(tree(all)).toEqual(["Tides", "Cover", ">Winds", ">>Storms"]);
    expect(read(all, "left")).not.toMatch(/^Top/);
    const picked = (await see("/p/Almanac?pages.label=weather")).html;
    expect(tree(picked)).toEqual(["Winds", "Storms"]);
    expect(read(picked, "footer")).toBe("Cover Storms");
  });
});

describe("a project of very many pages", () => {
  it("has a tree of those at the top and around the page that is shown, and a way to all", async () => {
    // A cover, 30 chapters below it, and eight pages in each.
    await fill("Atlas", 271, "case when k = 1 then null when k <= 31 then 1 else 2 + (k - 32) % 30 end");
    await see("/p/Atlas");
    await env.DB.prepare("insert into visits (user_id, artifact_id, at) values (?, 'Atlas33', '2027-02-01')")
      .bind(owner.userId)
      .run();
    const { html } = await see("/p/Atlas");
    expect(read(html, "centre")).toBe("Page 63 Read on");
    const shown = tree(html);
    expect(shown).toHaveLength(1 + 30 + 8);
    expect(shown.slice(0, 6)).toEqual(["Page 1", "Page 2", "Page 3", ">Page 33", ">Page 63", ">Page 93"]);
    expect(read(html, "left")).toMatch(/^Top Pages 271 Pages 1 of 271 .*Page 31 All 271$/);
    const [, all] = /class="more" href="([^"]*)"/.exec(partOf(html, 'data-region="left"'))!;
    expect(all).toBe("/p/Atlas/pages?order=read");
    const list = partOf((await see(all!)).html, 'data-block="all"');
    expect(listed(list).slice(0, 4)).toEqual(["Page 1", "Page 2", ">Page 32", ">Page 62"]);
  });

  it("begins the pages in the centre near the one that is shown, when that would be far down", async () => {
    await fill("Voyage", 60, "null");
    const at = async (n: number) => {
      await env.DB.prepare(
        `insert into visits (user_id, artifact_id, at) values (?, 'Voyage${n - 1}', '2027-02-01T09:${n + 10}')`,
      )
        .bind(owner.userId)
        .run();
      const { html } = await see("/p/Voyage");
      expect(tree(partOf(html, 'data-region="left"')), "that pane goes there by itself").toHaveLength(60);
      return wordsOf(below(html, "of-left")[0]!);
    };
    expect(await at(9)).toMatch(/^Pages 1 of 60 Page 1 .* Page 60$/);
    expect(await at(45)).toMatch(/^Pages 2 of 60 All 60 Page 41 Page 42 Page 43 Page 44 Page 45 .* Page 60$/);
  });

  it("is read to its end in parts, however many there are", async () => {
    await fill("Log", 1040, "null");
    const { html } = await see("/p/Log/pages?order=read&page=11");
    expect(listed(partOf(html, 'data-block="all"'))).toEqual(Array.from({ length: 40 }, (_, i) => `Page ${1001 + i}`));
    expect(wordsOf(partOf(html, 'class="parts"'))).toContain("1001–1040 of 1040");
  });

  it("begins its tree a little above the page that is shown, and says at once that there are others", async () => {
    const begun = (await see("/p/Log")).html;
    expect(tree(begun), "all of them stand at the top").toHaveLength(200);
    expect(read(begun, "left")).toMatch(/ Pages 1040 Page 1 .* Page 200 All 1040$/);
    await env.DB.prepare("insert into visits (user_id, artifact_id, at) values (?, 'Log700', '2027-02-01')")
      .bind(owner.userId)
      .run();
    const { html } = await see("/p/Log");
    expect(read(html, "left")).toMatch(
      / Pages 1 of 1040 All 1040 Page 697 Page 698 Page 699 Page 700 Page 701 Page 702 /,
    );
    expect(html, "the line through them does not begin here").not.toMatch(/class="way[^"]* first"/);
  });

  it("has the page that one reads in sight among its neighbours where one works", async () => {
    await fill("Ledger", 300, "null");
    await issue("Ledger", "Sort the shelves", { key: "LED" });
    const last = await page("Ledger", "The last one");
    const { html } = await see(`/a/${last}`);
    const beside = partOf(html, 'data-block="branch"');
    expect(wordsOf(beside)).toMatch(/Page 102 Page 103 .* Page 300 The last one 301 pages Recent /);
    expect(beside).not.toMatch(/Page 101</);
  });
});
