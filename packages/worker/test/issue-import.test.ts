import type { IssueImport } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import {
  browserPost,
  createDevice,
  ORIGIN,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
} from "./support/helpers.ts";
import { env } from "./support/runtime.ts";

let device: TestDevice;
let page: string;
beforeAll(async () => {
  device = await createDevice();
  page = (await publish(device, { "index.html": "x" }, { title: "The report" })).body.id;
});

const T = (d: number) => `2026-10-${String(d).padStart(2, "0")}T00:00:00.000Z`;
type Issue = NonNullable<IssueImport["issues"]>[number];
const issue = (number: number, more: Partial<Issue> = {}): object => ({
  id: `id-${number}`,
  number,
  title: `Issue ${number}`,
  body: "",
  state: "Todo",
  priority: 0,
  labels: [],
  author: "Kim",
  created_at: T(1),
  updated_at: T(2),
  refs: [],
  comments: [],
  ...more,
});
const send = async (json: object, query = "") => {
  const res = await signedJson(device, "POST", `/api/v1/issues/import${query}`, {
    project: "App",
    key: "APP",
    from: "linear",
    ...json,
  });
  return { status: res.status, body: (await res.json()) as any };
};
const read = async (key: string) => (await (await signedFetch(device, "GET", `/api/v1/issues/${key}`)).json()) as any;

const first = () => ({
  milestones: [{ id: "p1", name: "Launch", body: "Go", created_at: T(1) }],
  issues: [
    issue(7, {
      title: "Card payments",
      body: `- [x] a\n- [ ] b\n\nsee ${ORIGIN}/a/${page}`,
      state: "In Review" as any,
      priority: 2,
      labels: ["監視・運用", "Bug"],
      milestone: "p1",
      decision_at: T(3),
      started_at: T(2),
      refs: [
        { url: "https://github.com/o/app/pull/3", kind: "pull", title: "Pay", state: "merged", closes: true },
        { url: "https://example.com/spec", kind: "link", title: "Spec" },
      ],
      comments: [
        { id: "c1", author: "Kim", body: "First", created_at: T(2) },
        { id: "c2", reply_to: "c1", author: "github", body: "Second", created_at: T(3) },
      ],
    }),
    issue(9, { state: "Done" as any, closed_at: T(5) }),
  ],
});

const between = {
  parents: [{ child: "id-9", parent: "id-7" }],
  links: [
    { from: "id-9", to: "id-7", kind: "blocks" },
    { from: "id-9", to: "id-7", kind: "related" },
  ],
};
const patch = (key: string, json: object) => signedJson(device, "PATCH", `/api/v1/issues/${key}`, json);
/** Starts a tracker of its own, for a test that goes through several imports. */
let started = 0;
function tracker(): { key: string; send: typeof send } {
  const key = `T${String.fromCharCode(65 + started++)}`;
  return { key, send: (json, query) => send({ project: `Project ${key}`, key, ...json }, query) };
}
/** Issues get their ids from the tracker's key, as those of two trackers are never the same. */
const of = (key: string, number: number, more: Partial<Issue> = {}): object =>
  issue(number, { id: `${key}-id-${number}`, ...more });

describe("issues from another tracker", () => {
  it("keep their numbers, times, authors and what hangs on them", async () => {
    expect((await send(first())).body).toEqual({
      issues: 2,
      comments: 2,
      milestones: 1,
      links: 0,
      kept: [],
      moved: [],
      taken: [],
      elsewhere: [],
    });
    expect((await send({ relations: between })).body.links).toBe(2);
    const i = await read("APP-7");
    expect(i).toMatchObject({
      title: "Card payments",
      state: "in_review",
      priority: 2,
      labels: ["Bug", "監視・運用"],
      milestone: "Launch",
      decision_since: T(3),
      created_at: T(1),
      updated_at: T(2),
      author: "Kim",
      by_agent: false,
      boxes: { done: 1, total: 2 },
      pulls: [{ url: "https://github.com/o/app/pull/3", title: "Pay", state: "merged", closes: true }],
      parts: { done: 1, total: 1 },
      related: [{ key: "APP-9" }],
    });
    expect(i.links).toEqual(
      expect.arrayContaining([
        { url: `${ORIGIN}/a/${page}`, title: "The report", kind: "page" },
        { url: "https://example.com/spec", title: "Spec", kind: "link" },
      ]),
    );
    expect(i.comment_list.map((c: any) => [c.author, c.body, c.created_at, c.reply_to === null])).toEqual([
      ["Kim", "First", T(2), true],
      ["github", "Second", T(3), false],
    ]);
    expect(await read("APP-9")).toMatchObject({ state: "done", closed_at: T(5), parent: "APP-7" });
    // New issues go on after the highest number.
    expect(
      ((await (await signedJson(device, "POST", "/api/v1/issues", { project: "App", title: "New" })).json()) as any)
        .issue.key,
    ).toBe("APP-10");
  });

  it("can be brought again: changes come over, and nothing is there twice", async () => {
    const again = first();
    Object.assign(again.issues[0]!, { title: "Card payments, really", labels: ["Bug"], state: "Done" });
    expect((await send(again)).body).toMatchObject({ issues: 2, kept: [] });
    const i = await read("APP-7");
    expect(i).toMatchObject({ title: "Card payments, really", labels: ["Bug"], state: "done" });
    expect(i.comment_list).toHaveLength(2);
    expect(await env.DB.prepare("select count(*) as n from issue_milestones").first("n")).toBe(1);
    expect(
      await env.DB.prepare(
        "select count(*) as n from issue_text where issue_id = (select id from issues where number = 7)",
      ).first("n"),
    ).toBe(3);
  });

  it("does not write over what was changed here since", async () => {
    await signedJson(device, "PATCH", "/api/v1/issues/APP-7", { title: "Changed here" });
    await signedJson(device, "POST", "/api/v1/issues/APP-9/comments", { body: "Said here" });
    expect((await send(first())).body).toMatchObject({ issues: 0, kept: ["APP-7", "APP-9"] });
    expect((await read("APP-7")).title).toBe("Changed here");
    expect((await send(first(), "?force=1")).body).toMatchObject({ issues: 2, kept: [] });
    expect((await read("APP-7")).title).toBe("Card payments");
    expect((await read("APP-9")).comments).toBe(1);
  });

  it("does not take the number of another issue, nor another key", async () => {
    // The others come all the same.
    expect((await send({ issues: [issue(10), issue(11)] })).body).toMatchObject({ issues: 1, taken: ["APP-10"] });
    expect(await read("APP-10")).toMatchObject({ title: "New" });
    expect(await read("APP-11")).toMatchObject({ title: "Issue 11" });
    expect((await send({ key: "XYZ", issues: [issue(20)] })).body.error.code).toBe("tracker_exists");
  });

  it("stay where a pull request has moved them here, until their state there is another", async () => {
    const t = tracker();
    const [one, two] = [`${t.key}-1`, `${t.key}-2`];
    const url = "https://github.com/o/app/pull/501";
    const there = (more: object, query = "") =>
      t.send({ issues: [of(t.key, 1, { state: "In Progress" as any, ...more }), of(t.key, 2)] }, query);
    await there({ branch: "kim/one" });
    await signedJson(device, "POST", "/api/v1/issues/pulls", {
      pulls: [{ url, title: `${one}: here`, body: null, branch: "b", state: "merged" }],
    });
    const { closed_at } = await read(one);
    expect(closed_at).not.toBeNull();
    // There, nobody knows of it. Once and again, all else comes over.
    for (const title of ["Renamed there", "And again"]) {
      expect((await there({ title })).body).toMatchObject({ issues: 2, moved: [one], kept: [] });
      expect(await read(one)).toMatchObject({ title, state: "done", closed_at });
    }
    // What happens to it there is news, unless a pull request has moved it here since.
    expect((await there({ state: "Canceled", closed_at: T(9) })).body).toMatchObject({ issues: 2, moved: [] });
    expect(await read(one)).toMatchObject({ state: "canceled", closed_at: T(9) });
    await signedJson(device, "POST", "/api/v1/issues/pulls", {
      pulls: [{ url: `${url}1`, title: `${two}: here`, body: null, branch: "b", state: "open" }],
    });
    const moved = { issues: [of(t.key, 2, { state: "Backlog" as any })] };
    expect((await t.send(moved)).body).toMatchObject({ moved: [two] });
    expect((await read(two)).state).toBe("in_review");
    expect((await t.send(moved, "?force=1")).body).toMatchObject({ moved: [] });
    expect((await read(two)).state).toBe("backlog");
  });

  it("are known by where they are from, when they get another number or project there", async () => {
    const [t, u] = [tracker(), tracker()];
    const at = (n: number) => `${t.key}-id-${n}`;
    const comment = (body: string) => [{ id: `${t.key}-c`, author: "Kim", body, created_at: T(1) }];
    await t.send({ issues: [of(t.key, 1, { comments: comment("One") }), of(t.key, 2)] });
    const renumbered = of(t.key, 5, { id: at(1), title: "Moved away and back", comments: comment("One, edited") });
    const elsewhere = [{ key: `${t.key}-5`, here: `${t.key}-1` }];
    expect((await t.send({ issues: [renumbered, of(t.key, 2)] })).body).toMatchObject({ issues: 2, elsewhere });
    expect(await read(`${t.key}-1`)).toMatchObject({
      title: "Moved away and back",
      comment_list: [{ body: "One, edited" }],
    });
    expect((await signedFetch(device, "GET", `/api/v1/issues/${t.key}-5`)).status).toBe(404);
    // What holds between them holds here too.
    await t.send({ relations: { parents: [{ child: at(2), parent: at(1) }], links: [] } });
    expect((await read(`${t.key}-2`)).parent).toBe(`${t.key}-1`);
    // Somebody changes it here: it is named with the key that it has here.
    await patch(`${t.key}-1`, { priority: 1 });
    expect((await t.send({ issues: [renumbered] })).body).toMatchObject({
      issues: 0,
      kept: [`${t.key}-1`],
      elsewhere,
    });
    // One that belongs to another project there stays in this one here, with its comments.
    const away = { issues: [of(t.key, 7, { id: at(2), title: "In another team" }), of(u.key, 8)] };
    expect((await u.send(away)).body).toMatchObject({
      issues: 1,
      elsewhere: [{ key: `${u.key}-7`, here: `${t.key}-2` }],
    });
    expect((await read(`${t.key}-2`)).title).toBe("Issue 2");
    expect((await signedFetch(device, "GET", `/api/v1/issues/${u.key}-7`)).status).toBe(404);
  });

  it("wait for the owner since the oldest question that is open here, whatever is brought", async () => {
    const t = tracker();
    const bring = (more: Partial<Issue>, query = "") => t.send({ issues: [of(t.key, 1, more)] }, query);
    await bring({});
    const asked = await signedJson(device, "PATCH", `/api/v1/issues/${t.key}-1`, { decision: "Left or right?" });
    const { decision_since } = ((await asked.json()) as any).issue;
    await bring({ decision_at: T(3) }, "?force=1");
    expect(await read(`${t.key}-1`)).toMatchObject({ decision_since, questions: [{ body: "Left or right?" }] });
    await bring({ state: "Done" as any, closed_at: T(5) }, "?force=1");
    expect(await read(`${t.key}-1`)).toMatchObject({ state: "done", decision_since: null });
  });

  it("leaves the numbers that are coming to those that come", async () => {
    const t = tracker();
    await t.send({ highest: 40, milestones: [{ id: `${t.key}-m`, name: "Launch", created_at: T(1) }] });
    const res = await signedJson(device, "POST", "/api/v1/issues", {
      project: `Project ${t.key}`,
      title: "Made meanwhile",
    });
    expect(((await res.json()) as any).issue.key).toBe(`${t.key}-41`);
    expect((await t.send({ issues: [of(t.key, 1), of(t.key, 40)] })).body).toMatchObject({ issues: 2, taken: [] });
  });

  it("leaves alone what hangs on an issue that was changed here, and takes off what is gone there", async () => {
    const t = tracker();
    const at = (n: number) => `${t.key}-id-${n}`;
    await t.send({
      issues: [1, 2, 3, 4].map((n) =>
        of(t.key, n, { comments: [{ id: `${t.key}-c${n}`, author: "Kim", body: "x", created_at: T(1) }] }),
      ),
    });
    const relations = {
      parents: [
        { child: at(2), parent: at(1) },
        { child: at(3), parent: at(1) },
      ],
      links: [
        { from: at(1), to: at(2), kind: "blocks" },
        { from: at(1), to: at(3), kind: "blocks" },
        { from: at(3), to: at(4), kind: "related" },
      ],
    };
    expect((await t.send({ relations })).body.links).toBe(3);
    await patch(`${t.key}-2`, { parent: null, unlink: [`${t.key}-1`] });
    // Somebody deletes a comment of another one here.
    const { id: comment } = (await read(`${t.key}-4`)).comment_list[0];
    const owner = await sessionCookie("root");
    expect(
      (await browserPost(`/issues/${t.key}-4/comments/${comment}/delete`, owner.cookie, { csrf: owner.csrf })).status,
    ).toBe(303);
    const again = await t.send({
      issues: [
        of(t.key, 1),
        of(t.key, 2),
        of(t.key, 3, { title: "Renamed there" }),
        of(t.key, 4, { comments: [{ id: `${t.key}-c4`, author: "Kim", body: "x", created_at: T(1) }] }),
      ],
    });
    expect(again.body).toMatchObject({ issues: 1, kept: [`${t.key}-1`, `${t.key}-2`, `${t.key}-4`] });
    await t.send({ relations: { parents: [], links: relations.links.slice(0, 2) } });
    expect(await read(`${t.key}-2`)).toMatchObject({ parent: null, blocked_by: [] });
    expect((await read(`${t.key}-4`)).comment_list).toEqual([]);
    expect(await read(`${t.key}-3`)).toMatchObject({ title: "Renamed there", comments: 0 });
  });

  it("follows what holds between issues that nobody has changed here", async () => {
    const t = tracker();
    const at = (n: number) => `${t.key}-id-${n}`;
    await t.send({ issues: [1, 2, 3].map((n) => of(t.key, n)) });
    await t.send({
      relations: { parents: [{ child: at(2), parent: at(1) }], links: [{ from: at(1), to: at(3), kind: "blocks" }] },
    });
    expect(await read(`${t.key}-2`)).toMatchObject({ parent: `${t.key}-1` });
    await t.send({ issues: [1, 2, 3].map((n) => of(t.key, n)) });
    expect(await read(`${t.key}-2`)).toMatchObject({ parent: `${t.key}-1` });
    await t.send({
      relations: { parents: [{ child: at(3), parent: at(2) }], links: [{ from: at(3), to: at(1), kind: "related" }] },
    });
    expect(await read(`${t.key}-2`)).toMatchObject({ parent: null });
    expect(await read(`${t.key}-3`)).toMatchObject({
      parent: `${t.key}-2`,
      blocked_by: [],
      related: [{ key: `${t.key}-1` }],
    });
  });

  it("know a milestone by where it is from, whatever it is called", async () => {
    const t = tracker();
    const m = (id: string, name: string, more: object = {}) => ({
      id: `${t.key}-${id}`,
      name,
      created_at: T(1),
      ...more,
    });
    const in_ = (n: number, id: string) => of(t.key, n, { milestone: `${t.key}-${id}` });
    const milestones = async () =>
      (
        await env.DB.prepare(
          "select name, due, closed_at is not null as closed from issue_milestones where project = ? order by name",
        )
          .bind(`Project ${t.key}`)
          .all<any>()
      ).results.map((r) => [r.name, r.due, r.closed]);
    await signedJson(device, "POST", "/api/v1/issues/trackers", { project: `Project ${t.key}`, key: t.key });
    await signedJson(device, "POST", "/api/v1/issues/milestones", {
      project: `Project ${t.key}`,
      name: "made here",
      due: "2027-05-01",
    });
    await t.send({
      milestones: [m("a", "Launch"), m("b", "launch"), m("c", "Made here", { due: "2030-01-01" }), m("d", "Later")],
      issues: [in_(1, "a"), in_(2, "b"), in_(3, "c")],
    });
    // Two of one name stay two, and one made here for it is taken as it is.
    expect(await milestones()).toEqual([
      ["Later", null, 0],
      ["Launch", null, 0],
      ["launch (2)", null, 0],
      ["made here", "2027-05-01", 0],
    ]);
    expect([
      (await read(`${t.key}-1`)).milestone,
      (await read(`${t.key}-2`)).milestone,
      (await read(`${t.key}-3`)).milestone,
    ]).toEqual(["Launch", "launch (2)", "made here"]);
    // Renamed there: the same one. Closed, dated or renamed here: left as it is.
    await signedJson(device, "POST", "/api/v1/issues/milestones", {
      project: `Project ${t.key}`,
      name: "Later",
      rename: "Some day",
      closed: true,
    });
    await t.send({
      milestones: [m("a", "Lift-off", { due: "2027-01-01" }), m("b", "launch"), m("c", "Made here"), m("d", "Later")],
      issues: [in_(1, "a"), in_(2, "d")],
    });
    expect(await milestones()).toEqual([
      ["Lift-off", "2027-01-01", 0],
      ["Some day", null, 1],
      ["launch", null, 0],
      ["made here", "2027-05-01", 0],
    ]);
    expect([(await read(`${t.key}-1`)).milestone, (await read(`${t.key}-2`)).milestone]).toEqual([
      "Lift-off",
      "Some day",
    ]);
  });

  it("keep their pull requests, those that came with them and those that GitHub told of", async () => {
    const t = tracker();
    const url = (n: number) => `https://github.com/o/app/pull/${n}`;
    const refs = [{ url: url(301), kind: "pull", title: "Theirs", state: "open", closes: true }] as any;
    await t.send({ issues: [of(t.key, 1, { state: "In Review" as any, refs })] });
    const tell = (n: number, more: object) =>
      signedJson(device, "POST", "/api/v1/issues/pulls", {
        pulls: [{ url: url(n), title: "No key in it", body: null, branch: "b", ...more }],
      });
    await tell(302, { title: `${t.key}-1: here`, state: "open" });
    // Brought again, both are there; and news of the one that came with the issue, which does not name it, is about it still.
    await t.send({ issues: [of(t.key, 1, { state: "In Review" as any, refs })] });
    expect((await read(`${t.key}-1`)).pulls.map((p: any) => [p.url, p.state])).toEqual([
      [url(301), "open"],
      [url(302), "open"],
    ]);
    await tell(302, { title: `${t.key}-1: here`, state: "merged" });
    await tell(301, { state: "merged" });
    expect(await read(`${t.key}-1`)).toMatchObject({
      state: "done",
      pulls: [{ state: "merged" }, { state: "merged" }],
    });
  });

  it("have names of one line, as in the lists each line is another issue", async () => {
    const { key, send } = tracker();
    const [title, name, branch] = ["Repaint\nHAR-1 [Done] the\tcrane", "Low\r\ntide", "kim/crane\nHAR-2"];
    const milestones = [{ id: "low", name, created_at: T(1) }];
    await send({ milestones, issues: [of(key, 1, { title, branch, milestone: "low" })] });
    expect(await read(`${key}-1`)).toMatchObject({
      title: "Repaint HAR-1 [Done] the crane",
      milestone: "Low tide",
      branch: "kim/crane HAR-2",
    });
  });

  it("takes 20 at once, with much on them, and says so when there are more", async () => {
    const many = Array.from({ length: 21 }, (_, k) =>
      issue(100 + k, {
        labels: ["a", "b"],
        comments: Array.from({ length: 25 }, (_x, j) => ({
          id: `m${k}-${j}`,
          author: "Kim",
          body: "x",
          created_at: T(1 + j),
        })) as any,
      }),
    );
    expect((await send({ issues: many })).status).toBe(400);
    expect((await send({ issues: many.slice(0, 20) })).body).toMatchObject({ issues: 20, comments: 500 });
    expect((await read("APP-119")).comment_list).toHaveLength(25);
  });

  it("are noticed by whoever has the lists open, though they bring the times along that they had there", async () => {
    const pulse = async () => (await signedFetch(device, "GET", "/api/v1/issues/pulse")).text();
    await signedJson(device, "POST", "/api/v1/issues", {
      project: "App",
      key: "APP",
      title: "Newer than all that comes",
    });
    for (const title of ["Fog horn", "Fog bell"]) {
      const before = await pulse();
      await send({ issues: [issue(970, { title })] });
      expect(await pulse()).not.toBe(before);
    }
  });
});
