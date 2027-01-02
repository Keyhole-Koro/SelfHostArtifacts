/**
 * What Cloudflare's free plan allows (developers.cloudflare.com/d1/platform/limits and …/pricing): one request asks D1 at
 * most 1,000 times, where a batch counts as once, and all of a day's requests read 5 million rows. Each time also takes a
 * while, so whatever an issue has, a page or a call asks 40 times at the most. What is asked again and again reads little.
 */

import { beforeAll, describe, expect, it } from "@codesk/testing";
import { app } from "../src/index.ts";
import { counted, type Spent } from "./support/counted.ts";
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

let device: TestDevice;
let owner: { cookie: string; csrf: string; userId: string };
let viewer: { cookie: string; csrf: string; userId: string };
const P = "Limits";
const costs: ({ name: string } & Spent)[] = [];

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
        report: "All of it is made.",
        checked: "Another agent looked at it.",
        tries: some(10, (k) => ({ title: `Try ${k}`, expect: "It is as before" })),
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
      ["runs", "/runs"],
    ] as const)
      await cost(`api: ${name}`, await api("GET", path), 200);

    for (const [who, session] of [
      ["owner", owner],
      ["viewer", viewer],
    ] as const) {
      for (const path of [
        "/issues",
        "/issues?as=board",
        `/p/${P}/issues`,
        `/p/${P}/issues?as=board`,
        `/p/${P}/issues?issues.state=todo`,
        "/issues?issues.waiting=true",
        "/issues?q=thing",
        "/pulse",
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
    await cost("owner: settings", get(`/projects/${P}`), 200);

    // Half of the issues are in review: one of them is looked at, with 40 comments, and is received or given back.
    await env.DB.prepare("update issues set state = 'in_review' where project = ? and (number % 2 = 1 or number = 12)")
      .bind(P)
      .run();
    // Each of the 60 has as much to try as it can have.
    await env.DB.prepare(
      `insert into issue_tries (id, issue_id, place, title, expect, device, created_at)
        select i.id || '-' || n.value, i.id, n.value, 'Try ' || n.value, 'It is as before', 'Phone ' || (n.value % 3), ?1
          from issues i, json_each('[0,1,2,3,4,5,6,7,8,9]') n where i.project = ?2 and i.number <= 60`,
    )
      .bind(T(4), P)
      .run();
    for (const [who, session] of [
      ["owner", owner],
      ["viewer", viewer],
    ] as const)
      for (const path of ["review?issue=LIM-1", "try"])
        await cost(`${who}: ${path}`, get(`/p/${P}/${path}`, session), 200);
    await cost("owner: home with things to try", get("/"), 200);
    const { id } = (await env.DB.prepare(
      "select y.id from issue_tries y join issues i on i.id = y.issue_id where i.number = 1 and y.place = 0",
    ).first<{ id: string }>())!;
    await cost("form: it is right", form(`/issues/LIM-1/tries/${id}`, { good: "1" }), 303);
    await cost("form: take back how it was", form(`/issues/LIM-1/tries/${id}`, { take_back: "1" }), 303);
    await cost("form: it is not right", form(`/issues/LIM-1/tries/${id}`, { body: "It is not." }), 303);
    const { version } = (await env.DB.prepare("select version from issues where project = ? and number = 1")
      .bind(P)
      .first<{ version: number }>())!;
    await cost("form: receive", form("/issues/LIM-1/accept", { version: `${version}` }), 303);
    await cost("form: take back", form("/issues/LIM-1/accept", { take_back: "1" }), 303);
    await cost("form: give back", form("/issues/LIM-1/return", { body: "Once more." }), 303);
    await cost("form: who receives it", form("/issues/LIM-3/receiver", { receiver: viewer.userId }), 303);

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

    // A sprint of 25 issues: one plans it, looks at it, starts it and follows it.
    const sprints = async (method: string, path: string, json?: object) =>
      signedRequest(device, method, `/api/v1/sprints${path}`, json ? { body: JSON.stringify(json) } : {});
    await env.DB.prepare("update issues set state = 'todo' where project = ? and number between 10 and 50")
      .bind(P)
      .run();
    const add = some(25, (k) => ({ key: `LIM-${k + 20}`, why: "It is time" }));
    await cost("bring 25 into the plan", await sprints("POST", "/plan", { project: P, goal: "All is new", add }), 200);
    await cost("sprint: put one more in", form("/issues/LIM-12/sprint", { what: "in" }), 303);
    await cost("sprint: move it", form("/issues/LIM-12/sprint", { what: "up" }), 303);
    const plan = await cost("sprint: the plan", get(`/p/${P}/plan`), 200);
    const seen = [...plan.matchAll(/name="seen" value="([^"]+)"/g)].map(([, value]) => ["seen", value!]);
    expect(seen).toHaveLength(26);
    const start = new URLSearchParams([["csrf", owner.csrf], ...seen]);
    const headers = { cookie: owner.cookie, origin: ORIGIN };
    await cost(
      "sprint: start",
      new Request(`${ORIGIN}/p/${P}/plan/start`, { method: "POST", headers, body: start }),
      303,
    );
    await env.DB.prepare("update issues set version = version + 1, state = 'done' where project = ? and number < 40")
      .bind(P)
      .run();
    await cost("sprint: read by an agent", await sprints("GET", `?project=${P}`), 200);
    for (const [who, session] of [
      ["owner", owner],
      ["viewer", viewer],
    ] as const)
      for (const path of ["sprint", "sprint?open=LIM-41", "plan"])
        await cost(`sprint, ${who}: ${path}`, get(`/p/${P}/${path}`, session), 200);
    await env.DB.prepare("update issues set state = 'done' where project = ?").bind(P).run();
    await cost("sprint: once it is over", get(`/p/${P}/sprint`), 200);
    await env.DB.prepare("update issues set state = 'todo' where project = ? and number > 20").bind(P).run();

    // Conversations with agents change with every turn, and each change is told: 46 of them on two computers.
    const desk = await createDevice("desk");
    const told = (who: TestDevice, method: string, path: string, json?: object) =>
      signedRequest(who, method, `/api/v1/issues${path}`, json ? { body: JSON.stringify(json) } : {});
    const sessions = some(40, (k) => ({
      key: `LIM-${k}`,
      session: `claude:${k}`,
      state: "working",
      name: `Thing ${k}`,
    }));
    const deck = "https://deck.example.com";
    await cost(
      "work: tell all 40 conversations of a computer",
      await told(device, "POST", "/work", { deck, sessions }),
      200,
    );
    for (const k of some(6, (n) => n))
      await cost(
        "work: tell of a conversation",
        await told(desk, "POST", `/LIM-${k}/work`, { session: `codex:${k}`, state: "asking", agent: "codex" }),
        200,
      );
    await cost(
      "work: tell that it stands otherwise",
      await told(device, "POST", "/LIM-1/work", { session: "claude:1", state: "waiting", at: Date.now() }),
      200,
    );
    await cost(
      "work: tell that it has ended",
      await told(desk, "POST", "/LIM-6/work", { session: "codex:6", state: "ended" }),
      200,
    );
    await cost("work: tell all 40 again", await told(device, "POST", "/work", { deck, sessions }), 200);
    await cost("work: name the Deck", await told(device, "POST", "/deck", { url: deck }), 200);
    await cost("work: all conversations", await told(desk, "GET", "/work"), 200);
    await cost("work: anything new?", await told(desk, "GET", "/pulse"), 200);
    await cost("work: list", await told(desk, "GET", ""), 200);
    await cost("work: list of 200", await told(desk, "GET", "?state=all&limit=200"), 200);
    await cost("work: one", await told(desk, "GET", "/LIM-1"), 200);
    // A computer that takes up reviewed issues by itself asks for the next one whenever something has changed.
    await env.DB.prepare("update issues set reviewed_at = ? where project = ? and state = 'todo' and number > 20")
      .bind(T(5), P)
      .run();
    await cost("next: say that it takes them up", await told(desk, "POST", "/takes", { projects: [P] }), 200);
    await cost("next: an issue to take up", await told(desk, "POST", "/next", { projects: [P] }), 200);
    await cost("next: none of these projects", await told(desk, "POST", "/next", { projects: ["Alpha"] }), 200);
    for (const [who, session] of [
      ["owner", owner],
      ["viewer", viewer],
    ] as const)
      for (const path of [
        "/issues",
        `/p/${P}/issues?as=board`,
        "/pulse",
        `/p/${P}/pulse`,
        "/issues/LIM-1",
        "/issues/work?all=LIM-1",
      ])
        await cost(`work, ${who}: ${path}`, get(path, session), 200);

    expect(costs.filter((c) => c.asked > 40)).toEqual([]);
    // There are 65 issues, and a page reads its lists several times: far less than each milestone or label times each issue.
    expect(costs.filter((c) => !c.name.startsWith("bring") && c.read > 65 * 100)).toEqual([]);
    // Open screens ask for this twice a minute. It takes a few rows, and for somebody invited so many for each project.
    const beforeWork = costs.filter((c) => !c.name.startsWith("work"));
    expect(beforeWork.filter((c) => /pulse|anything new/.test(c.name) && c.read > 70)).toEqual([]);
    // A program tells of a conversation with every turn of it. A new one reads the records of all computers once, to count
    // those of its own (40 at the most for each), one that is known a handful; all 40 at once so much for each. Whoever
    // looks again and again reads one row more for each conversation that there is.
    const most: Record<string, number> = {
      "tell of a conversation": 150,
      "tell that it stands otherwise": 50,
      "tell that it has ended": 50,
      "tell all 40 conversations of a computer": 40 * 50,
      "tell all 40 again": 40 * 50,
      "name the Deck": 10,
      "all conversations": 46 * 10,
      "anything new?": 70 + 46,
    };
    expect(costs.filter((c) => c.read > (most[c.name.replace(/^work: /, "")] ?? Infinity))).toEqual([]);
    // An open screen asks this twice a minute too, and its word for the conversations is one row more for each of them;
    // for somebody invited four, as each is looked up with its issue and project. Only when that word is another one does
    // the screen ask for its marks, which reads the conversations and none of the issues: a tenth of the list.
    const screens: Record<string, number> = { owner: 70 + 46, viewer: 70 + 46 * 4 };
    expect(costs.filter((c) => /^work, .*pulse/.test(c.name) && c.read > screens[c.name.split(/[ :]/)[1]!]!)).toEqual(
      [],
    );
    expect(costs.filter((c) => c.name.includes("/issues/work") && (c.read > 46 * 10 || c.asked > 2))).toEqual([]);
  });
});
