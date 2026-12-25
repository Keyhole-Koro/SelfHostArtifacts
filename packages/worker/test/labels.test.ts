import { describe, expect, it } from "@artifact/testing";
import { splitLabels } from "../src/pages/search.ts";
import {
  browserGet,
  browserPost,
  createDevice,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
} from "./support/helpers.ts";
import { env } from "./support/runtime.ts";

const PAGE = { "index.html": "<p>hi</p>" };

async function call<T>(
  device: TestDevice,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: T }> {
  const res =
    body === undefined ? await signedFetch(device, method, path) : await signedJson(device, method, path, body);
  return { status: res.status, body: (await res.json()) as T };
}

describe("labels", () => {
  it("are set when publishing, kept when an update leaves them out, and listed with the page", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, {
      title: "Choosing a database",
      labels: ["Decision", "decision", "storage notes"],
    });
    expect(page.status).toBe(201);
    let detail = await call<{ labels: string[] }>(device, "GET", `/api/v1/artifacts/${page.body.id}`);
    expect(detail.body.labels).toEqual(["decision", "storage-notes"]);
    await publish(device, PAGE, { id: page.body.id, title: "Choosing a database" });
    detail = await call<{ labels: string[] }>(device, "GET", `/api/v1/artifacts/${page.body.id}`);
    expect(detail.body.labels).toEqual(["decision", "storage-notes"]);
    const listed = await call<{ artifacts: { id: string; labels: string[] }[] }>(
      device,
      "GET",
      "/api/v1/artifacts?label=decision",
    );
    expect(listed.body.artifacts.map((a) => a.id)).toEqual([page.body.id]);
    // One that no page can have lists none, not all.
    expect((await call(device, "GET", "/api/v1/artifacts?label=v1.0")).body).toEqual({ artifacts: [] });
    const bad = await publish(device, PAGE, { title: "Bad", labels: ["no/slash"] });
    expect(bad.status).toBe(400);
  });

  it("change through the API and narrow a search with label:", async () => {
    const device = await createDevice();
    const a = await publish(device, PAGE, { title: "Queue plan", text: "how the queue drains" });
    const b = await publish(device, PAGE, { title: "Queue notes", text: "how the queue fills" });
    const changed = await call<{ labels: string[] }>(device, "POST", `/api/v1/artifacts/${a.body.id}/labels`, {
      add: ["plan", "draft"],
    });
    expect(changed.body.labels).toEqual(["draft", "plan"]);
    const removed = await call<{ labels: string[] }>(device, "POST", `/api/v1/artifacts/${a.body.id}/labels`, {
      remove: ["draft"],
    });
    expect(removed.body.labels).toEqual(["plan"]);
    const words = await call<{ results: { id: string }[] }>(
      device,
      "GET",
      `/api/v1/search?q=${encodeURIComponent("queue label:plan")}`,
    );
    expect(words.body.results.map((r) => r.id)).toEqual([a.body.id]);
    const only = await call<{ results: { id: string }[] }>(
      device,
      "GET",
      `/api/v1/search?q=${encodeURIComponent("label:plan")}`,
    );
    expect(only.body.results.map((r) => r.id)).toEqual([a.body.id]);
    const both = await call<{ results: { id: string }[] }>(device, "GET", "/api/v1/search?q=queue");
    expect(both.body.results.map((r) => r.id).sort()).toEqual([a.body.id, b.body.id].sort());
  });

  it("are at most twenty on a page, which a search for two of them finds only if it has both", async () => {
    const device = await createDevice();
    const fifteenFrom = (first: number) => Array.from({ length: 15 }, (_, n) => `berth-${first + n}`);
    const { id } = (await publish(device, PAGE, { labels: fifteenFrom(10) })).body;
    await publish(device, PAGE, { labels: ["berth-10"] });
    const change = (body: object) =>
      call<{ labels: string[]; error?: { message: string } }>(device, "POST", `/api/v1/artifacts/${id}/labels`, body);
    const more = await change({ add: fifteenFrom(25) });
    expect([more.status, more.body.error?.message]).toEqual([
      400,
      "A page has at most 20 labels. With these it would have 30.",
    ]);
    expect((await change({ add: fifteenFrom(20) })).status, "of which it has five").toBe(400);
    expect((await change({ add: fifteenFrom(15) })).body.labels).toEqual([
      ...fifteenFrom(10),
      ...fifteenFrom(25).slice(0, 5),
    ]);
    expect((await change({ add: ["ebb"], remove: ["berth-29"] })).body.labels).toHaveLength(20);
    const query = encodeURIComponent("label:berth-10 label:berth-11");
    const found = await call<{ results: { id: string }[] }>(device, "GET", `/api/v1/search?q=${query}`);
    expect(found.body.results.map((page) => page.id)).toEqual([id]);
  });

  it("stay when somebody else adds or removes others at the same moment", async () => {
    const device = await createDevice();
    const { id } = (await publish(device, PAGE, { labels: ["ebb", "flood"] })).body;
    await env.DB.prepare(
      `create trigger meanwhile before insert on labels when new.label = 'slack' begin
         delete from labels where artifact_id = '${id}' and label = 'ebb';
         insert into labels (artifact_id, label) values ('${id}', 'neap');
       end`,
    ).run();
    const changed = await call<{ labels: string[] }>(device, "POST", `/api/v1/artifacts/${id}/labels`, {
      add: ["slack"],
    });
    await env.DB.prepare("drop trigger meanwhile").run();
    expect(changed.body.labels).toEqual(["flood", "neap", "slack"]);
  });

  it("are added and removed by editors in the browser, and filter the list", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, { project: "LabelDocs", title: "Runbook" });
    await publish(device, PAGE, { project: "LabelDocs", labels: ["draft", "ops"] });
    const owner = await sessionCookie("root");
    const added = await browserPost(`/a/${page.body.id}/labels`, owner.cookie, {
      csrf: owner.csrf,
      add: "ops, Runbook",
    });
    expect(added.status).toBe(303);
    const viewer = await (await browserGet(`/a/${page.body.id}`, owner.cookie)).text();
    expect(viewer).toContain('href="/p/LabelDocs/pages?pages.label=ops"');
    expect(viewer).toContain('href="/p/LabelDocs/pages?pages.label=runbook"');
    // It suggests the labels of the project's other pages that this one does not have.
    expect(viewer).toContain('<option value="draft"');
    expect(viewer).not.toContain('<option value="ops"');
    const labelled = "/pages?pages.label=ops";
    const list = await (await browserGet(labelled, owner.cookie)).text();
    expect(list).toContain(`/a/${page.body.id}`);
    expect(list).toContain("Show all again, not only ops");
    await browserPost(`/a/${page.body.id}/labels/remove`, owner.cookie, { csrf: owner.csrf, label: "ops" });
    expect(await (await browserGet(labelled, owner.cookie)).text()).not.toContain(`/a/${page.body.id}`);
    // Someone who may only read the page cannot label it.
    const reader = await sessionCookie("viewer");
    const refused = await browserPost(`/a/${page.body.id}/labels`, reader.cookie, { csrf: reader.csrf, add: "mine" });
    expect(refused.status).toBe(403);
    for (const add of ["", "no!", "x".repeat(31)])
      expect((await browserPost(`/a/${page.body.id}/labels`, owner.cookie, { csrf: owner.csrf, add })).status).toBe(
        400,
      );
    const search = await (await browserGet(`/search?q=${encodeURIComponent("label:runbook")}`, owner.cookie)).text();
    expect(search).toContain(`/a/${page.body.id}`);
  });

  it("take label: words out of a search", () => {
    expect(splitLabels("queue label:Plan  drains label:bad/one")).toEqual({ labels: ["plan"], rest: "queue drains" });
    expect(splitLabels("label:a label:a")).toEqual({ labels: ["a"], rest: "" });
  });

  it("go when a page is emptied from the trash", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, { title: "Old", labels: ["gone"] });
    await env.DB.prepare("update artifacts set deleted_at = '2000-01-01T00:00:00.000Z' where id = ?")
      .bind(page.body.id)
      .run();
    const { cleanup } = await import("../src/cron.ts");
    const { loadConfig } = await import("../src/core/env.ts");
    await cleanup(env, loadConfig(env));
    expect(
      await env.DB.prepare("select count(*) as n from labels where artifact_id = ?")
        .bind(page.body.id)
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });
  });
});
