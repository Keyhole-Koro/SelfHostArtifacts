/** A project whose pages came one after another. Nobody reads those from the first to the last: the newest stands first. */
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { STANDARD_SHAPES } from "../src/fronts/standard.ts";
import { AHEAD_COOKIE } from "../src/ui/cookies.ts";
import {
  begin,
  below,
  blocks,
  change,
  front,
  issue,
  owner,
  page,
  partOf,
  read,
  see,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

/** Pages that came one a day from November 20, 2025 on: "Day 12" is Journal12 in the project Journal. `other` is in SQL. */
const fill = (
  project: string,
  n: number,
  other: { created?: string; parent?: string; position?: string; set?: string } = {},
) => {
  const { created = "'2025-11-19', '+' || k || ' days'", parent = "null", position = "k", set = "null" } = other;
  const at = `strftime('%Y-%m-%dT%H:%M:00.000Z', ${created}, '+9 hours')`;
  return env.DB.batch([
    env.DB.prepare("insert into spaces (name, created_at) values (?, '2025-11-20T09:00:00.000Z')").bind(project),
    env.DB.prepare(
      `with recursive n(k) as (select 1 union all select k + 1 from n where k < ${n})
        insert into artifacts (id, title, project, parent, position, set_id, current_version, created_at, updated_at)
        select '${project}' || k, 'Day ' || k, '${project}', ${parent}, ${position}, ${set}, 1, ${at}, ${at} from n`,
    ),
  ]);
};

/** The headings in a part of a screen, each with how many rows stand under it. */
const months = (html: string): string[] =>
  html
    .split("<h3")
    .slice(1)
    .map((part) => `${/>([^<]*)</.exec(part)![1]}: ${part.split('class="row"').length - 1}`);

beforeAll(begin);

describe("a project whose pages came one after another", () => {
  beforeAll(() => fill("Journal", 41));

  it("shows the newest one, and at the left all by the months in which they came", async () => {
    const { html } = await see("/p/Journal");
    expect(read(html, "centre")).toBe("Day 41 Dec 30, 2025 Read");
    expect(read(html, "left")).toMatch(/^Top Pages 41 December 2025 Day 41 Dec 30, 2025 Day 40 Dec 29, 2025 /);
    const left = partOf(html, 'data-region="left"');
    expect(months(left)).toEqual(["December 2025: 30", "November 2025: 11"]);
    expect(left, "the one that the centre shows").toMatch(/href="\/a\/Journal41"[^>]* aria-current="true"/);
    const west = { ...owner, cookie: `${owner.cookie}; ${AHEAD_COOKIE}=-600` };
    const there = partOf((await see("/p/Journal", west)).html, 'data-region="left"');
    expect(months(there), "where it is still November").toEqual(["December 2025: 29", "November 2025: 12"]);
  });

  it("has them under the newest one too, for while there is no left pane", async () => {
    const [all, ...others] = below((await see("/p/Journal")).html, "of-left");
    expect(months(all!)).toEqual(["December 2025: 30", "November 2025: 11"]);
    expect(others).toEqual([]);
  });

  it("does not have them beside the full list as well", async () => {
    const { html } = await see("/p/Journal/pages");
    expect(read(html, "left")).toBe("Top Pages 41");
    expect(html, "the pane stays").toContain('class="proj has-left"');
    expect(read(html, "centre")).toMatch(/ Newest .*Day 41 .* Day 1 /);
  });

  it("does not say how far one is, as nobody reads all of them", async () => {
    await env.DB.prepare("insert into visits (user_id, artifact_id, at) values (?, 'Journal3', '2025-12-31')")
      .bind(owner.userId)
      .run();
    expect((await see("/p/Journal")).html).not.toContain("1 of 41");
    expect(wordsOf(partOf((await see("/")).html, 'href="/p/Journal" style'))).toMatch(/ 41 pages/);
  });

  it("marks the page that one reads where it stands at the left, and only there", async () => {
    await fill("Diary", 9);
    const today = await page("Diary", "Today");
    const { html } = await see(`/a/${today}`);
    expect(blocks(html, "left")).toEqual(["months"]);
    expect(partOf(html, 'data-region="left"')).toMatch(new RegExp(`href="/a/${today}"[^>]* aria-current="true"`));
  });
});

describe("a log of more pages than its list has room for", () => {
  it("has the one that is read in the list at the left, however old it is, and a way to all", async () => {
    await fill("Annals", 130);
    const inFront = read((await see("/p/Annals")).html, "left");
    expect(inFront).toMatch(/^Top Pages 130 [\w ]+? Day 130 .* Day 31 Dec 20, 2025 All 130$/);
    // Such a page has no version that could be shown, so one that was published stands in its place.
    const old = await page("Annals", "The old one");
    const at = (day: number) =>
      env.DB.prepare(
        "update artifacts set created_at = (select replace(created_at, ':00.', ':30.') from artifacts where id = ?) where id = ?",
      )
        .bind(`Annals${day}`, old)
        .run();
    const left = async () => partOf((await see(`/a/${old}`)).html, 'data-region="left"');
    await at(20);
    const far = await left();
    expect(wordsOf(far)).toMatch(
      /^Top Pages 131 All 131 December 2025 Day 24 .* Day 21 .* The old one .* Day 20 .* Day 1 Nov 20, 2025$/,
    );
    expect(far).toMatch(new RegExp(`href="/a/${old}"[^>]* aria-current="true"`));
    await at(80);
    expect(wordsOf(await left()), "it is among the newest").toMatch(
      /^Top Pages 131 [\w ]+? Day 130 .* The old one .* All 131$/,
    );
  });
});

describe("the front for such a project", () => {
  it("is for at least eight pages that nobody has given an order", async () => {
    const cases: [string, "log" | "read", ...Parameters<typeof fill>][] = [
      ["one a day", "log", "Eight", 8],
      ["fewer", "read", "Seven", 7],
      ["one below another", "read", "Below", 9, { parent: "case k when 9 then 'Below1' end" }],
      ["one put before the others", "read", "Before", 9, { position: "case k when 9 then 0 else k end" }],
      ["from before pages had positions", "log", "Old", 9, { position: "0" }],
      ["published as one set", "read", "Set", 9, { set: "'S1'" }],
      ["all in one evening", "read", "Evening", 9, { created: "'2025-11-19', '+' || k || ' minutes'" }],
    ];
    for (const [what, standard, project, ...more] of cases) {
      await fill(project, ...more);
      expect((await front(project)).standard, what).toBe(standard);
    }
  });

  it("is offered to a project that began as something to read, and has grown into a log since", async () => {
    await fill("Notes", 12);
    const trash = (after: string) =>
      env.DB.prepare(`update artifacts set deleted_at = ${after} where project = 'Notes' and position > 7`).run();
    const panel = async () => wordsOf(partOf((await see("/p/Notes?panel=ask")).html, 'data-key="ask"'));
    const latest = async () => /Day \d+/.exec(read((await see("/p/Notes/pages")).html, "centre"))![0];
    await trash("created_at");
    expect((await front("Notes")).standard).toBe("read");
    expect(await panel()).not.toContain("Switch to");
    await trash("null");
    expect(await panel()).toContain("Switch to a screen that begins with the newest page");
    const { hint, change: n } = await front("Notes");
    expect(hint.say).toContain("it would begin with the one for a log");
    expect(await latest(), "one reads them from the first on").toBe("Day 1");
    await change("Notes", n, hint.steps, { asked: "Yes, do" });
    expect((await front("Notes")).shape).toEqual(STANDARD_SHAPES.log);
    expect(await latest()).toBe("Day 12");
  });
});

describe("a list by months", () => {
  it("can stand in every front, and of issues as well", async () => {
    for (const title of ["Paint the pier", "Repair the crane", "Count the boats"])
      await issue("Harbor", title, { key: "HAR" });
    await env.DB.prepare("update issues set created_at = '2025-0' || ((number + 1) / 2) || '-05T09:00:00.000Z'").run();
    const lately = {
      id: "lately",
      show: "list",
      of: "issues",
      title: "Lately",
      group: "opened",
      fields: ["title", "key"],
    };
    await change("Harbor", 0, [{ put: lately, in: "right" }], { asked: "By months" });
    const block = partOf((await see("/p/Harbor")).html, 'data-block="lately"');
    expect(wordsOf(block)).toMatch(/^Lately 3 February 2025 Count the boats HAR-3 January 2025 /);
    await change("Harbor", 1, [{ put: { id: "lately", sort: "opened" } }], { asked: "The first ones first" });
    expect(months(partOf((await see("/p/Harbor")).html, 'data-block="lately"'))).toEqual([
      "January 2025: 2",
      "February 2025: 1",
    ]);
  });
});
