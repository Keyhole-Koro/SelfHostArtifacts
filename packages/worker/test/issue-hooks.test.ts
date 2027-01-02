import type { HookSummary } from "@codesk/shared";
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { hex, randomId, utf8 } from "../src/core/encoding.ts";
import { loadConfig } from "../src/core/env.ts";
import { cleanup } from "../src/cron.ts";
import { standing, stateAfter } from "../src/issues/pulls.ts";
import { hookSecret } from "../src/issues/webhook.ts";
import {
  browserGet,
  browserPost,
  createDevice,
  ORIGIN,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
} from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

let device: TestDevice;
const HOOK = randomId();
const REPO = { full_name: "o/app", html_url: "https://github.com/o/app", default_branch: "main" };

beforeAll(async () => {
  device = await createDevice();
  await env.DB.prepare("insert into issue_hooks (id, source, created_at, approved_at) values (?1, 'O/app', ?2, ?2)")
    .bind(HOOK, new Date().toISOString())
    .run();
});

async function make(title = "Work", more: object = {}): Promise<string> {
  const res = await signedJson(device, "POST", "/api/v1/issues", { project: "App", key: "APP", title, ...more });
  return ((await res.json()) as any).issue.key;
}
const read = async (key: string) => (await (await signedFetch(device, "GET", `/api/v1/issues/${key}`)).json()) as any;
const state = async (key: string) => (await read(key)).state;
const patch = (key: string, json: object) => signedJson(device, "PATCH", `/api/v1/issues/${key}`, json);
const events = async (key: string): Promise<string[]> => {
  const { results } = await env.DB.prepare(
    "select e.kind from issue_events e join issues i on i.id = e.issue_id join issue_trackers t on t.project = i.project where t.key || '-' || i.number = ? order by e.at, e.rowid",
  )
    .bind(key)
    .all<{ kind: string }>();
  return results.map((e) => e.kind);
};
/** What `codesk issue sync` tells. */
const tell = async (...pulls: object[]) => {
  const res = await signedJson(device, "POST", "/api/v1/issues/pulls", {
    pulls: pulls.map((p) => ({ title: "Work", body: null, branch: "work", state: "open", ...p })),
  });
  return ((await res.json()) as any).pulls.map((p: any) => p.issues);
};

async function send(event: string, payload: object, opts: { id?: string; secret?: string; signature?: string } = {}) {
  const body = JSON.stringify(payload);
  const id = opts.id ?? HOOK;
  const key = await crypto.subtle.importKey(
    "raw",
    utf8(opts.secret ?? (await hookSecret(env.SESSION_SECRET, id))),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature =
    opts.signature ?? `sha256=${hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, utf8(body))))}`;
  const res = await SELF.fetch(`${ORIGIN}/hooks/github/${id}`, {
    method: "POST",
    body,
    headers: { "x-github-event": event, "x-hub-signature-256": signature, "content-type": "application/json" },
  });
  return { status: res.status, body: (await res.json()) as any };
}

/** What time it is for GitHub: always later than what somebody here does by hand. */
let clock = Date.parse("2999-01-01T00:00:00Z");
function aMinuteLater(): string {
  clock += 60_000;
  return new Date(clock).toISOString();
}

/** A pull request as GitHub tells of it; each call is a minute later than the last. */
function pull(
  number: number,
  p: {
    title?: string;
    body?: string | null;
    branch?: string;
    state?: "open" | "draft" | "merged" | "closed";
    base?: string;
    fork?: boolean;
    at?: string;
    repo?: string;
    id?: string;
    much?: { changed_files: number; additions: number; deletions: number };
  } = {},
) {
  const s = p.state ?? "open";
  const REPO = {
    full_name: p.repo ?? "o/app",
    html_url: `https://github.com/${p.repo ?? "o/app"}`,
    default_branch: "main",
  };
  return send(
    "pull_request",
    {
      action: "edited",
      pull_request: {
        html_url: `${REPO.html_url}/pull/${number}`,
        title: p.title ?? "Work",
        body: p.body ?? null,
        state: s === "merged" || s === "closed" ? "closed" : "open",
        merged: s === "merged",
        draft: s === "draft",
        ...p.much,
        updated_at: p.at ?? aMinuteLater(),
        head: { ref: p.branch ?? "work", repo: p.fork ? { full_name: "stranger/app" } : REPO },
        base: { ref: p.base ?? "main", repo: REPO },
      },
      repository: REPO,
      sender: { login: "kim" },
    },
    { id: p.id },
  );
}
const push = (commits: { message: string }[], ref = "refs/heads/main") =>
  send("push", {
    ref,
    commits: commits.map((c, i) => ({
      ...c,
      url: `https://github.com/o/app/commit/${(i + 1).toString(16).padStart(40, "a")}`,
    })),
    repository: REPO,
    sender: { login: "kim" },
  });

describe("the hook", () => {
  it("takes only what is signed with its secret", async () => {
    expect(await send("ping", { zen: "x" })).toEqual({ status: 200, body: { ok: true, result: "connected" } });
    expect((await send("ping", {}, { secret: "another" })).status).toBe(401);
    expect((await send("ping", {}, { signature: "" })).status).toBe(401);
    expect((await send("ping", {}, { signature: "sha256=00" })).status).toBe(401);
    expect((await send("ping", {}, { id: randomId() })).status).toBe(404);
    expect((await SELF.fetch(`${ORIGIN}/hooks/github/${HOOK}`)).status).toBe(404);
    expect(
      await env.DB.prepare("select last_result from issue_hooks where id = ?").bind(HOOK).first("last_result"),
    ).toBe("connected");
  });

  it("counts for a computer that asked for it once the owner said yes", async () => {
    const [owner, viewer, other] = [
      await sessionCookie("root"),
      await sessionCookie("viewer"),
      await createDevice("another"),
    ];
    const ask = async (from: TestDevice, json: object) => {
      const res = await signedJson(from, "POST", "/api/v1/issues/hooks", json);
      return { status: res.status, body: (await res.json()) as HookSummary };
    };
    const seen = async (by: TestDevice, id: string) =>
      ((await (await signedFetch(by, "GET", "/api/v1/issues/hooks")).json()) as { hooks: HookSummary[] }).hooks.find(
        (h) => h.id === id,
      );
    const settings = async (path: string, id: string, who = owner) =>
      (await browserPost(`/projects/App/hooks/${path}`, who.cookie, { csrf: who.csrf, id })).status;
    await make();

    expect((await ask(device, { source: "o/other", project: "Nonesuch" })).status).toBe(404);
    expect((await ask(device, { source: "not a repository", project: "App" })).status).toBe(400);
    const { status, body: asked } = await ask(device, { source: "https://github.com/o/other.git", project: "app" });
    expect([status, asked]).toEqual([
      201,
      {
        id: asked.id,
        source: "o/other",
        project: "App",
        url: `${ORIGIN}/hooks/github/${asked.id}`,
        approve_url: `${ORIGIN}/projects/App#github`,
        last_at: null,
        last_result: null,
      },
    ]);
    // It is one request, however often it is asked, and nothing that is sent there counts yet.
    expect((await ask(device, { source: "O/Other", project: "App" })).body.id).toBe(asked.id);
    expect((await send("ping", {}, { id: asked.id })).status).toBe(404);

    const html = await (await browserGet("/projects/App", owner.cookie)).text();
    const row = html.slice(html.indexOf("o/other"), html.indexOf("/projects/App/hooks/approve"));
    expect(row).toContain("test-laptop asks to connect it");
    expect(html).not.toContain(`/hooks/github/${asked.id}`);
    expect(await settings("approve", asked.id, viewer)).toBe(403);
    expect((await seen(device, asked.id))?.approve_url).not.toBeNull();
    expect(await settings("approve", asked.id)).toBe(303);
    expect(await settings("approve", asked.id)).toBe(404);

    // Only the computer that asked is told the secret.
    expect(await seen(device, asked.id)).toMatchObject({
      approve_url: null,
      secret: await hookSecret(env.SESSION_SECRET, asked.id),
    });
    expect(await seen(other, asked.id)).not.toHaveProperty("secret");
    expect(await seen(device, HOOK)).not.toHaveProperty("secret");
    expect((await send("ping", {}, { id: asked.id })).body.result).toBe("connected");
    expect((await ask(device, { source: "o/other", project: "App" })).body).toMatchObject({
      id: asked.id,
      last_result: "connected",
    });

    const second = (await ask(other, { source: "o/other", project: "App" })).body;
    expect(second.id).not.toBe(asked.id);
    expect(await settings("end", second.id)).toBe(303);
    expect(await seen(other, second.id)).toBeUndefined();
    const { results } = await env.DB.prepare(
      "select action, actor_type from audit_events where target_id in (?, ?) order by event_at, rowid",
    )
      .bind(asked.id, second.id)
      .all();
    expect(results.map((e) => `${e["actor_type"]} ${e["action"]}`)).toEqual([
      "device issue.hook_ask",
      "user issue.hook_create",
      "device issue.hook_ask",
      "user issue.hook_delete",
    ]);
  });

  it("is forgotten when the owner says nothing for a day", async () => {
    const id = randomId();
    const ago = (hours: number) => new Date(Date.now() - hours * 36e5).toISOString();
    await env.DB.prepare(
      "insert into issue_hooks (id, source, project, created_at, device_id) values (?, 'o/late', 'App', ?, ?)",
    )
      .bind(id, ago(23), device.id)
      .run();
    const there = async () =>
      (await env.DB.prepare("select id from issue_hooks where id in (?, ?)").bind(id, HOOK).all()).results.length;
    await cleanup(env, loadConfig(env));
    expect(await there()).toBe(2);
    await env.DB.prepare("update issue_hooks set created_at = ? where id in (?, ?)").bind(ago(25), id, HOOK).run();
    await cleanup(env, loadConfig(env));
    expect(await there()).toBe(1);
  });

  it("leaves out forks, other events and what says too little", async () => {
    const key = await make();
    expect((await pull(900, { title: `${key}: x`, fork: true })).body.result).toContain("from a fork");
    expect((await send("issues", {})).body.result).toBe("issues: left out");
    expect((await send("pull_request", {})).status).toBe(200);
    expect((await send("push", {})).body.result).toContain("left out");
    expect((await pull(901, { title: "Nothing" })).body.result).toBe("o/app#901 (open): names no issue");
    expect(await state(key)).toBe("todo");
  });

  it("listens only to its repositories, and moves only its project's issues", async () => {
    const key = await make();
    const other = (
      (await (
        await signedJson(device, "POST", "/api/v1/issues", { project: "Secret", key: "SEC", title: "x" })
      ).json()) as any
    ).issue.key;
    expect((await pull(902, { title: `${key}: x`, repo: "o/another" })).body.result).toBe(
      "from o/another, not O/app: left out",
    );
    expect(
      (
        await send("push", {
          ref: "refs/heads/main",
          commits: [{ url: "https://github.com/x/y/commit/aaaaaaaaaa", message: `Fixes ${key}` }],
          repository: { full_name: "x/y", default_branch: "main" },
        })
      ).body.result,
    ).toContain("left out");
    expect(await state(key)).toBe("todo");
    const id = randomId();
    await env.DB.prepare(
      "insert into issue_hooks (id, source, project, created_at, approved_at) values (?1, 'team', 'App', ?2, ?2)",
    )
      .bind(id, new Date().toISOString())
      .run();
    expect((await pull(1, { title: `${key}, ${other}: x`, repo: "team/site", id })).body.result).toBe(
      `team/site#1 (open): ${key}`,
    );
    expect((await pull(1, { title: `${key}: x`, repo: "teams/site", id })).body.result).toContain("left out");
    expect([await state(key), await state(other)]).toEqual(["in_review", "todo"]);
  });
});

describe("a pull request", () => {
  it("takes its issue from the work to its end", async () => {
    const key = await make();
    await pull(1, { branch: `kim/${key.toLowerCase()}-x`, state: "draft" });
    expect(await state(key)).toBe("in_progress");
    expect((await pull(1, { branch: `kim/${key.toLowerCase()}-x` })).body.result).toBe(`o/app#1 (open): ${key}`);
    expect(await read(key)).toMatchObject({
      state: "in_review",
      pulls: [{ url: "https://github.com/o/app/pull/1", title: "Work", state: "open", closes: true }],
    });
    await pull(1, { branch: `kim/${key.toLowerCase()}-x`, state: "merged", title: "Work, done" });
    const done = await read(key);
    expect(done).toMatchObject({ state: "done", pulls: [{ title: "Work, done", state: "merged" }] });
    expect(done.closed_at).not.toBeNull();
    const { results } = await env.DB.prepare(
      "select e.kind, e.actor_name, e.detail from issue_events e join issues i on i.id = e.issue_id where i.number = ? order by e.at, e.rowid",
    )
      .bind(Number(key.slice(4)))
      .all<any>();
    expect(results.map((e) => [e.kind, e.actor_name])).toEqual([
      ["created", "test-laptop"],
      ["pull", "kim"],
      ["state", "kim"],
      ["pull", "kim"],
      ["state", "kim"],
      ["pull", "kim"],
      ["state", "kim"],
    ]);
    expect(JSON.parse(results[6].detail)).toEqual({
      from: "in_review",
      to: "done",
      by: "https://github.com/o/app/pull/1",
    });
  });

  it("tells how much it changes, and that again with each push", async () => {
    const key = await make();
    const much = () =>
      env.DB.prepare("select files, additions, deletions from issue_refs where url = ?")
        .bind("https://github.com/o/app/pull/91")
        .first();
    for (const [changed_files, additions, deletions] of [
      [2, 12, 4],
      [3, 20, 0],
    ] as const) {
      await pull(91, { title: key, much: { changed_files, additions, deletions } });
      expect(await much()).toEqual({ files: changed_files, additions, deletions });
    }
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

  it("that was superseded by a merged one leaves the issue done", async () => {
    // The other one is closed after the merge, or stops naming the issue.
    for (const last of [{ state: "closed" }, { title: "Something else" }] as const) {
      const key = await make();
      const n = Number(key.slice(4)) * 100;
      await pull(n, { title: `${key}: one` });
      await pull(n + 1, { title: `${key}: two` });
      await pull(n + 1, { title: `${key}: two`, state: "merged" });
      expect(await state(key)).toBe("in_review");
      await pull(n, { title: `${key}: one`, ...last });
      expect(await state(key), JSON.stringify(last)).toBe("done");
    }
  });

  it("that only is related does not hold the issue where it is", async () => {
    const [a, b] = [await make(), await make()];
    await pull(20, { body: `Related to ${a}, related to ${b}` });
    await pull(21, { title: `${a}: x` });
    await pull(21, { title: `${a}: x`, state: "closed" });
    expect(await state(a)).toBe("in_progress");
    await pull(22, { title: `${b}: x`, state: "draft" });
    expect(await state(b)).toBe("in_progress");
  });

  it("closed unmerged sends the issue back to work", async () => {
    const key = await make();
    await pull(6, { title: `${key}: x` });
    await pull(6, { title: `${key}: x`, state: "closed" });
    expect(await state(key)).toBe("in_progress");
  });

  it("tells whoever starts the issue on which branch the work is", async () => {
    const key = await make();
    await pull(23, { title: `${key}: x`, state: "draft", branch: "kim/first-half" });
    expect(await read(key)).toMatchObject({ state: "in_progress", branch: "kim/first-half" });
    const no = await patch(key, { state: "in_progress", branch: "mine" });
    expect(((await no.json()) as any).error.message).toContain("already in progress on the branch kim/first-half");
    // A part that is merged leaves its branch behind.
    await pull(23, { body: `Part of ${key}`, state: "merged", branch: "kim/first-half" });
    expect(await read(key)).toMatchObject({ branch: null });
  });

  it("merged into another branch than the default one ends nothing", async () => {
    const key = await make();
    await pull(7, { title: `${key}: x`, base: "develop" });
    await pull(7, { title: `${key}: x`, base: "develop", state: "merged" });
    expect(await state(key)).toBe("in_review");
    // Until that branch reaches the default one, as the pull request's one commit or with its merge.
    await push([{ message: "Something else (#8)" }]);
    expect(await state(key)).toBe("in_review");
    await push([{ message: `${key}: x (#7)` }]);
    expect(await state(key)).toBe("done");
    const merged = await make();
    await pull(24, { title: `${merged}: x`, base: "develop", state: "merged" });
    await push([{ message: `Merge pull request #24 from o/work\n\n${merged}: x` }]);
    expect(await state(merged)).toBe("done");
  });

  it("does not undo what somebody set by hand, unless it changes itself", async () => {
    const key = await make();
    await pull(8, { title: `${key}: x` });
    await patch(key, { state: "backlog" });
    await pull(8, { title: `${key}: a better title` });
    expect(await read(key)).toMatchObject({ state: "backlog", pulls: [{ title: `${key}: a better title` }] });
    await pull(8, { title: `${key}: x`, state: "merged" });
    expect(await state(key)).toBe("done");
    // That it turns out to be only a part of the issue is no news of where the issue stands.
    const part = await make();
    await pull(25, { body: `Closes ${part}` });
    await patch(part, { state: "in_progress" });
    await pull(25, { body: `Part of ${part}` });
    expect(await state(part)).toBe("in_progress");
  });

  it("that is heard of long after does not undo what somebody has set since", async () => {
    const [closed, open] = [await make("x", { state: "done" }), await make()];
    await patch(open, { state: "done" });
    await patch(open, { state: "todo" });
    const old = { at: "2025-01-02T00:00:00Z", since: "2025-01-01T00:00:00Z" };
    await tell(
      { url: "https://github.com/o/app/pull/26", title: `${closed}: x`, ...old },
      { url: "https://github.com/o/app/pull/27", title: `${open}: x`, state: "merged", ...old },
    );
    expect([await state(closed), await state(open)]).toEqual(["done", "todo"]);
    expect((await read(open)).pulls).toHaveLength(1);
    // What happens to it from now on does.
    await pull(26, { title: `${closed}: x`, state: "draft" });
    expect(await state(closed)).toBe("in_progress");
  });

  it("merged in the same second in which somebody moved the issue ends it: GitHub tells whole seconds", async () => {
    const key = await make();
    const { updated_at } = ((await (await patch(key, { state: "in_progress" })).json()) as any).issue;
    const second = `${updated_at.slice(0, 19)}Z`;
    await pull(33, { title: `${key}: x`, state: "merged", at: second });
    expect(await state(key)).toBe("done");
  });

  it("that somebody took off is not brought back by news of it", async () => {
    const key = await make();
    await pull(28, { title: `${key}: x` });
    await patch(key, { remove_links: ["https://github.com/o/app/pull/28"], state: "todo" });
    await pull(28, { title: `${key}: more of x` });
    expect(await read(key)).toMatchObject({ state: "todo", pulls: [] });
    // Unless it is put back by hand.
    await patch(key, { links: [{ url: "https://github.com/o/app/pull/28" }] });
    await pull(28, { title: `${key}: x`, state: "merged" });
    expect(await read(key)).toMatchObject({ state: "done", pulls: [{ state: "merged" }] });
  });

  it("is not moved back by news that comes late", async () => {
    const key = await make();
    const late = new Date(clock).toISOString();
    await pull(9, { title: `${key}: x`, state: "merged" });
    await pull(9, { title: `${key}: x`, state: "open", at: late });
    expect(await read(key)).toMatchObject({ state: "done", pulls: [{ state: "merged" }] });
    // GitHub's times are of whole seconds: what comes after the merge with the same one does not undo it either.
    const same = aMinuteLater();
    await pull(29, { title: `${key}: x`, state: "merged", at: same });
    await pull(29, { title: `${key}: x`, state: "open", at: same });
    expect((await read(key)).pulls[1]).toMatchObject({ state: "merged" });
    // Nor is one that was closed open again.
    const before = aMinuteLater();
    await pull(31, { title: `${key}: x`, state: "closed" });
    await pull(31, { title: `${key}: x`, state: "open", at: before });
    expect((await read(key)).pulls[2]).toMatchObject({ state: "closed" });
  });

  it("among several whose news comes in the same moment leaves the issue where it belongs", async () => {
    for (let k = 0; k < 4; k++) {
      const key = await make();
      const n = 1000 + k * 10;
      await Promise.all([pull(n, { title: `${key}: one` }), pull(n + 1, { title: `${key}: two` })]);
      await Promise.all([
        pull(n, { title: `${key}: one`, state: "merged" }),
        pull(n + 1, { title: `${key}: two`, state: "merged" }),
      ]);
      expect(await state(key)).toBe("done");
      // One delivery that comes several times is told once.
      const before = (await events(key)).length;
      const at = aMinuteLater();
      await Promise.all(Array.from({ length: 4 }, () => pull(n + 2, { title: `${key}: three`, at })));
      expect((await events(key)).slice(before)).toEqual(["pull", "state"]);
    }
  });

  it("leaves an issue it no longer names, but not one it was linked with by hand", async () => {
    const [named, linked] = [await make(), await make()];
    await patch(linked, { links: [{ url: "https://github.com/o/app/pull/10" }] });
    await pull(10, { title: `${named}: x` });
    expect((await read(linked)).pulls).toEqual([
      { url: "https://github.com/o/app/pull/10", title: `${named}: x`, state: "open", closes: false },
    ]);
    expect(await state(linked)).toBe("in_review");
    await pull(10, { title: "x" });
    expect((await read(named)).pulls).toEqual([]);
    expect((await read(linked)).pulls).toHaveLength(1);
    await pull(10, { title: "x", state: "merged" });
    expect(await state(linked)).toBe("in_review");
    // Not even when it named the issue for a while.
    const both = await make();
    await patch(both, { links: [{ url: "https://github.com/o/app/pull/30" }] });
    await pull(30, { title: `${both}: x` });
    await pull(30, { title: "x" });
    expect((await read(both)).pulls).toHaveLength(1);
  });

  it("can be told by an agent too", async () => {
    const key = await make();
    const res = await signedJson(device, "POST", "/api/v1/issues/pulls", {
      pulls: [{ url: "https://github.com/o/app/pull/11", title: `${key}: x`, body: null, branch: "b", state: "open" }],
    });
    expect(await res.json()).toEqual({
      pulls: [{ url: "https://github.com/o/app/pull/11", issues: [{ key, state: "in_review", relation: "closes" }] }],
    });
    expect(
      (
        await signedJson(device, "POST", "/api/v1/issues/pulls", {
          pulls: [{ url: "https://github.com/o/app", title: "x", branch: "b", state: "open" }],
        })
      ).status,
    ).toBe(400);
  });
});

describe("a push to the default branch", () => {
  it("ends what its commits fix, and links them", async () => {
    const [a, b, c] = [await make(), await make(), await make()];
    await push([{ message: `Fixes ${a}` }, { message: `${b}: only named` }, { message: `Tidy\n\nPart of ${c}` }]);
    expect([await state(a), await state(b), await state(c)]).toEqual(["done", "todo", "todo"]);
    expect((await read(a)).links).toEqual([
      { url: `https://github.com/o/app/commit/${"1".padStart(40, "a")}`, title: `Fixes ${a}`, kind: "commit" },
    ]);
    expect((await read(c)).links).toHaveLength(1);
    const d = await make();
    expect((await push([{ message: `Fixes ${d}` }], "refs/heads/topic")).body.result).toContain("another branch");
    expect(await state(d)).toBe("todo");
  });

  it("ends none of which something is not right: a merge brings along commits from before they said so", async () => {
    const key = await make();
    await patch(key, { report: "It is done.", tries: [{ title: "Turn it", expect: "It turns" }] });
    await env.DB.prepare("update issue_tries set result = 'bad', tried_at = ? where title = 'Turn it'")
      .bind(new Date().toISOString())
      .run();
    await push([{ message: `Fixes ${key}` }]);
    expect(await read(key)).toMatchObject({ state: "in_review", try_list: [{ result: "bad" }] });
  });

  it("does not list a squashed pull request twice", async () => {
    const key = await make();
    await pull(12, { title: `${key}: x`, state: "merged" });
    await push([{ message: `${key}: x (#12)\n\nCloses ${key}` }]);
    expect((await read(key)).links).toEqual([]);
  });
});

it("keeps the rules in one place", () => {
  const ref = (state: string, relation = "closes", more: object = {}) =>
    ({ kind: "pull", state, relation, into_default: 1, unlinked: 0, ...more }) as Parameters<
      typeof standing
    >[0][number];
  // Where an issue stands by all that belongs to it.
  expect(standing([])).toBeUndefined();
  expect(standing([ref("open", "relates")])).toBeUndefined();
  expect(standing([ref("draft")])).toBe("in_progress");
  expect(standing([ref("draft"), ref("open", "contributes")])).toBe("in_review");
  expect(standing([ref("merged"), ref("open")])).toBe("in_review");
  expect(standing([ref("merged"), ref("open", "contributes")])).toBe("done");
  expect(standing([ref("merged"), ref("closed")])).toBe("done");
  expect(standing([ref("merged", "closes", { into_default: 0 })])).toBe("in_review");
  expect(standing([ref("closed")])).toBe("dropped");
  expect(standing([ref("closed"), ref("open", "closes", { unlinked: 1 })])).toBe("dropped");
  // And what that does to it, when it is something else than before.
  expect(stateAfter("done", undefined, "in_review")).toBe("in_review");
  expect(stateAfter("todo", "in_review", "in_review")).toBeUndefined();
  expect(stateAfter("in_review", "in_review", "dropped")).toBe("in_progress");
  expect(stateAfter("todo", "in_review", "dropped")).toBeUndefined();
  expect(stateAfter("backlog", "in_review", "done")).toBe("done");
});
