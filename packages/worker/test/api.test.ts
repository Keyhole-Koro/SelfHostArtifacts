import { describe, expect, it } from "@artifact/testing";
import { sha256Hex, utf8 } from "../src/core/encoding.ts";
import { loadConfig } from "../src/core/env.ts";
import { cleanup } from "../src/cron.ts";
import {
  createDevice,
  ORIGIN,
  publish,
  signedFetch,
  signedJson,
  signedRequest,
  uploadBlob,
} from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

describe("signed requests", () => {
  it("rejects a request without a signature", async () => {
    const res = await SELF.fetch(`${ORIGIN}/api/v1/artifacts`);
    expect(res.status).toBe(401);
    expect(((await res.json()) as any).error.message).toContain("artifact login");
  });

  it("rejects a signature from a different key", async () => {
    const device = await createDevice();
    const other = await createDevice();
    const req = await signedRequest(other, "GET", "/api/v1/artifacts");
    const header = req.headers.get("authorization")!.replace(`key=${other.id}`, `key=${device.id}`);
    req.headers.set("authorization", header);
    expect((await SELF.fetch(req)).status).toBe(401);
  });

  it("rejects a replayed request", async () => {
    const device = await createDevice();
    const req = await signedRequest(device, "GET", "/api/v1/artifacts");
    expect((await SELF.fetch(req.clone())).status).toBe(200);
    const again = await SELF.fetch(req);
    expect(again.status).toBe(401);
    expect(((await again.json()) as any).error.code).toBe("replayed");
  });

  it("rejects a timestamp that is far behind or far ahead", async () => {
    const device = await createDevice();
    for (const minutes of [-10, 10]) {
      const ts = Math.floor(Date.now() / 1000) + minutes * 60;
      const res = await signedFetch(device, "GET", "/api/v1/artifacts", { ts });
      expect([res.status, ((await res.json()) as any).error.code]).toEqual([401, "clock_skew"]);
    }
  });

  it("remembers a request for as long as its timestamp would be taken", async () => {
    const device = await createDevice();
    const ahead = { ts: Math.floor(Date.now() / 1000) + 290, nonce: "n".repeat(43) };
    expect((await signedFetch(device, "GET", "/api/v1/artifacts", ahead)).status).toBe(200);
    await cleanup(env, loadConfig(env), new Date(Date.now() + 580_000)); // what is over by then is forgotten
    expect((await signedFetch(device, "GET", "/api/v1/artifacts", ahead)).status).toBe(401);
  });

  it("rejects a body that does not match its declared hash", async () => {
    const device = await createDevice();
    const res = await signedFetch(device, "POST", "/api/v1/blobs/check", {
      body: JSON.stringify({ hashes: [] }),
      contentHash: await sha256Hex("something else"),
    });
    expect(res.status).toBe(400);
  });

  it("rejects a revoked device", async () => {
    const device = await createDevice();
    await env.DB.prepare("update devices set revoked_at = ? where id = ?")
      .bind(new Date().toISOString(), device.id)
      .run();
    expect((await signedFetch(device, "GET", "/api/v1/artifacts")).status).toBe(401);
  });
});

describe("blobs", () => {
  it("stores a blob and reports it as present", async () => {
    const device = await createDevice();
    const hash = await uploadBlob(device, "<p>hello</p>");
    const missingHash = await sha256Hex("not uploaded");
    const res = await signedJson(device, "POST", "/api/v1/blobs/check", { hashes: [hash, missingHash] });
    expect(await res.json()).toEqual({ missing: [missingHash] });
  });

  it("refuses bytes that do not hash to the path", async () => {
    const device = await createDevice();
    const hash = await sha256Hex("expected");
    const bytes = utf8("different");
    const res = await signedFetch(device, "PUT", `/api/v1/blobs/${hash}`, {
      body: bytes,
      contentHash: hash,
      headers: { "content-type": "application/octet-stream", "content-length": String(bytes.length) },
    });
    expect(res.status).toBe(400);
    expect(await env.BLOBS.head(`blobs/${hash}`)).toBeNull();
  });

  it("refuses a file over 25MB before reading it", async () => {
    const device = await createDevice();
    const hash = await sha256Hex("x");
    const res = await signedFetch(device, "PUT", `/api/v1/blobs/${hash}`, {
      body: utf8("x"),
      contentHash: hash,
      headers: { "content-length": String(26 * 1024 * 1024) },
    });
    expect(res.status).toBe(413);
  });

  it("asks for the length of a file before it reads one", async () => {
    const device = await createDevice();
    const res = await signedFetch(device, "PUT", `/api/v1/blobs/${await sha256Hex("x")}`, { body: utf8("x") });
    expect(res.status).toBe(411);
  });
});

describe("publishing", () => {
  it("creates an artifact and serves its metadata", async () => {
    const device = await createDevice();
    const { status, body } = await publish(
      device,
      { "index.html": "<h1>v1</h1>", "data.json": "{}" },
      { description: "first" },
    );
    expect(status).toBe(201);
    expect(body.version).toBe(1);
    expect(body.url).toBe(`${ORIGIN}/a/${body.id}`);

    const detail = (await (await signedFetch(device, "GET", `/api/v1/artifacts/${body.id}`)).json()) as any;
    expect(detail.title).toBe("Test page");
    expect(detail.description).toBe("first");
    expect(Object.keys(detail.versions[0].files).sort()).toEqual(["data.json", "index.html"]);
    expect(detail.versions[0].created_by).toBe(device.id);

    const audit = await env.DB.prepare(
      "select actor_id, target_id, metadata from audit_events where action = 'artifact.create' order by event_at desc limit 1",
    ).first<{ actor_id: string; target_id: string; metadata: string }>();
    expect(audit?.actor_id).toBe(device.id);
    expect(audit?.target_id).toBe(body.id);
    expect(JSON.parse(audit!.metadata)).toMatchObject({ version: 1 });

    const file = await signedFetch(device, "GET", `/api/v1/artifacts/${body.id}/files/index.html`);
    expect(await file.text()).toBe("<h1>v1</h1>");
  });

  it("updates in place and keeps old versions readable", async () => {
    const device = await createDevice();
    const first = await publish(device, { "index.html": "<h1>v1</h1>" });
    const second = await publish(device, { "index.html": "<h1>v2</h1>" }, { id: first.body.id, base_version: 1 });
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ id: first.body.id, version: 2 });

    const old = await signedFetch(device, "GET", `/api/v1/artifacts/${first.body.id}/files/index.html?version=1`);
    expect(await old.text()).toBe("<h1>v1</h1>");
    const latest = await signedFetch(device, "GET", `/api/v1/artifacts/${first.body.id}/files/index.html`);
    expect(await latest.text()).toBe("<h1>v2</h1>");
  });

  it("stores a version together with the move that comes with it, or neither", async () => {
    const device = await createDevice();
    const { body } = await publish(device, { "index.html": "a" }, { project: "Quay" });
    const next = () => publish(device, { "index.html": "b" }, { id: body.id, base_version: 1, project: "Pier" });
    const now = async () => (await signedFetch(device, "GET", `/api/v1/artifacts/${body.id}`)).json();
    await env.DB.prepare(
      `create trigger stuck before update on artifacts when new.project is not old.project
        begin select raise(abort, 'stuck'); end`,
    ).run();
    const failed = await next().finally(() => env.DB.prepare("drop trigger stuck").run());
    expect(failed.status).toBe(500);
    expect(await now()).toMatchObject({ version: 1, project: "Quay" });
    expect((await next()).status).toBe(200);
    expect(await now()).toMatchObject({ version: 2, project: "Pier" });
  });

  it("says that a file is not there, whatever is asked for", async () => {
    const device = await createDevice();
    const { body } = await publish(device, { "index.html": "a" });
    const status = async (name: string) =>
      (await signedFetch(device, "GET", `/api/v1/artifacts/${body.id}/files/${name}`)).status;
    expect([
      await status("none.css"),
      await status("constructor"),
      await status("__proto__"),
      await status("%zz"),
    ]).toEqual([404, 404, 404, 400]);
  });

  it("returns 409 when the base version is stale", async () => {
    const device = await createDevice();
    const first = await publish(device, { "index.html": "a" });
    await publish(device, { "index.html": "b" }, { id: first.body.id, base_version: 1 });
    const stale = await publish(device, { "index.html": "c" }, { id: first.body.id, base_version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.current_version).toBe(2);
    expect(stale.body.error.message).toContain("Version 2 is the latest");
  });

  it("keeps the first of two versions that are sent at the same moment, and tells the other", async () => {
    const device = await createDevice();
    const { body } = await publish(device, { "index.html": "a" }, { project: "Quay" });
    const send = async (title: string, project: string) => {
      const files = { "index.html": `sha256:${await sha256Hex("a")}` };
      return signedJson(device, "PUT", `/api/v1/artifacts/${body.id}`, { title, project, entry: "index.html", files });
    };
    // While the site looks for the files of one, it stores the other.
    const head = env.BLOBS.head.bind(env.BLOBS);
    env.BLOBS.head = async (key) => {
      env.BLOBS.head = head;
      expect((await send("First", "Quay")).status).toBe(200);
      return head(key);
    };
    const late = await send("Late", "Pier");
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({ error: { code: "version_conflict" }, current_version: 2 });
    const now = (await (await signedFetch(device, "GET", `/api/v1/artifacts/${body.id}`)).json()) as any;
    expect(now).toMatchObject({ title: "First", project: "Quay", version: 2 });
    expect(now.versions).toHaveLength(2);
  });

  it("refuses a version of over 100MB", async () => {
    const device = await createDevice();
    await env.BLOBS.put(`blobs/${"5".repeat(64)}`, new Uint8Array(21 * 1024 * 1024));
    const files = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`${n}.html`, `sha256:${"5".repeat(64)}`]));
    const res = await signedJson(device, "POST", "/api/v1/artifacts", { title: "Large", entry: "1.html", files });
    expect(res.status).toBe(413);
    expect(((await res.json()) as any).error.message).toContain("this one is 105MB");
  });

  it("refuses a manifest that references files that were not uploaded", async () => {
    const device = await createDevice();
    const res = await signedJson(device, "POST", "/api/v1/artifacts", {
      title: "x",
      entry: "index.html",
      files: { "index.html": `sha256:${await sha256Hex("never uploaded")}` },
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error.code).toBe("missing_blobs");
  });

  for (const [path, reason] of [
    ["../escape.html", ".."],
    ["/abs.html", "relative"],
    ["run.exe", ".exe"],
  ] as const) {
    it(`refuses the path ${path}`, async () => {
      const device = await createDevice();
      const res = await signedJson(device, "POST", "/api/v1/artifacts", {
        title: "x",
        entry: "index.html",
        files: { "index.html": `sha256:${"a".repeat(64)}`, [path]: `sha256:${"b".repeat(64)}` },
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as any).error.message).toContain(reason);
    });
  }

  it("takes an .html or a Markdown entry, and refuses any other", async () => {
    const device = await createDevice();
    const res = await signedJson(device, "POST", "/api/v1/artifacts", {
      title: "x",
      entry: "notes.txt",
      files: { "notes.txt": `sha256:${"a".repeat(64)}` },
    });
    expect(((await res.json()) as any).error.message).toContain(".html");
    // A Markdown entry is a page written in the browser, or an agent's update of one.
    expect((await publish(device, { "README.md": "# Hi" }, { entry: "README.md" })).status).toBe(201);
  });

  it("refuses a bare * in allow_connect", async () => {
    const device = await createDevice();
    const res = await signedJson(device, "POST", "/api/v1/artifacts", {
      title: "x",
      entry: "index.html",
      files: { "index.html": `sha256:${"a".repeat(64)}` },
      allow_connect: ["*"],
    });
    expect(res.status).toBe(400);
  });

  it("lists as many pages as asked for, also when that is not a whole number", async () => {
    const device = await createDevice();
    for (const title of ["One", "Two", "Three"]) await publish(device, { "index.html": title }, { title });
    const res = await signedFetch(device, "GET", "/api/v1/artifacts?limit=2.5");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { artifacts: unknown[] }).artifacts).toHaveLength(2);
  });

  it("moves a deleted artifact to the trash", async () => {
    const device = await createDevice();
    const { body } = await publish(device, { "index.html": "x" });
    expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${body.id}`)).status).toBe(200);
    expect((await signedFetch(device, "GET", `/api/v1/artifacts/${body.id}`)).status).toBe(404);
    const list = (await (await signedFetch(device, "GET", "/api/v1/artifacts")).json()) as any;
    expect(list.artifacts.map((a: any) => a.id)).not.toContain(body.id);
    const row = await env.DB.prepare("select deleted_at from artifacts where id = ?")
      .bind(body.id)
      .first<{ deleted_at: string }>();
    expect(row?.deleted_at).toBeTruthy();
  });
});
