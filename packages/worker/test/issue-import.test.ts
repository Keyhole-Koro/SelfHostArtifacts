import type { IssueImport } from "@artifact/shared";
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { ORIGIN, createDevice, publish, signedFetch, signedJson, type TestDevice } from "./helpers.ts";

let device: TestDevice;
let page: string;
beforeAll(async () => {
  device = await createDevice();
  page = (await publish(device, { "index.html": "x" }, { title: "The report" })).body.id;
});

const T = (d: number) => `2026-10-${String(d).padStart(2, "0")}T00:00:00.000Z`;
type Issue = NonNullable<IssueImport["issues"]>[number];
const issue = (number: number, more: Partial<Issue> = {}): object => ({
  id: `id-${number}`, number, title: `Issue ${number}`, body: "", state: "Todo", priority: 0, labels: [], author: "Kim", created_at: T(1), updated_at: T(2), refs: [], comments: [], ...more,
});
const send = async (json: object, query = "") => {
  const res = await signedJson(device, "POST", `/api/v1/issues/import${query}`, { project: "App", key: "APP", from: "linear", ...json });
  return { status: res.status, body: (await res.json()) as any };
};
const read = async (key: string) => (await (await signedFetch(device, "GET", `/api/v1/issues/${key}`)).json()) as any;

const first = () => ({
  milestones: [{ id: "p1", name: "Launch", body: "Go", created_at: T(1) }],
  issues: [
    issue(7, {
      title: "Card payments", body: `- [x] a\n- [ ] b\n\nsee ${ORIGIN}/a/${page}`, state: "In Review" as any, priority: 2, labels: ["監視・運用", "Bug"], milestone: "p1", decision_at: T(3), started_at: T(2),
      refs: [{ url: "https://github.com/o/app/pull/3", kind: "pull", title: "Pay", state: "merged", closes: true }, { url: "https://example.com/spec", kind: "link", title: "Spec" }],
      comments: [{ id: "c1", author: "Kim", body: "First", created_at: T(2) }, { id: "c2", reply_to: "c1", author: "github", body: "Second", created_at: T(3) }],
    }),
    issue(9, { state: "Done" as any, closed_at: T(5) }),
  ],
});

describe("issues from another tracker", () => {
  it("keep their numbers, times, authors and what hangs on them", async () => {
    expect((await send(first())).body).toEqual({ issues: 2, comments: 2, milestones: 1, links: 0, kept: [] });
    expect((await send({ parents: [{ child: 9, parent: 7 }], links: [{ from: 9, to: 7, kind: "blocks" }, { from: 9, to: 7, kind: "related" }] })).body.links).toBe(2);
    const i = await read("APP-7");
    expect(i).toMatchObject({
      title: "Card payments", state: "in_review", priority: 2, labels: ["Bug", "監視・運用"], milestone: "Launch", decision_since: T(3), created_at: T(1), updated_at: T(2), author: "Kim", by_agent: false, boxes: { done: 1, total: 2 },
      pulls: [{ url: "https://github.com/o/app/pull/3", title: "Pay", state: "merged", closes: true }], parts: { done: 1, total: 1 }, related: [{ key: "APP-9" }],
    });
    expect(i.links).toEqual(expect.arrayContaining([{ url: `${ORIGIN}/a/${page}`, title: "The report", kind: "page" }, { url: "https://example.com/spec", title: "Spec", kind: "link" }]));
    expect(i.comment_list.map((c: any) => [c.author, c.body, c.created_at, c.reply_to === null])).toEqual([["Kim", "First", T(2), true], ["github", "Second", T(3), false]]);
    expect(await read("APP-9")).toMatchObject({ state: "done", closed_at: T(5), parent: "APP-7" });
    // New issues go on after the highest number.
    expect(((await (await signedJson(device, "POST", "/api/v1/issues", { project: "App", title: "New" })).json()) as any).issue.key).toBe("APP-10");
  });

  it("can be brought again: changes come over, and nothing is there twice", async () => {
    const again = first();
    Object.assign(again.issues[0]!, { title: "Card payments, really", labels: ["Bug"], state: "Done" });
    expect((await send(again)).body).toMatchObject({ issues: 2, kept: [] });
    const i = await read("APP-7");
    expect(i).toMatchObject({ title: "Card payments, really", labels: ["Bug"], state: "done" });
    expect(i.comment_list).toHaveLength(2);
    expect(await env.DB.prepare("select count(*) as n from issue_milestones").first("n")).toBe(1);
    expect(await env.DB.prepare("select count(*) as n from issue_text where id = (select id from issues where number = 7)").first("n")).toBe(1);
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
    expect((await send({ issues: [issue(10)] })).body.error.code).toBe("number_taken");
    expect((await send({ key: "XYZ", issues: [issue(20)] })).body.error.code).toBe("tracker_exists");
  });

  it("takes many at once", async () => {
    const many = Array.from({ length: 100 }, (_, k) => issue(100 + k, { labels: ["a", "b"], comments: Array.from({ length: 5 }, (_x, j) => ({ id: `m${k}-${j}`, author: "Kim", body: "x", created_at: T(1 + j) })) as any }));
    expect((await send({ issues: many })).body).toMatchObject({ issues: 100, comments: 500 });
    expect((await read("APP-199")).comment_list).toHaveLength(5);
  });
});
