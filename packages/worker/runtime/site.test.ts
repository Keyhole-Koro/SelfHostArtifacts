/**
 * One walk through a new site as it is deployed: the Worker as wrangler bundles it, in workerd, with its D1, its R2 and
 * its rate limit. It shows that each of the main ways exists there. What is right and wrong on them is a matter of
 * packages/worker/test.
 */
import { createHmac } from "node:crypto";
import type { HookSummary, IssueDetail, IssueSummary, PairStartResponse, RunRuleSummary } from "@rolltop/shared";
import { describe, expect, it } from "@rolltop/testing";
import { createInvite } from "../src/accounts/invites.ts";
import { base64url } from "../src/core/encoding.ts";
import { softPasskey } from "../test/support/authenticator.ts";
import {
  browserGet,
  browserPost,
  frameSrcOf,
  ORIGIN,
  publish,
  signedFetch,
  signedJson,
  type TestDevice,
} from "../test/support/helpers.ts";
import { env, SELF } from "../test/support/runtime.ts";
import { useRealSite } from "./real.ts";

// A deployed site has no DEV_LOGIN: its owner needs a passkey.
const site = useRealSite({ DEV_LOGIN: "false" });

const FILES = {
  "index.html": '<link rel="stylesheet" href="style.css"><h1>灯台</h1>',
  "style.css": "h1 { color: navy }",
};

/** The owner's session: its cookie, and what every form has to send along. */
const owner = { cookie: "", csrf: "" };
let laptop: TestDevice;
let page: string;

function postJson(path: string, body: unknown, cookie = ""): Promise<Response> {
  const headers = { "content-type": "application/json", origin: ORIGIN, cookie };
  return SELF.fetch(ORIGIN + path, { method: "POST", headers, body: JSON.stringify(body) });
}

function cookieFrom(res: Response, name: string): string {
  const cookies = res.headers.getSetCookie().map((cookie) => cookie.split(";")[0]!);
  return cookies.find((cookie) => cookie.startsWith(`${name}=`))!;
}

/** What the API tells the laptop, and what the owner sees and sends in a browser. */
const ask = async (path: string) => (await signedFetch(laptop, "GET", `/api/v1${path}`)).json();
const see = async (path: string) => (await browserGet(path, owner.cookie)).text();
const send = async (path: string, form: Record<string, string>) =>
  (await browserPost(path, owner.cookie, { csrf: owner.csrf, ...form })).status;

let failed = false;
/** A step goes on from where the one before it ended. After one that fails, the others are left out. */
function step(name: string, walk: () => Promise<void>): void {
  it(name, async (t) => {
    if (failed) return t.skip();
    failed = true;
    await walk();
    failed = false;
  });
}

describe("a new site", () => {
  step("answers, but only under its own name", async () => {
    const res = await browserGet("/health");
    expect([res.status, await res.text()]).toEqual([200, "ok"]);
    expect((await SELF.fetch("http://example.com/health")).status).toBe(421);
  });

  step("gets its owner through the link of the deploy script, with a passkey", async () => {
    const link = `/invite/${await createInvite(env.DB, "root", null)}`;
    expect(await see(link)).toContain("Become the owner");
    const asked = await postJson(`${link}/options`, { name: "Kim" });
    const response = await (await softPasskey()).register(await asked.json(), ORIGIN);
    const done = await postJson(`${link}/verify`, { response }, cookieFrom(asked, "__Host-artifact_webauthn"));
    expect([done.status, await done.json()]).toEqual([200, { next: "/" }]);
    owner.cookie = cookieFrom(done, "__Host-artifact_session");
    expect((await browserGet("/", owner.cookie)).status).toBe(200);
  });

  step("lets a computer in when the owner says yes", async () => {
    const keys = (await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"])) as CryptoKeyPair;
    const publicKey = base64url(new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer));
    const asked = await postJson("/api/v1/devices/pair", { name: "laptop", public_key: publicKey });
    expect(asked.status).toBe(201);
    const { code } = (await asked.json()) as PairStartResponse;
    owner.csrf = /name="csrf" value="([^"]+)"/.exec(await see(`/pair/${code}`))![1]!;
    expect(await send(`/pair/${code}`, { decision: "approve" })).toBe(303);
    const answer = (await (await browserGet(`/api/v1/devices/pair/${code}`)).json()) as { device_id: string };
    expect(answer).toEqual({ status: "approved", device_id: expect.any(String) });
    laptop = { id: answer.device_id, privateKey: keys.privateKey };
  });

  step("takes a page and gives it back", async () => {
    const { status, body } = await publish(laptop, FILES, { title: "Lighthouse", text: "A lamp above the harbor" });
    expect([status, body]).toMatchObject([201, { version: 1 }]);
    page = body.id;
    const file = await signedFetch(laptop, "GET", `/api/v1/artifacts/${page}/files/index.html`);
    expect(await file.text()).toBe(FILES["index.html"]);
  });

  step("shows the page in a frame that has no rights on the site", async () => {
    expect((await browserGet(`/a/${page}`)).status).toBe(302);
    const viewer = await browserGet(`/a/${page}`, owner.cookie);
    expect(viewer.status).toBe(200);
    expect(viewer.headers.get("content-security-policy")).toMatch(/script-src 'self' 'nonce-.*frame-ancestors 'none'/);

    const src = await frameSrcOf(viewer);
    const frame = await browserGet(src);
    expect(frame.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const sandbox = frame.headers.get("content-security-policy")!.split(";")[0]!;
    expect(sandbox).toMatch(/^sandbox allow-scripts /);
    expect(sandbox).not.toContain("allow-same-origin");
    // The site's own script comes after the last byte of the page.
    const html = await frame.text();
    expect(html.startsWith(FILES["index.html"])).toBe(true);
    const script = await browserGet(/<script src="([^"]+)"><\/script>\n$/.exec(html)![1]!);
    expect(script.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const style = await browserGet(new URL("style.css", ORIGIN + src).pathname);
    expect(await style.text()).toBe(FILES["style.css"]);
  });

  step("takes a new version, but not one made from an old one", async () => {
    const files = { "index.html": "<h1>Dark</h1>" };
    const change = { id: page, title: "Lighthouse", text: "The lamp is out", base_version: 1 };
    expect(await publish(laptop, files, change)).toMatchObject({ status: 200, body: { version: 2 } });
    expect((await publish(laptop, files, change)).status).toBe(409);
    const before = await frameSrcOf(await browserGet(`/a/${page}/v/1`, owner.cookie));
    expect(await see(before)).toContain("灯台");
  });

  step("finds the page by its words", async () => {
    expect(await ask("/search?q=out+lamp")).toMatchObject({
      results: [{ id: page, snippet: "The [[lamp]] is [[out]]" }],
    });
    expect(await see("/search?q=out+lamp")).toContain("The <mark>lamp</mark> is <mark>out</mark>");
    expect(await ask("/search?q=harbor")).toEqual({ results: [] });
  });

  step("puts a question to the owner, and tells the computer the answer", async () => {
    const paint = { project: "Harbor", key: "HAR", title: "Paint the lighthouse" };
    const question = { decision: "Red or blue?", choices: ["Red", "Blue"] };
    const made = await signedJson(laptop, "POST", "/api/v1/issues", { ...paint, ...question });
    expect(made.status).toBe(201);
    const [asked] = ((await made.json()) as { issue: IssueSummary }).issue.questions;
    expect(await see("/issues/HAR-1")).toContain("Red or blue?");
    const answer = { decides: "1", reply_to: asked!.id, as_of: asked!.as_of, choice: "Blue" };
    expect(await send("/issues/HAR-1/comments", answer)).toBe(303);
    const { decision_since, comment_list } = (await ask("/issues/HAR-1")) as IssueDetail;
    expect(decision_since).toBeNull();
    expect(comment_list.at(-1)).toMatchObject({ author: "Kim", body: "Blue", answers: true });
  });

  step("hears from GitHub, when the owner has said yes and the signature is right", async () => {
    const wanted = { source: "example/harbor", project: "Harbor" };
    const { id, url } = (await (
      await signedJson(laptop, "POST", "/api/v1/issues/hooks", wanted)
    ).json()) as HookSummary;
    expect(await send("/projects/Harbor/hooks/approve", { id })).toBe(303);
    const { secret } = ((await ask("/issues/hooks")) as { hooks: HookSummary[] }).hooks[0]!;

    const body = JSON.stringify({
      ref: "refs/heads/main",
      repository: { full_name: "example/harbor", default_branch: "main" },
      commits: [{ url: "https://github.com/example/harbor/commit/1", message: "Blue it is\n\nCloses HAR-1" }],
    });
    const push = (signature: string) => {
      const headers = { "x-github-event": "push", "x-hub-signature-256": `sha256=${signature}` };
      return SELF.fetch(url, { method: "POST", headers, body });
    };
    expect((await push("0".repeat(64))).status).toBe(401);
    const heard = await push(createHmac("sha256", secret!).update(body).digest("hex"));
    expect(await heard.json()).toEqual({ ok: true, result: "a push to main: HAR-1" });
    expect(await ask("/issues/HAR-1")).toMatchObject({ state: "done" });
  });

  step("makes an issue of a run that GitHub tells of, and asks when it has ended", async () => {
    const wanted = { project: "Harbor", source: "example/harbor", workflow: "alerts.yml", labels: ["Alert"] };
    const rule = { ...wanted, run_name: "alert {env} {id} | {title}", question: "What now?", choices: ["Mend it"] };
    const { id } = (await (await signedJson(laptop, "POST", "/api/v1/issues/runs", rule)).json()) as RunRuleSummary;
    expect(await send("/projects/Harbor/runs/approve", { id })).toBe(303);
    const { url, secret } = ((await ask("/issues/hooks")) as { hooks: HookSummary[] }).hooks[0]!;
    const repository = { full_name: "example/harbor", default_branch: "main" };
    const tell = async (action: string, conclusion: string | null) => {
      const workflow_run = {
        path: ".github/workflows/alerts.yml",
        display_title: "alert stg 7f | Too slow",
        run_number: 7,
        event: "workflow_dispatch",
        head_branch: "main",
        head_repository: repository,
        created_at: "2026-12-28T09:30:00Z",
        html_url: "https://github.com/example/harbor/actions/runs/70",
        conclusion,
      };
      const body = JSON.stringify({ action, workflow_run, repository });
      const signature = createHmac("sha256", secret!).update(body).digest("hex");
      const headers = { "x-github-event": "workflow_run", "x-hub-signature-256": `sha256=${signature}` };
      return ((await (await SELF.fetch(url, { method: "POST", headers, body })).json()) as { result: string }).result;
    };
    // Both at once: one of them is planned again.
    const [begun, ended] = await Promise.all([tell("requested", null), tell("completed", "failure")]);
    expect(begun).toBe(ended);
    expect(await tell("completed", "failure")).toBe(ended);
    const made = (await ask(`/issues/${ended.split(" ")[1]}`)) as IssueDetail;
    expect(made).toMatchObject({ title: "Too slow", labels: ["Alert"], author: "GitHub", by_agent: true });
    expect(made.questions).toHaveLength(1);
  });

  step("forgets in the night what has been in the trash for a month", async () => {
    expect((await signedFetch(laptop, "DELETE", `/api/v1/artifacts/${page}`)).status).toBe(200);
    await env.DB.prepare("update artifacts set deleted_at = '2026-01-01T00:00:00.000Z' where id = ?").bind(page).run();
    const night = { cron: "17 3 * * *", scheduledTime: new Date() };
    expect(await site.getWorker().scheduled(night)).toMatchObject({ outcome: "ok" });
    expect(await env.DB.prepare("select count(*) as n from versions").first("n")).toBe(0);
  });

  step("says so when there is nothing at an address", async () => {
    const res = await browserGet("/nowhere", owner.cookie);
    expect(res.status).toBe(404);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  step("has had nothing to complain of", async () => {
    expect(site.getLogs().filter((log) => log.level !== "log")).toEqual([]);
  });
});
