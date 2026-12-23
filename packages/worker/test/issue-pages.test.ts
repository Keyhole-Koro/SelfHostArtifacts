import type { IssueDetail, IssueSummary } from "@artifact/shared";
import { SELF, env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { ORIGIN, browserGet, browserPost, createDevice, publish, sessionCookie, signedFetch, signedJson, type TestDevice } from "./helpers.ts";

type Session = { cookie: string; csrf: string; userId: string };
let device: TestDevice;
let owner: Session;
/** May change Harbor. */
let editor: Session;
/** May see Harbor and comment there. */
let member: Session;
/** Is let into no project with members. */
let stranger: Session;
const HARBOR = "Harbor", OPEN = "Open house";

const make = async (title: string, more: object = {}): Promise<IssueSummary> => {
  const res = await signedJson(device, "POST", "/api/v1/issues", { project: HARBOR, key: "HAR", title, ...more });
  const body = (await res.json()) as { issue: IssueSummary };
  if (res.status !== 201) throw new Error(JSON.stringify(body));
  return body.issue;
};
const read = async (key: string): Promise<IssueDetail> => (await signedFetch(device, "GET", `/api/v1/issues/${key}`)).json();
const page = async (path: string, who: Session = owner) => {
  const res = await browserGet(encodeURI(path), who.cookie);
  return { status: res.status, html: await res.text(), to: res.headers.get("location") };
};
const post = async (path: string, form: Record<string, string>, who: Session = owner) => {
  const res = await browserPost(path, who.cookie, { csrf: who.csrf, ...form });
  return { status: res.status, text: await res.text(), to: res.headers.get("location") };
};
/** What stands between a part's mark and the next part's. */
const part = (html: string, name: string) => html.split(`data-part="${name}"`)[1]?.split("data-part=")[0] ?? "";

beforeAll(async () => {
  device = await createDevice("laptop");
  [owner, editor, member, stranger] = [await sessionCookie("root"), await sessionCookie("viewer"), await sessionCookie("viewer"), await sessionCookie("viewer")];
  await env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, device.id).run();
  await env.DB.batch([
    env.DB.prepare("insert into spaces (name, access, created_at) values (?, 'members', '2027-01-01T00:00:00.000Z')").bind(HARBOR),
    env.DB.prepare("insert into space_members (space, user_id, role) values (?, ?, 'editor'), (?, ?, 'viewer')").bind(HARBOR, editor.userId, HARBOR, member.userId),
  ]);
  await signedJson(device, "POST", "/api/v1/issues", { project: OPEN, key: "OPEN", title: "Everyone sees this" });
});

describe("the list of issues", () => {
  it("shows what waits for the owner first, then what is open by state", async () => {
    const asked = await make("Pick a colour", { decision: "Red or **blue**?", choices: ["Red", "Blue"], state: "in_progress" });
    const plain = await make("An ordinary one", { labels: ["Bug"], priority: 2 });
    const { status, html } = await page(`/issues?project=${HARBOR}`);
    expect(status).toBe(200);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    const decide = part(html, `decide-${asked.key}`);
    expect(decide).toContain("Red or <strong>blue</strong>?");
    expect(decide).toContain('value="Blue"');
    expect(part(html, "groups")).toContain(`/issues/${plain.key}`);
    expect(part(html, "issues-link")).toContain('class="bell-count warn"');
    // The start page tells the owner how many wait, and nobody else.
    expect(await (await browserGet("/", owner.cookie)).text()).toContain("need your decision");
    expect(await (await browserGet("/", member.cookie)).text()).not.toContain("need your decision");
  });

  it("is narrowed by words, label, milestone and state, on a board too", async () => {
    const one = await make("Whales in the harbour", { labels: ["Animals"], milestone: undefined });
    const two = await make("Seagulls on the roof", { labels: ["Animals"], state: "done" });
    for (const [query, sees, not] of [
      ["q=whales", one, two],
      ["label=Animals&state=done", two, one],
      ["view=board&q=whales", one, two],
      ["milestone=none&q=whales", one, two],
    ] as const) {
      const { html } = await page(`/issues?project=${HARBOR}&${query}`);
      expect(html, query).toContain(`href="/issues/${sees.key}"`);
      expect(html, query).not.toContain(`href="/issues/${not.key}"`);
    }
    expect((await page(`/issues?project=${HARBOR}&state=deciding`)).html).not.toContain(`href="/issues/${one.key}"`);
    expect((await page(`/issues?project=${HARBOR}&q=nothing-like-this`)).html).toContain("No issue here.");
  });

  it("hides what a reader may not see, and offers changes only to who may make them", async () => {
    const secret = await make("Only for members");
    const listed = async (who: Session) => (await page("/issues", who)).html;
    expect(await listed(member)).toContain("Only for members");
    expect(await listed(stranger)).not.toContain("Only for members");
    expect(await listed(stranger)).toContain("Everyone sees this");
    expect(await listed(member)).not.toContain(`data-state-of="${secret.key}"`);
    expect(await listed(editor)).toContain(`data-state-of="${secret.key}"`);
    expect((await page(`/issues/${secret.key}`, stranger)).status).toBe(404);
    expect((await post(`/issues/${secret.key}`, { state: "done" }, stranger)).status).toBe(404);
    expect((await post(`/issues/${secret.key}/comments`, { body: "Hello?" }, stranger)).status).toBe(404);
    expect((await page(`/search?q=members`, stranger)).html).not.toContain(secret.key);
    expect((await page(`/search?q=members`, member)).html).toContain(secret.key);
    // Not even its title, where another text names it.
    const res = await signedJson(device, "POST", "/api/v1/issues", { project: OPEN, title: "Names it", body: `See ${secret.key}.` });
    const { issue } = (await res.json()) as { issue: IssueSummary };
    expect((await page(`/issues/${issue.key}`, stranger)).html).not.toContain("Only for members");
    expect((await page(`/issues/${issue.key}`, member)).html).toContain("Only for members");
    const options = await browserGet("/issues/options", stranger.cookie);
    expect(JSON.stringify(await options.json())).not.toContain("Only for members");
  });

  it("asks who is not signed in to sign in", async () => {
    for (const path of ["/issues", "/issues/HAR-1", "/issues/settings", "/issues/pulse"]) {
      const res = await browserGet(path);
      expect(res.status, path).toBe(302);
      expect(res.headers.get("location"), path).toContain("/auth/login");
    }
  });
});

describe("an issue's page", () => {
  it("shows the text, what belongs to it and what happened", async () => {
    const p = await publish(device, { "index.html": "<h1>Notes</h1>" }, { title: "Measured notes", project: HARBOR });
    const parent = await make("The whole");
    const i = await make("A part", { parent: parent.key, body: `- [ ] first\n- [x] second\n\nSee ${ORIGIN}/a/${p.body.id} and ${parent.key}.`, branch: "har-part" });
    await signedJson(device, "POST", "/api/v1/issues/pulls", { pulls: [{ url: "https://github.com/x/harbor/pull/7", title: `${i.key} Do it`, body: "", branch: "har-part", state: "open", by: "sam", into_default: true }] });
    const { html } = await page(`/issues/${i.key}`);
    expect(part(html, "body")).toContain('data-box="0"');
    expect(part(html, "refs")).toContain("Measured notes");
    expect(part(html, "refs")).toContain("harbor#7");
    expect(part(html, "head")).toContain("The whole");
    expect(part(html, "talk")).toContain("moved it from Todo to <b>In Review</b>");
    expect(part(html, "talk")).toContain("<b>sam</b> opened");
    // The page lists the issue in its turn.
    expect((await page(`/a/${p.body.id}`)).html).toContain(`/issues/${i.key}`);
    // Small letters lead to the same page.
    expect(await page(`/issues/${i.key.toLowerCase()}`)).toMatchObject({ status: 302, to: `/issues/${i.key}` });
    expect((await page("/issues/HAR-99999")).status).toBe(404);
  });

  it("keeps a restricted page's title from who may not see it", async () => {
    const p = await publish(device, { "index.html": "<h1>x</h1>" }, { title: "Salaries", project: HARBOR });
    await env.DB.prepare("update artifacts set restriction = 'view' where id = ?").bind(p.body.id).run();
    const i = await make("Look at the numbers", { body: `${ORIGIN}/a/${p.body.id}` });
    expect((await page(`/issues/${i.key}`)).html).toContain("Salaries");
    expect((await page(`/issues/${i.key}`, member)).html).not.toContain("Salaries");
  });

  it("is changed by the owner and the project's editors only", async () => {
    const i = await make("Change me");
    expect((await post(`/issues/${i.key}`, { state: "in_progress" }, member)).status).toBe(403);
    expect((await post(`/issues/${i.key}/box`, { line: "0", text: "x", done: "1" }, member)).status).toBe(403);
    expect((await post(`/issues/${i.key}/delete`, {}, editor)).status).toBe(403);
    expect(await post(`/issues/${i.key}`, { state: "in_progress", back: `/issues?project=${HARBOR}` }, editor)).toMatchObject({ status: 303, to: `/issues?project=${HARBOR}` });
    expect(await read(i.key)).toMatchObject({ state: "in_progress" });
    // Back only to the issues.
    for (const back of ["https://evil.example/issues", "//evil.example", "/auth/logout", "/\t/evil.example"]) {
      expect((await post(`/issues/${i.key}`, { priority: "1", back }, editor)).to, back).toBe(`/issues/${i.key}`);
    }
    // No change without the form's token, or from another site.
    expect((await browserPost(`/issues/${i.key}`, owner.cookie, { state: "done" })).status).toBe(403);
    expect((await browserPost(`/issues/${i.key}`, owner.cookie, { csrf: owner.csrf, state: "done" }, "https://evil.example")).status).toBe(403);
    expect(await read(i.key)).toMatchObject({ state: "in_progress", priority: 1 });
  });

  it("changes what beside it is chosen", async () => {
    const i = await make("Choose", { labels: ["Bug"] });
    const other = await make("Another");
    const res = await SELF.fetch(`${ORIGIN}/issues/${i.key}`, {
      method: "POST", redirect: "manual", headers: { cookie: owner.cookie, origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams([["csrf", owner.csrf], ["set_labels", "1"], ["labels", "Bug"], ["labels", "Fresh"], ["labels", ""]]).toString(),
    });
    expect(res.status).toBe(303);
    await post(`/issues/${i.key}`, { link_kind: "blocked_by", other: `${other.key} Another` });
    await post(`/issues/${i.key}`, { link: "https://example.com/spec", link_title: "The spec" });
    let d = await read(i.key);
    expect(d.labels.sort()).toEqual(["Bug", "Fresh"]);
    expect(d.blocked_by).toEqual([other.key]);
    expect(d.links).toMatchObject([{ url: "https://example.com/spec", title: "The spec" }]);
    await post(`/issues/${i.key}`, { unlink: other.key });
    await post(`/issues/${i.key}`, { remove_link: "https://example.com/spec" });
    await post(`/issues/${i.key}`, { set_labels: "1", labels: "" });
    d = await read(i.key);
    expect([d.labels, d.blocked_by, d.links]).toEqual([[], [], []]);
    expect((await post(`/issues/${i.key}`, { link: "javascript:alert(1)" })).status).toBe(400);
    expect((await post(`/issues/${i.key}`, { link_kind: "blocks", other: "HAR-99999" })).status).toBe(404);
  });

  it("joins two people's changes of a description, or says that it cannot", async () => {
    const i = await make("Two hands", { body: "one\n\ntwo\n\nthree" });
    await signedJson(device, "PATCH", `/api/v1/issues/${i.key}`, { body: "one\n\ntwo\n\nthree by the agent" });
    expect((await post(`/issues/${i.key}`, { title: "Two hands", body: "one by me\r\n\r\ntwo\r\n\r\nthree", base: "one\r\n\r\ntwo\r\n\r\nthree" })).status).toBe(303);
    expect((await read(i.key)).body).toBe("one by me\n\ntwo\n\nthree by the agent");
    const clash = await post(`/issues/${i.key}`, { body: "mine\n\ntwo\n\nthree", base: "one\n\ntwo\n\nthree" });
    expect(clash.status).toBe(409);
    // What it said before each rewrite can be read, by who sees the issue.
    const was = /\/issues\/[A-Z]+-\d+\/was\/[a-z0-9]+/.exec((await page(`/issues/${i.key}`)).html)![0];
    const diff = await page(was);
    expect(diff.html).toContain('<div class="del">');
    expect((await page(was, stranger)).status).toBe(404);
  });

  it("ticks a box of its text", async () => {
    const i = await make("Boxes", { body: "- [ ] one\n- [ ] two" });
    expect((await post(`/issues/${i.key}/box`, { line: "1", text: "two", done: "1" }, editor)).status).toBe(303);
    expect((await read(i.key)).body).toBe("- [ ] one\n- [x] two");
    expect((await post(`/issues/${i.key}/box`, { line: "1", text: "gone", done: "1" })).status).toBe(409);
  });

  it("goes to the trash and comes back by the owner's hand", async () => {
    const i = await make("Throw me away");
    expect((await post(`/issues/${i.key}/delete`, {})).to).toBe(`/issues?project=${HARBOR}`);
    expect((await page(`/issues/${i.key}`)).status).toBe(404);
    const { html } = await page("/issues/settings");
    expect(part(html, "trash")).toContain("Throw me away");
    const id = (await env.DB.prepare("select id from issues where title = 'Throw me away'").first<{ id: string }>())!.id;
    expect((await post("/issues/settings/restore", { id }, editor)).status).toBe(403);
    expect((await post("/issues/settings/restore", { id })).to).toBe(`/issues/${i.key}`);
    expect((await page(`/issues/${i.key}`)).status).toBe(200);
  });
});

describe("talking on an issue", () => {
  it("is for everybody who sees it; deciding is the owner's", async () => {
    const i = await make("Ask", { decision: "Yes or no?", choices: ["Yes", "No"] });
    expect((await post(`/issues/${i.key}/comments`, { body: "I would say yes." }, member)).status).toBe(303);
    expect((await post(`/issues/${i.key}/comments`, { decides: "1", choice: "Yes" }, editor)).status).toBe(403);
    expect((await read(i.key)).decision_since).not.toBeNull();
    expect((await page(`/issues/${i.key}`, editor)).html).not.toContain('name="decides"');
    // Neither a choice nor a word is no decision.
    expect((await post(`/issues/${i.key}/comments`, { decides: "1", body: " " })).status).toBe(400);
    const done = await post(`/issues/${i.key}/comments`, { decides: "1", choice: "Yes", body: "Next week." });
    expect(done.to).toMatch(new RegExp(`^/issues/${i.key}#c-[a-z0-9]+$`));
    const d = await read(i.key);
    expect(d.decision_since).toBeNull();
    expect(d.comment_list.at(-1)).toMatchObject({ body: "Yes\n\nNext week.", by_owner: true, answers: true });
  });

  it("lets the owner say that nothing is left to decide, or put an issue on top", async () => {
    const i = await make("Moot", { decision: "Still?" });
    await post(`/issues/${i.key}/comments`, { decides: "1", settle: "1" });
    expect((await read(i.key)).decision_since).toBeNull();
    expect((await post(`/issues/${i.key}`, { waiting: "1" }, editor)).status).toBe(403);
    await post(`/issues/${i.key}`, { waiting: "1" });
    expect((await read(i.key)).decision_since).not.toBeNull();
  });

  it("lets who wrote a comment change it, and the owner delete any", async () => {
    const i = await make("Talk");
    await post(`/issues/${i.key}/comments`, { body: "Mine" }, member);
    const id = (await read(i.key)).comment_list[0]!.id;
    const at = `/issues/${i.key}/comments/${id}`;
    expect((await post(at, { body: "Theirs" }, editor)).status).toBe(403);
    expect((await post(at, { body: "Theirs" })).status).toBe(403);
    expect((await post(`${at}/delete`, {}, editor)).status).toBe(403);
    await post(at, { body: "Mine, better" }, member);
    expect((await read(i.key)).comment_list[0]).toMatchObject({ body: "Mine, better" });
    // Not through another issue's address.
    const other = await make("Elsewhere");
    expect((await post(`/issues/${other.key}/comments/${id}/delete`, {})).status).toBe(404);
    expect((await post(`${at}/delete`, {})).status).toBe(303);
    expect((await read(i.key)).comment_list).toEqual([]);
  });

  it("shows nothing that a text tries to run", async () => {
    const evil = `<script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1)) ![](https://evil.example/p.png)`;
    const i = await make(evil.slice(0, 200), { body: evil, labels: ["<b>x"], decision: evil, choices: [`"><script>alert(2)</script>`] });
    await post(`/issues/${i.key}/comments`, { body: evil }, member);
    for (const path of [`/issues/${i.key}`, `/issues?project=${HARBOR}`, `/issues?project=${HARBOR}&view=board`, "/search?q=alert", `/issues?project=${HARBOR}&q=${encodeURIComponent('"><script>alert(3)</script>')}`]) {
      const { html } = await page(path);
      expect(html, path).not.toMatch(/<script>alert|<img[^>]*onerror|href="javascript:|src="https:\/\/evil/i);
    }
  });
});

describe("pictures", () => {
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const send = (who: Session, project: string, body: BodyInit = png, headers: Record<string, string> = {}) =>
    SELF.fetch(`${ORIGIN}/issues/files?project=${encodeURIComponent(project)}&name=shot.png`, { method: "POST", redirect: "manual", headers: { cookie: who.cookie, origin: ORIGIN, "x-csrf": who.csrf, ...headers }, body });

  it("are taken from who may comment, and shown to who sees the project", async () => {
    await make("With pictures");
    expect((await send(stranger, HARBOR)).status).toBe(404);
    expect((await send(member, HARBOR, png, { "x-csrf": "wrong" })).status).toBe(403);
    expect((await send(member, HARBOR, png, { origin: "https://evil.example" })).status).toBe(403);
    expect((await send(member, HARBOR, "<svg onload=alert(1)>")).status).toBe(400);
    const res = await send(member, HARBOR);
    expect(res.status).toBe(201);
    const { path } = (await res.json()) as { path: string };
    expect(path).toMatch(/^\/issues\/files\/[0-9a-f]{64}\.png$/);
    const shown = await browserGet(path, member.cookie);
    expect(shown.headers.get("content-type")).toBe("image/png");
    expect((await shown.arrayBuffer()).byteLength).toBe(png.length);
    const hidden = await browserGet(path, stranger.cookie);
    expect(hidden.status).toBe(404);
    await hidden.text();
  });

  it("are previewed with a text, as the page would show it", async () => {
    const ask = (body: unknown, csrf = member.csrf) => SELF.fetch(`${ORIGIN}/issues/preview`, { method: "POST", headers: { cookie: member.cookie, origin: ORIGIN, "x-csrf": csrf, "content-type": "application/json" }, body: JSON.stringify(body) });
    expect(((await (await ask({ text: "**bold** <script>x</script>" })).json()) as { html: string }).html).toBe("<p><strong>bold</strong> &lt;script&gt;x&lt;/script&gt;</p>");
    const no = await ask({ text: "x" }, "wrong");
    expect(no.status).toBe(403);
    await no.text();
  });
});

describe("a new issue and the settings", () => {
  it("are for who may write in a project, and for the owner", async () => {
    expect((await page("/issues/new", member)).status).toBe(403);
    expect((await page(`/issues/new?project=${HARBOR}`, editor)).html).toContain('name="title"');
    expect((await post("/issues/new", { project: HARBOR, title: "By a member" }, member)).status).toBe(403);
    const made = await post("/issues/new", { project: HARBOR, title: "By an editor", body: "Text", state: "backlog", priority: "3", labels: "Bug", milestone: "", parent: "" }, editor);
    expect(made.status).toBe(303);
    expect(await read(made.to!.split("/").pop()!)).toMatchObject({ title: "By an editor", body: "Text", state: "backlog", priority: 3, labels: ["Bug"], by_agent: false });
    expect((await post("/issues/new", { project: HARBOR, title: " " }, editor)).status).toBe(400);
    for (const who of [editor, member]) expect((await page("/issues/settings", who)).status).toBe(403);
    for (const path of ["tracker", "milestone", "milestone/delete", "hook", "hook/delete"]) expect((await post(`/issues/settings/${path}`, { project: HARBOR, name: "x", key: "ZZZ", label: "x", id: "x" }, editor)).status, path).toBe(403);
  });

  it("start a project's issues, keep milestones and connect GitHub", async () => {
    expect((await post("/issues/settings/tracker", { project: "Lighthouse", key: "lig" })).to).toBe("/issues?project=Lighthouse");
    expect((await post("/issues/settings/tracker", { project: "Another", key: "LIG" })).status).toBe(409);
    await post("/issues/settings/milestone", { project: "Lighthouse", name: "First light", due: "2027-03-01" });
    let html = (await page("/issues/settings")).html;
    expect(part(html, "milestones-LIG")).toContain("due 2027-03-01");
    await post("/issues/settings/milestone", { project: "Lighthouse", name: "First light", closed: "1" });
    html = (await page("/issues/settings")).html;
    expect(part(html, "milestones-LIG")).toMatch(/closed<\/span>/);
    expect(part(html, "milestones-LIG")).toContain("due 2027-03-01");
    await post("/issues/settings/hook", { label: "x/harbor" });
    html = (await page("/issues/settings")).html;
    const [, path] = /data-copy="http:\/\/[^"]+(\/hooks\/github\/[a-z0-9]+)"/.exec(html)!;
    const ping = await SELF.fetch(`${ORIGIN}${path}`, { method: "POST", body: "{}", headers: { "x-github-event": "ping" } });
    expect(ping.status).toBe(401);
    await ping.text();
    await post("/issues/settings/hook/delete", { id: path!.split("/").pop()! });
    expect((await page("/issues/settings")).html).not.toContain(path);
  });
});
