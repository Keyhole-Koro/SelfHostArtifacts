/**
 * What the screens of a large project ask of the database. Cloudflare's free plan has 5 million rows a day for all
 * requests together, and SQLite chooses how it finds them: a query that goes through a whole project for each of its
 * rows gives the right answer, and uses up the day.
 */
import type { FrontStep } from "@artifact/shared";
import { afterAll, beforeAll, describe, expect, it } from "@artifact/testing";
import { app } from "../src/index.ts";
import { counted, type Spent } from "./support/counted.ts";
import { ORIGIN } from "./support/helpers.ts";
import { begin, change, guest, json, owner, page, see, send } from "./support/project.ts";
import { createExecutionContext, env, waitOnExecutionContext } from "./support/runtime.ts";

const [ISSUES, OPEN, PAGES, CHANGES] = [3000, 300, 300, 40];

/**
 * The rows that a screen may read, not far above what it does read. Only who looks for words, picks a label, or asks for
 * closed issues, may have the 2,700 read that are closed.
 */
const MOST: Record<string, number> = {
  "/p/Harbor": 6_500,
  "/p/Harbor?issues.milestone=Stage+3&issues.label=kind+2": 5_900,
  "/p/Harbor?open=HAR-7": 6_500,
  "/p/Harbor?panel=ask": 6_500,
  "/p/Harbor?panel=past": 6_700,
  "/p/Harbor?look=3": 3_000,
  "/p/Harbor?arrange=0": 6_500,
  "/p/Harbor/issues": 8_000,
  "/p/Harbor/issues?page=3": 8_000,
  "/p/Harbor/issues?issues.waiting=true": 5_800,
  "/p/Harbor/issues?issues.label=area+3": 10_600,
  "/p/Harbor/issues?issues.label=nowhere": 13_100,
  "/p/Harbor/issues?issues.state=done&issues.label=area+3": 39_500,
  "/p/Harbor/issues?q=1234": 7_000,
  "/p/Harbor/issues?q=thing": 19_500,
  "/p/Harbor/issues?q=thing+about": 25_500,
  "/p/Harbor/pages": 4_200,
  "/p/Harbor/pages?order=read": 4_700,
  "/p/Harbor/pages?q=page": 5_700,
  "/p/Pond/pages?q=page": 400,
};
/** Somebody invited has the pages counted that they see, which costs three rows for each. */
const MOST_FOR_GUESTS: Record<string, number> = {
  "/p/Harbor": 8_000,
  "/p/Harbor/issues": 10_000,
  "/p/Harbor/pages": 6_500,
  "/p/Harbor/pages?q=page": 9_300,
};

/** Rows for each k from 1 to n. */
const rows = (n: number, into: string, values: string) =>
  env.DB.prepare(
    `with recursive n(k) as (select 1 union all select k + 1 from n where k < ${n}) insert into ${into} select ${values} from n`,
  );
const day = (k: string) => `strftime('%Y-%m-%dT09:00:00.000Z', '2026-01-01', '+' || (${k} % 300) || ' days')`;

/** A project in which much was done. There are two of them and a small one, and no screen reads the rows of another one. */
async function fillProject(name: string, key: string): Promise<void> {
  await json("POST", "/api/v1/issues/trackers", { project: name, key });
  const state = `case when k > ${OPEN} then 'done' when k % 4 = 0 then 'in_progress' when k % 4 = 1 then 'todo' else 'backlog' end`;
  await env.DB.batch([
    rows(
      8,
      "issue_milestones (id, project, name, created_at)",
      `'${key}m' || k, '${name}', 'Stage ' || k, ${day("k")}`,
    ),
    rows(
      ISSUES,
      "issues (id, project, number, title, body, state, priority, milestone, decision_at, boxes, boxes_done, author_name, created_at, updated_at, closed_at)",
      `'${key}' || k, '${name}', k, 'Thing ' || k, 'About it', ${state}, k % 5, '${key}m' || (k % 8 + 1),
        case when k <= 30 then ${day("k")} end, 3, k % 3, 'Kim', ${day("k")}, ${day("k + 5")}, case when k > ${OPEN} then ${day("k + 5")} end`,
    ),
    rows(
      ISSUES,
      "issue_text (rowid, issue_id, text)",
      `(select 2 * n from issues where id = '${key}' || k), '${key}' || k, 'Thing ' || k || ' About it'`,
    ),
    rows(ISSUES, "issue_labels (issue_id, label)", `'${key}' || k, 'area ' || (k % 12)`),
    rows(ISSUES, "issue_labels (issue_id, label)", `'${key}' || k, 'kind ' || (k % 5)`),
    rows(
      ISSUES,
      "issue_refs (issue_id, url, kind, title, state, created_at, updated_at)",
      `'${key}' || k, 'https://github.com/o/harbor/pull/' || k, 'pull', 'Change ' || k, 'merged', ${day("k")}, ${day("k")}`,
    ),
    rows(
      PAGES,
      "artifacts (id, title, project, position, current_version, created_at, updated_at)",
      `'${key}page' || k, 'Page ' || k, '${name}', k, 1, ${day("k")}, ${day("k")}`,
    ),
    rows(PAGES, "labels (artifact_id, label)", `'${key}page' || k, 'part ' || (k % 6)`),
    rows(PAGES, "page_text (id, title, description, body)", `'${key}page' || k, 'Page ' || k, '', 'What it says'`),
    env.DB.prepare("insert or ignore into spaces (name, created_at) values (?, '2026-01-01T09:00:00.000Z')").bind(name),
  ]);
}

/** A front that is as full as one can be. */
const full: FrontStep[] = [
  { put: { id: "part", show: "pick", of: "pages", field: "label" }, in: "left" },
  { put: { id: "stage", show: "pick", of: "issues", field: "milestone" }, in: "left" },
  {
    put: { id: "table", show: "list", of: "issues", as: "table", fields: ["title", "label", "milestone", "pulls"] },
    in: "centre",
  },
  { put: { id: "steps", show: "steps" }, in: "footer" },
  { put: { id: "tree", show: "list", of: "pages", as: "tree" }, in: "right" },
];

/** To see them: SHOW_COSTS=1 node scripts/test.mjs --runtime front-limits */
const costs: ({ name: string } & Spent)[] = [];
async function cost(path: string, who = owner): Promise<Spent> {
  const name = `${who === guest ? "guest" : "owner"}: ${path}`;
  const { db, spent } = counted(env.DB);
  const ctx = createExecutionContext();
  const request = new Request(ORIGIN + path, { headers: { cookie: who.cookie }, redirect: "manual" });
  const answer = await app.fetch(request, { ...env, DB: db }, ctx);
  const text = await answer.text();
  await waitOnExecutionContext(ctx);
  expect(answer.status, `${name}: ${text.slice(0, 200)}`).toBe(200);
  costs.push({ name, ...spent });
  return spent;
}

afterAll(() => {
  if (process.env["SHOW_COSTS"]) console.table(costs);
});
beforeAll(async () => {
  await begin();
  await fillProject("Harbor", "HAR");
  await fillProject("Pier", "PIE");
  for (let k = 1; k <= 12; k++) await page("Pond", `Page ${k}`);
  await see("/p/Pond");
  for (let k = 0; k < CHANGES; k++)
    await change(
      "Harbor",
      k,
      [k % 2 ? { take_out: "extra" } : { put: { id: "extra", show: "list", of: "pages" }, in: "right" }],
      {
        asked: "Do that",
      },
    );
  await change("Harbor", CHANGES, full, { asked: "All of it" });
  await send("/p/Harbor/front/wishes", { text: "Put the map first" });
});

describe("the screens of a large project", () => {
  it("ask the database a few times, and do not read what they do not show", async () => {
    const tooMuch: object[] = [];
    for (const [who, most] of [
      [owner, MOST],
      [guest, MOST_FOR_GUESTS],
    ] as const)
      for (const [path, allowed] of Object.entries(most)) {
        const spent = await cost(path, who);
        if (spent.asked > 3 || spent.read > allowed) tooMuch.push({ path, allowed, ...spent });
      }
    expect(tooMuch).toEqual([]);
  });

  it("asks next to nothing whether there is anything new", async () => {
    // Most of them are the questions that wait, which are counted for every request of the owner.
    for (const who of [owner, guest]) expect((await cost("/p/Harbor/pulse", who)).read).toBeLessThan(100);
  });
});
