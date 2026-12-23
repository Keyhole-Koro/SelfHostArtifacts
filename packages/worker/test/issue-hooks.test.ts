import { env } from "cloudflare:test";
import { SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { stateAfter } from "../src/db/issue-pulls.ts";
import { hex, randomId, utf8 } from "../src/lib/encoding.ts";
import { hookSecret } from "../src/routes/hooks.ts";
import { ORIGIN, createDevice, signedFetch, signedJson, type TestDevice } from "./helpers.ts";

let device: TestDevice;
const HOOK = randomId();
const REPO = { full_name: "o/app", html_url: "https://github.com/o/app", default_branch: "main" };

beforeAll(async () => {
  device = await createDevice();
  await env.DB.prepare("insert into issue_hooks (id, label, created_at) values (?, 'o/app', ?)").bind(HOOK, new Date().toISOString()).run();
});

async function make(title = "Work", more: object = {}): Promise<string> {
  const res = await signedJson(device, "POST", "/api/v1/issues", { project: "App", key: "APP", title, ...more });
  return ((await res.json()) as any).issue.key;
}
const read = async (key: string) => (await (await signedFetch(device, "GET", `/api/v1/issues/${key}`)).json()) as any;
const state = async (key: string) => (await read(key)).state;
const patch = (key: string, json: object) => signedJson(device, "PATCH", `/api/v1/issues/${key}`, json);

async function send(event: string, payload: object, opts: { id?: string; secret?: string; signature?: string } = {}) {
  const body = JSON.stringify(payload);
  const id = opts.id ?? HOOK;
  const key = await crypto.subtle.importKey("raw", utf8(opts.secret ?? (await hookSecret(env.SESSION_SECRET, id))), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = opts.signature ?? `sha256=${hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, utf8(body))))}`;
  const res = await SELF.fetch(`${ORIGIN}/hooks/github/${id}`, { method: "POST", body, headers: { "x-github-event": event, "x-hub-signature-256": signature, "content-type": "application/json" } });
  return { status: res.status, body: (await res.json()) as any };
}

let clock = Date.parse("2027-01-01T00:00:00Z");
/** A pull request as GitHub tells of it; each call is a minute later than the last. */
function pull(number: number, p: { title?: string; body?: string | null; branch?: string; state?: "open" | "draft" | "merged" | "closed"; base?: string; fork?: boolean; at?: string } = {}) {
  const s = p.state ?? "open";
  return send("pull_request", {
    action: "edited",
    pull_request: {
      html_url: `https://github.com/o/app/pull/${number}`, title: p.title ?? "Work", body: p.body ?? null, state: s === "merged" || s === "closed" ? "closed" : "open", merged: s === "merged", draft: s === "draft",
      updated_at: p.at ?? new Date((clock += 60_000)).toISOString(), head: { ref: p.branch ?? "work", repo: p.fork ? { full_name: "stranger/app" } : REPO }, base: { ref: p.base ?? "main", repo: REPO },
    },
    repository: REPO,
    sender: { login: "kim" },
  });
}
const push = (commits: { message: string }[], ref = "refs/heads/main") =>
  send("push", { ref, commits: commits.map((c, i) => ({ ...c, url: `https://github.com/o/app/commit/${(i + 1).toString(16).padStart(40, "a")}` })), repository: REPO, sender: { login: "kim" } });

describe("the hook", () => {
  it("takes only what is signed with its secret", async () => {
    expect(await send("ping", { zen: "x" })).toEqual({ status: 200, body: { ok: true, result: "connected" } });
    expect((await send("ping", {}, { secret: "another" })).status).toBe(401);
    expect((await send("ping", {}, { signature: "" })).status).toBe(401);
    expect((await send("ping", {}, { signature: "sha256=00" })).status).toBe(401);
    expect((await send("ping", {}, { id: randomId() })).status).toBe(404);
    expect((await SELF.fetch(`${ORIGIN}/hooks/github/${HOOK}`)).status).toBe(404);
    expect(await env.DB.prepare("select last_result from issue_hooks where id = ?").bind(HOOK).first("last_result")).toBe("connected");
  });

  it("leaves out forks, other events and what says too little", async () => {
    const key = await make();
    expect((await pull(900, { title: `${key}: x`, fork: true })).body.result).toContain("from a fork");
    expect((await send("issues", {})).body.result).toBe("issues: left out");
    expect((await send("pull_request", {})).status).toBe(200);
    expect((await send("push", {})).body.result).toContain("another branch");
    expect((await pull(901, { title: "Nothing" })).body.result).toBe("o/app#901 (open): names no issue");
    expect(await state(key)).toBe("todo");
  });
});

describe("a pull request", () => {
  it("takes its issue from the work to its end", async () => {
    const key = await make();
    await pull(1, { branch: `kim/${key.toLowerCase()}-x`, state: "draft" });
    expect(await state(key)).toBe("in_progress");
    expect((await pull(1, { branch: `kim/${key.toLowerCase()}-x` })).body.result).toBe(`o/app#1 (open): ${key}`);
    expect(await read(key)).toMatchObject({ state: "in_review", pulls: [{ url: "https://github.com/o/app/pull/1", title: "Work", state: "open", closes: true }] });
    await pull(1, { branch: `kim/${key.toLowerCase()}-x`, state: "merged", title: "Work, done" });
    const done = await read(key);
    expect(done).toMatchObject({ state: "done", pulls: [{ title: "Work, done", state: "merged" }] });
    expect(done.closed_at).not.toBeNull();
    const { results } = await env.DB.prepare("select e.kind, e.actor_name, e.detail from issue_events e join issues i on i.id = e.issue_id where i.number = ? order by e.at, e.rowid").bind(Number(key.slice(4))).all<any>();
    expect(results.map((e) => [e.kind, e.actor_name])).toEqual([["created", "test-laptop"], ["pull", "kim"], ["state", "kim"], ["pull", "kim"], ["state", "kim"], ["pull", "kim"], ["state", "kim"]]);
    expect(JSON.parse(results[6].detail)).toEqual({ from: "in_review", to: "done", by: "https://github.com/o/app/pull/1" });
  });

  it("that only is a part leaves its issue open", async () => {
    const key = await make();
    await pull(2, { title: "Half", body: `Part of ${key}` });
    expect(await state(key)).toBe("in_review");
    await pull(2, { title: "Half", body: `Part of ${key}`, state: "merged" });
    expect(await state(key)).toBe("in_review");
    const only = await make();
    await pull(3, { body: `Related to ${only}` });
    expect(await read(only)).toMatchObject({ state: "todo", pulls: [{ closes: false }] });
  });

  it("among several ends the issue only as the last", async () => {
    const key = await make();
    await pull(4, { title: `${key}: one` });
    await pull(5, { title: `${key}: two` });
    await pull(4, { title: `${key}: one`, state: "merged" });
    expect(await state(key)).toBe("in_review");
    await pull(5, { title: `${key}: two`, state: "merged" });
    expect(await state(key)).toBe("done");
  });

  it("closed unmerged sends the issue back to work", async () => {
    const key = await make();
    await pull(6, { title: `${key}: x` });
    await pull(6, { title: `${key}: x`, state: "closed" });
    expect(await state(key)).toBe("in_progress");
  });

  it("merged into another branch than the default one ends nothing", async () => {
    const key = await make();
    await pull(7, { title: `${key}: x`, base: "develop" });
    await pull(7, { title: `${key}: x`, base: "develop", state: "merged" });
    expect(await state(key)).toBe("in_review");
  });

  it("does not undo what somebody set by hand, unless it changes itself", async () => {
    const key = await make();
    await pull(8, { title: `${key}: x` });
    await patch(key, { state: "backlog" });
    await pull(8, { title: `${key}: a better title` });
    expect(await read(key)).toMatchObject({ state: "backlog", pulls: [{ title: `${key}: a better title` }] });
    await pull(8, { title: `${key}: x`, state: "merged" });
    expect(await state(key)).toBe("done");
  });

  it("is not moved back by news that comes late", async () => {
    const key = await make();
    const late = new Date(clock).toISOString();
    await pull(9, { title: `${key}: x`, state: "merged" });
    await pull(9, { title: `${key}: x`, state: "open", at: late });
    expect(await read(key)).toMatchObject({ state: "done", pulls: [{ state: "merged" }] });
  });

  it("leaves an issue it no longer names, but not one it was linked with by hand", async () => {
    const [named, linked] = [await make(), await make()];
    await patch(linked, { links: [{ url: "https://github.com/o/app/pull/10" }] });
    await pull(10, { title: `${named}: x` });
    expect((await read(linked)).pulls).toEqual([{ url: "https://github.com/o/app/pull/10", title: `${named}: x`, state: "open", closes: false }]);
    expect(await state(linked)).toBe("in_review");
    await pull(10, { title: "x" });
    expect((await read(named)).pulls).toEqual([]);
    expect((await read(linked)).pulls).toHaveLength(1);
    await pull(10, { title: "x", state: "merged" });
    expect(await state(linked)).toBe("in_review");
  });

  it("can be told by an agent too", async () => {
    const key = await make();
    const res = await signedJson(device, "POST", "/api/v1/issues/pulls", { pulls: [{ url: "https://github.com/o/app/pull/11", title: `${key}: x`, body: null, branch: "b", state: "open" }] });
    expect(await res.json()).toEqual({ pulls: [{ url: "https://github.com/o/app/pull/11", issues: [{ key, state: "in_review", relation: "closes" }] }] });
    expect((await signedJson(device, "POST", "/api/v1/issues/pulls", { pulls: [{ url: "https://github.com/o/app", title: "x", branch: "b", state: "open" }] })).status).toBe(400);
  });
});

describe("a push to the default branch", () => {
  it("ends what its commits fix, and links them", async () => {
    const [a, b, c] = [await make(), await make(), await make()];
    await push([{ message: `Fixes ${a}` }, { message: `${b}: only named` }, { message: `Tidy\n\nPart of ${c}` }]);
    expect([await state(a), await state(b), await state(c)]).toEqual(["done", "todo", "todo"]);
    expect((await read(a)).links).toEqual([{ url: `https://github.com/o/app/commit/${"1".padStart(40, "a")}`, title: `Fixes ${a}`, kind: "commit" }]);
    expect((await read(c)).links).toHaveLength(1);
    const d = await make();
    expect((await push([{ message: `Fixes ${d}` }], "refs/heads/topic")).body.result).toContain("another branch");
    expect(await state(d)).toBe("todo");
  });

  it("does not list a squashed pull request twice", async () => {
    const key = await make();
    await pull(12, { title: `${key}: x`, state: "merged" });
    await push([{ message: `${key}: x (#12)\n\nCloses ${key}` }]);
    expect((await read(key)).links).toEqual([]);
  });
});

it("keeps the rules in one place", () => {
  const none: never[] = [];
  expect(stateAfter("done", { state: "open", relation: "closes" }, none)).toBe("in_review");
  expect(stateAfter("in_review", { state: "draft", relation: "closes" }, [{ state: "open", closes: true }])).toBeUndefined();
  expect(stateAfter("in_review", { state: "closed", relation: "closes" }, [{ state: "open", closes: false }])).toBeUndefined();
  expect(stateAfter("todo", { state: "closed", relation: "closes" }, none)).toBeUndefined();
  expect(stateAfter("todo", { state: "open", relation: "relates" }, none)).toBeUndefined();
  expect(stateAfter("in_review", { state: "merged", relation: "closes" }, [{ state: "open", closes: false }])).toBe("done");
});
