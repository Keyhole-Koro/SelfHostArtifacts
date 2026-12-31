/**
 * What the screens of a large project ask of the database, and those of a site with two of them. Cloudflare's
 * free plan has 5 million rows a day for all requests together, and SQLite chooses how it finds them: a query that goes
 * through a whole project for each of its rows gives the right answer, and uses up the day.
 */
import type { FrontStep } from "@codesk/shared";
import { afterAll, beforeAll, describe, expect, it } from "@codesk/testing";
import { app } from "../src/index.ts";
import { counted, type Spent } from "./support/counted.ts";
import { ORIGIN, publish, signedRequest } from "./support/helpers.ts";
import { agent, begin, change, guest, json, owner, page, see, send } from "./support/project.ts";
import { createExecutionContext, env, waitOnExecutionContext } from "./support/runtime.ts";

const [ISSUES, OPEN, PAGES, COMMENTS, CHANGES] = [3000, 300, 300, 200, 40];

/**
 * The rows that a screen may read, not far above what it does read. Only who looks for words, picks a label, or asks for
 * closed issues, may have the 2,700 read that are closed. No open issue has the label "over". Up to 450 are for the bell of
 * somebody who has read nothing yet. A list of issues looks for the conversations that work on each row, and every screen
 * for the word that says whether those have changed: up to some seventy rows where nobody works on anything. Every screen
 * counts what waits for whoever looks at it, twice: at the bell and by project. That is two rows for each, of 60 issues here.
 */
const MOST: Record<string, number> = {
  "/": 1_850,
  "/p/Harbor": 7_300,
  "/p/Harbor?issues.milestone=Stage+3&issues.label=kind+2": 6_600,
  "/p/Harbor?open=HAR-7": 7_300,
  "/p/Harbor?panel=ask": 7_300,
  "/p/Harbor?panel=past": 7_500,
  "/p/Harbor?look=3": 3_800,
  "/p/Harbor?arrange=0": 7_300,
  "/p/Harbor/issues": 8_600,
  "/p/Harbor/issues?page=3": 8_600,
  "/p/Harbor/issues?issues.waiting=true": 6_400,
  "/p/Harbor/issues?issues.label=area+3": 11_200,
  "/p/Harbor/issues?issues.label=nowhere": 13_700,
  "/p/Harbor/issues?issues.label=over": 40_000,
  "/p/Harbor/issues?issues.state=done&issues.label=area+3": 39_700,
  "/p/Harbor/issues?q=1234": 7_600,
  "/p/Harbor/issues?q=thing": 20_000,
  "/p/Harbor/issues?q=thing+about": 26_000,
  "/p/Harbor/issues?as=board": 8_600,
  "/p/Harbor/issues?as=board&issues.label=area+3": 17_100,
  "/p/Harbor/issues?as=board&q=thing": 34_000,
  "/p/Harbor/pages": 4_800,
  "/p/Harbor/pages?order=read": 5_500,
  "/p/Harbor/pages?q=page": 6_300,
  "/p/Pond/pages?q=page": 1_100,
  "/new?project=Harbor": 5_700,
  // With the names of those who can be named behind an "@": a comment is begun at any passage, in a card.
  "/a/HARpage7": 6_100,
  "/a/HARpage7?comments=1": 6_400,
  "/a/HARpage7?about=1": 7_900,
  "/a/HARpage7?versions=1": 6_000,
  "/issues/HAR-7": 7_200,
  "/issues/HAR-7?edit=1": 7_200,
  "/issues/new?project=Harbor": 6_700,
  "/issues": 11_500,
  "/issues?open=HAR-7": 11_600,
  "/issues?as=board": 12_200,
  "/issues?issues.waiting=true": 7_100,
  "/issues?q=1234": 8_900,
  "/pages": 6_100,
  "/pages?pages.label=part+3": 8_100,
  "/pages?project=": 2_800,
  "/activity": 3_100,
  "/activity?project=Harbor": 3_000,
  "/notifications": 1_300,
  "/search": 1_000,
  "/search?q=1234": 7_000,
  "/search?q=thing": 32_000,
  // Its first hit is in the address of a link: the excerpt is cut anew from the text of that one page, read by its key.
  "/search?q=tideway": 1_000,
};
/** Somebody invited has the pages counted that they see, which costs three rows for each, and seven for each at the bell. */
const MOST_FOR_GUESTS: Record<string, number> = {
  "/": 2_250,
  "/p/Harbor": 9_700,
  "/p/Harbor/issues": 11_600,
  "/p/Harbor/issues?as=board": 11_700,
  "/p/Harbor/pages": 8_000,
  "/p/Harbor/pages?q=page": 10_800,
  "/a/HARpage7": 9_700,
  "/a/HARpage7?about=1": 9_800,
  "/issues/HAR-7": 10_300,
  "/issues": 13_700,
  "/issues?as=board": 14_500,
  "/pages": 10_900,
  "/activity": 5_400,
  "/activity?project=Harbor": 5_500,
  "/notifications": 2_400,
  "/search": 1_900,
  "/search?q=thing": 39_000,
};

/** What agents ask for most. A change of an issue and a list of them end with a note about the project. */
const MOST_FOR_AGENTS: Record<string, [allowed: number, body?: object]> = {
  "GET /api/v1/fronts?project=Harbor": [7_500],
  "POST /api/v1/fronts": [
    7_500,
    { project: "Harbor", base: CHANGES + 1, steps: [{ fold: ["right"] }], asked: "Fold it", what: "Folds the tree" },
  ],
  "GET /api/v1/issues?project=Harbor": [4_800],
  "POST /api/v1/issues": [250, { project: "Harbor", title: "Grease the crane" }],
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
    rows(200, "issue_labels (issue_id, label)", `'${key}' || (${OPEN} + k), 'over'`),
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
    rows(
      PAGES,
      "versions (artifact_id, version, entry, files, created_by, created_at)",
      `'${key}page' || k, 1, 'index.md', '{}', 'kim', ${day("k")}`,
    ),
    // Each links to one of the first pages, about one of which there has been much to say.
    rows(PAGES, "links (from_id, to_id)", `'${key}page' || k, '${key}page' || (k % 7 + 1)`),
    rows(
      COMMENTS,
      "comments (id, artifact_id, version, reply_to, author_name, body, resolved_at, created_at)",
      `'${key}said' || k, '${key}page7', 1, case when k % 4 then '${key}said' || (k - k % 4) end, 'Kim', 'See page ' || k,
        case when k % 8 = 0 then ${day("k")} end, ${day("k")}`,
    ),
    rows(
      ISSUES,
      "activity (id, at, artifact_id, project, kind, actor_name)",
      `'${key}did' || k, ${day("k")}, '${key}page' || (k % ${PAGES} + 1), '${name}', 'updated', 'Kim'`,
    ),
    ...[owner, guest].map(({ userId }) =>
      rows(
        ISSUES,
        "notifications (id, user_id, activity_id, reason, created_at)",
        `'${key}told${userId}' || k, '${userId}', '${key}did' || k, 'watching', ${day("k")}`,
      ),
    ),
    rows(PAGES, "page_text (id, title, description, body)", `'${key}page' || k, 'Page ' || k, '', 'What it says'`),
    env.DB.prepare("insert or ignore into spaces (name, created_at) values (?, '2026-01-01T09:00:00.000Z')").bind(name),
    env.DB.prepare(`update issue_trackers set next = ${ISSUES + 1} where project = ?`).bind(name),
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
async function costOf(name: string, request: Request): Promise<Spent> {
  const { db, spent } = counted(env.DB);
  const ctx = createExecutionContext();
  const answer = await app.fetch(request, { ...env, DB: db }, ctx);
  const text = await answer.text();
  await waitOnExecutionContext(ctx);
  expect(answer.ok, `${name}: ${answer.status} ${text.slice(0, 200)}`).toBe(true);
  costs.push({ name, ...spent });
  return spent;
}
const cost = (path: string, who = owner): Promise<Spent> =>
  costOf(
    `${who === guest ? "guest" : "owner"}: ${path}`,
    new Request(ORIGIN + path, { headers: { cookie: who.cookie }, redirect: "manual" }),
  );

afterAll(() => {
  if (process.env["SHOW_COSTS"]) console.table(costs);
});
beforeAll(async () => {
  await begin();
  await fillProject("Harbor", "HAR");
  await fillProject("Pier", "PIE");
  // One of them has a word in the address of a link, far before its text says it.
  const text = `See [the chart](/a/chart#tideway) of the shoals.\n\n${"The tide is high. ".repeat(12)}\n\nThe tideway is deep.`;
  for (let k = 1; k <= 12; k++) await page("Pond", `Page ${k}`, k === 12 ? { text } : {});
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

describe("the screens of a large project, and those of its site", () => {
  it("ask the database a few times, and do not read what they do not show", async () => {
    const tooMuch: object[] = [];
    for (const [who, most] of [
      [owner, MOST],
      [guest, MOST_FOR_GUESTS],
    ] as const)
      for (const [path, allowed] of Object.entries(most)) {
        const spent = await cost(path, who);
        // A search asks for pages and for issues at the same time, each by itself, and an issue for all that hangs on it.
        // Once more for the texts of which it cuts an excerpt anew.
        // For a page that goes with what stands beside it; and to open one notes that they have read it.
        const times = path.startsWith("/search?")
          ? 4 + Number(path.endsWith("tideway"))
          : path.startsWith("/issues/")
            ? 6
            : path.startsWith("/a/")
              ? 7
              : 3;
        if (spent.asked > times || spent.read > allowed) tooMuch.push({ path, allowed, ...spent });
      }
    expect(tooMuch).toEqual([]);
  });

  it("tells agents about it without reading all that was ever done there", async () => {
    const tooMuch: object[] = [];
    for (const [name, [allowed, body]] of Object.entries(MOST_FOR_AGENTS)) {
      const [method, path] = name.split(" ") as [string, string];
      const request = await signedRequest(agent, method, path, body ? { body: JSON.stringify(body) } : {});
      const spent = await costOf(`agent: ${name}`, request);
      if (spent.asked > 12 || spent.read > allowed) tooMuch.push({ name, allowed, ...spent });
    }
    expect(tooMuch).toEqual([]);
  });

  it("asks no more where one writes a page or compares two versions of it", async () => {
    for (const entry of ["index.md", "index.html"]) {
      const files = (words: string) => ({ [entry]: `<p>${words}</p>`, "more.css": "p { color: red }" });
      const { id } = (await publish(agent, files("One"), { title: "Written", project: "Harbor", entry })).body;
      await publish(agent, files("Two"), { id, entry, base_version: 1 });
      const most = {
        // To write in Markdown one is offered the labels of the project, too.
        [`/a/${id}/edit`]: entry === "index.md" ? 7_900 : 6_000,
        [`/a/${id}/diff?from=1&to=2`]: 5_900,
        [`/a/${id}/files?path=more.css`]: entry === "index.html" ? 60 : 0,
        [`/a/${id}/links?q=page+7`]: 5_000,
      };
      for (const [path, allowed] of Object.entries(most))
        if (allowed) expect((await cost(path)).read, path).toBeLessThan(allowed);
    }
  });

  it("asks next to nothing whether there is anything new", async () => {
    for (const pulse of ["/p/Harbor/pulse", "/pulse", "/a/HARpage7/pulse?project=Harbor"])
      for (const who of [owner, guest]) expect((await cost(pulse, who)).read, pulse).toBeLessThan(60);
  });
});
