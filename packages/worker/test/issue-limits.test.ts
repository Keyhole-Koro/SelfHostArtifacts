/**
 * What Cloudflare's free plan allows (developers.cloudflare.com/d1/platform/limits and …/pricing): one request asks D1 at
 * most 50 times, where a batch counts as once, and all of a day's requests read 5 million rows. Whatever an issue has, a
 * page or a call stays well below the first, and what is asked again and again costs next to none of the second.
 */

import { beforeAll, describe, expect, it } from "@artifact/testing";
import { app } from "../src/index.ts";
import {
  createDevice,
  ORIGIN,
  publish,
  sessionCookie,
  signedJson,
  signedRequest,
  type TestDevice,
} from "./support/helpers.ts";
import { createExecutionContext, env, waitOnExecutionContext } from "./support/runtime.ts";

/** The database, with what is asked of it. */
function counted(db: D1Database): { db: D1Database; spent: { asked: number; read: number } } {
  const spent = { asked: 0, read: 0 };
  const note = <R extends D1Result>(r: R): R => {
    spent.read += r.meta.rows_read ?? 0; // only the real D1 tells, on which runtime/issue-limits.test.ts runs this
    return r;
  };
  const own = new WeakMap<object, D1PreparedStatement>();
  const wrap = (s: D1PreparedStatement): D1PreparedStatement => {
    const run = async () => {
      spent.asked++;
      return note(await s.all<Record<string, unknown>>());
    };
    const outer = {
      bind: (...values: unknown[]) => wrap(s.bind(...values)),
      all: run,
      run,
      first: async (column?: string) => {
        const row = (await run()).results[0];
        return row === undefined ? null : column === undefined ? row : row[column];
      },
    } as unknown as D1PreparedStatement;
    own.set(outer, s);
    return outer;
  };
  const batch = async (all: D1PreparedStatement[]) => {
    spent.asked++;
    return (await db.batch(all.map((s) => own.get(s)!))).map(note);
  };
  return { db: { prepare: (sql: string) => wrap(db.prepare(sql)), batch } as unknown as D1Database, spent };
}

let device: TestDevice;
let owner: { cookie: string; csrf: string; userId: string };
let viewer: { cookie: string; csrf: string; userId: string };
const P = "Limits";
const costs: { name: string; asked: number; read: number }[] = [];

async function cost(name: string, request: Request, status: number): Promise<string> {
  const { db, spent } = counted(env.DB);
  const ctx = createExecutionContext();
  const res = await app.fetch(request, { ...env, DB: db }, ctx);
  const text = await res.text();
  await waitOnExecutionContext(ctx);
  expect(res.status, `${name}: ${text.slice(0, 300)}`).toBe(status);
  costs.push({ name, ...spent });
  return text;
}
const get = (path: string, who = owner) =>
  new Request(ORIGIN + path, { headers: { cookie: who.cookie }, redirect: "manual" });
const form = (path: string, fields: Record<string, string>) =>
  new Request(ORIGIN + path, {
    method: "POST",
    headers: { cookie: owner.cookie, origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrf: owner.csrf, ...fields }).toString(),
    redirect: "manual",
  });
const api = (method: string, path: string, json?: object) =>
  signedRequest(device, method, `/api/v1/issues${path}`, json ? { body: JSON.stringify(json) } : {});
const T = (d: number) => `2026-10-${String(d).padStart(2, "0")}T00:00:00.000Z`;
const some = <V>(n: number, f: (k: number) => V): V[] => Array.from({ length: n }, (_, k) => f(k + 1));

/** An issue from elsewhere, with much on every tenth. */
const brought = (number: number) => ({
  id: `lim-${number}`,
  number,
  title: `Thing ${number}`,
  body: `- [ ] a\n- [x] b\n\nLIM-${number + 1}`,
  state: "todo",
  priority: 2,
  labels: some(3, (k) => `label ${k}`),
  milestone: "m1",
  author: "Kim",
  created_at: T(1),
  updated_at: T(2),
  refs: some(number % 10 === 1 ? 20 : 1, (k) => ({
    url: `https://github.com/o/limits/pull/${number * 100 + k}`,
    kind: "pull",
    title: `Pull ${k}`,
    state: "merged",
    closes: true,
  })),
  comments: some(number % 10 === 1 ? 40 : 2, (k) => ({
    id: `lim-${number}-${k}`,
    author: "Kim",
    body: `Comment ${k} on LIM-${k}`,
    created_at: T(3),
  })),
});

beforeAll(async () => {
  device = await createDevice("laptop");
  [owner, viewer] = [await sessionCookie("root"), await sessionCookie("viewer")];
  await env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, device.id).run();
  // Some other projects, one of them for members only.
  for (const [k, name] of ["Alpha", "Beta", "Gamma", "Delta"].entries())
    await signedJson(device, "POST", "/api/v1/issues", {
      project: name,
      key: `K${"ABCD"[k]}`,
      title: `In ${name}`,
      decision: "Go?",
    });
  await env.DB.prepare("insert or replace into spaces (name, access, created_at) values ('Delta', 'members', ?)")
    .bind(T(1))
    .run();
});

describe("what a request asks of the database", () => {
  it("stays below what the free plan allows", async () => {
    await cost(
      "bring milestones",
      await api("POST", "/import", {
        project: P,
        key: "LIM",
        from: "linear",
        highest: 60,
        milestones: some(40, (k) => ({ id: `m${k}`, name: `Milestone ${k}`, created_at: T(1) })),
      }),
      200,
    );
    for (const from of [0, 1, 2])
      await cost(
        "bring 20 issues",
        await api("POST", "/import", {
          project: P,
          key: "LIM",
          from: "linear",
          issues: some(20, (k) => brought(from * 20 + k)),
        }),
        200,
      );
    await cost(
      "bring them again",
      await api("POST", "/import", {
        project: P,
        key: "LIM",
        from: "linear",
        issues: some(20, (k) => ({ ...brought(k), title: `Thing ${k} again` })),
      }),
      200,
    );
    await cost(
      "bring what is between them",
      await api("POST", "/import", {
        project: P,
        key: "LIM",
        from: "linear",
        relations: {
          parents: some(30, (k) => ({ child: `lim-${k + 1}`, parent: "lim-1" })),
          links: some(50, (k) => ({ from: `lim-${k}`, to: `lim-${k + 1}`, kind: "related" })),
        },
      }),
      200,
    );

    const pages = await Promise.all(
      some(6, (k) => publish(device, { "index.html": `<h1>${k}</h1>` }, { title: `Page ${k}`, project: P })),
    );
    const keys = (from: number) => some(20, (k) => `LIM-${from + k}`);
    const made = JSON.parse(
      await cost(
        "make an issue with everything",
        await api("POST", "", {
          project: P,
          title: "Everything",
          body: `${keys(0).join(" ")}\n${pages.map((p) => `${ORIGIN}/a/${p.body.id}`).join("\n")}\n- [ ] one\n- [ ] two`,
          state: "in_progress",
          labels: some(10, (k) => `more ${k}`),
          parent: "LIM-1",
          milestone: "Milestone 1",
          branch: "lim-all",
          blocks: keys(0),
          blocked_by: keys(20),
          related: keys(40),
          links: some(30, (k) => ({ url: `https://example.com/${k}`, title: `Link ${k}` })),
          decision: "Which?",
          choices: ["a", "b"],
        }),
        201,
      ),
    ) as { issue: { key: string; questions: { id: string; as_of: string }[] } };
    const { key, questions } = made.issue;
    await cost(
      "change much of an issue",
      await api("PATCH", `/${key}`, {
        title: "Everything else",
        body: `${keys(10).join(" ")}\n- [ ] one\n- [ ] two`,
        state: "in_review",
        add_labels: ["x", "y"],
        remove_labels: ["more 1"],
        milestone: "Milestone 2",
        unlink: keys(0),
        related: keys(20),
        links: some(20, (k) => ({ url: `https://example.org/${k}` })),
        remove_links: some(20, (k) => `https://example.com/${k}`),
        check: ["one"],
      }),
      200,
    );
    await cost(
      "ask something",
      await api("POST", `/${key}/comments`, {
        body: `Shall we? ${keys(0).join(" ")}`,
        ask: true,
        choices: ["Yes", "No"],
      }),
      201,
    );
    await cost(
      "tell of 20 pull requests",
      await api("POST", "/pulls", {
        pulls: some(20, (k) => ({
          url: `https://github.com/o/limits/pull/${9000 + k}`,
          title: `LIM-${k} and LIM-${k + 20}`,
          body: `Fixes LIM-${k + 30}`,
          branch: `lim-${k}`,
          state: "merged",
          into_default: true,
        })),
      }),
      200,
    );

    await cost("ask for a hook", await api("POST", "/hooks", { source: "o/limits", project: P }), 201);
    for (const [name, path] of [
      ["list", ""],
      ["list of 200", "?state=all&limit=200"],
      ["search", "?q=thing+comment&state=all"],
      ["one", `/${key}`],
      ["one with 40 comments", "/LIM-1"],
      ["projects", "/trackers"],
      ["anything new?", "/pulse"],
      ["hooks", "/hooks"],
    ] as const)
      await cost(`api: ${name}`, await api("GET", path), 200);

    for (const [who, session] of [
      ["owner", owner],
      ["viewer", viewer],
    ] as const) {
      for (const path of [
        "/issues",
        "/issues?view=board",
        `/issues?project=${P}`,
        `/issues?project=${P}&state=todo`,
        "/issues?state=deciding",
        "/issues?q=thing",
        "/issues/pulse",
        "/issues/options",
        "/issues/LIM-1",
        `/issues/${key}`,
        `/issues/new?project=${P}`,
        "/",
        "/search?q=thing",
        `/a/${pages[0]!.body.id}`,
      ]) {
        await cost(
          `${who}: ${path.replace(key, "one").replace(/\/a\/.*/, "/a/page")}`,
          get(path, session),
          path.includes("/new") && who === "viewer" ? 403 : 200,
        );
      }
    }
    await cost("owner: settings", get("/issues/settings"), 200);

    await cost(
      "form: decide",
      form(`/issues/${key}/comments`, {
        body: "Yes",
        decides: "1",
        reply_to: questions[0]!.id,
        as_of: questions[0]!.as_of,
      }),
      303,
    );
    await cost("form: move", form(`/issues/${key}`, { state: "done" }), 303);
    await cost("form: comment", form(`/issues/${key}/comments`, { body: keys(0).join(" ") }), 303);

    expect(costs.filter((c) => c.asked > 40)).toEqual([]);
    // There are 65 issues, and a page reads its lists several times: far less than each milestone or label times each issue.
    expect(costs.filter((c) => !c.name.startsWith("bring") && c.read > 65 * 100)).toEqual([]);
    expect(costs.filter((c) => /pulse|anything new/.test(c.name) && c.read > 15)).toEqual([]);
  });
});
