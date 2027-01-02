/** The page that a workflow writes about what another run has found (src/issues/run-pages.ts). */
import type { IssueDetail, PageDetail, RunPagePublished, RunRuleSummary } from "@codesk/shared";
import { beforeAll, beforeEach, describe, expect, it } from "@codesk/testing";
import { randomId } from "../src/core/encoding.ts";
import { forgetKeys } from "../src/core/github-token.ts";
import { all, run, sql } from "../src/core/sql.ts";
import { claims, github, signed, standInForGitHubsKeys } from "./support/github-token.ts";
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
import { deliver, FOREIGN, news, type RunTold } from "./support/runs.ts";
import { env, SELF } from "./support/runtime.ts";

let device: TestDevice;
let owner: Awaited<ReturnType<typeof sessionCookie>>;
const HOOK = randomId();
const PAGE = { title: "{title}: explained", workflow: "explain.yml", hosts: ["github.com", "www.npmjs.com"] };
const RULE = {
  workflow: "alert-check.yml",
  run_name: "alert-check {env} {id} | {title}",
  question: "What now?",
  choices: ["Look into it", "Wait"],
  page: PAGE,
};
const TEXT = "# A hole\n\nRead [the notice](https://github.com/harbor/boat/security).\n";

const api = async <T>(method: string, path: string, json?: unknown): Promise<{ status: number; body: T }> => {
  const at = `/api/v1${path}`;
  const res = await (json ? signedJson(device, method, at, json) : signedFetch(device, method, at));
  return { status: res.status, body: (await res.json()) as T };
};
const issue = async (key: string) => (await api<IssueDetail>("GET", `/issues/${key}`)).body;
const pageAt = async (url: string) => (await api<PageDetail>("GET", `/artifacts/${url.slice(-16)}`)).body;
const textAt = async (url: string) =>
  (await signedFetch(device, "GET", `/api/v1/artifacts/${url.slice(-16)}/files/index.md`)).text();

/** A project whose issues come from the runs of one repository, by a rule that the owner has said yes to. */
async function projectWith(project: string, key: string, rule: object = {}): Promise<string> {
  const source = `harbor/${project.toLowerCase()}`;
  await api("POST", "/issues/trackers", { project, key });
  const { status, body } = await api<RunRuleSummary>("POST", "/issues/runs", { ...RULE, source, project, ...rule });
  expect(status).toBe(201);
  const yes = { csrf: owner.csrf, id: body.id };
  expect((await browserPost(`/projects/${project}/runs/approve`, owner.cookie, yes)).status).toBe(303);
  return source;
}
const tell = (repo: string, name: string, told: RunTold = {}) => deliver(news(name, { repo, ...told }), HOOK);

type Answer = RunPagePublished & { error?: { code: string; message: string } };
async function post(token: string, body: unknown): Promise<{ status: number; body: Answer }> {
  const res = await SELF.fetch(`${ORIGIN}/hooks/pages`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Answer };
}
/** As a run of explain.yml in `repo` does, but for what `said` says otherwise. */
const send = async (repo: string, run: string, markdown = TEXT, said: object = {}) =>
  post(await signed({ ...claims(repo), ...said }), { run, markdown });

standInForGitHubsKeys();
beforeAll(async () => {
  [device, owner] = [await createDevice(), await sessionCookie("root")];
  await run(
    env.DB,
    sql`insert into issue_hooks (id, source, created_at, approved_at) values (${HOOK}, 'harbor', '2026-12-01', '2026-12-01')`,
  );
});
const pages = () =>
  all<{ id: string; title: string; project: string }>(env.DB, sql`select id, title, project from artifacts`);

describe("the page of a run", () => {
  it("stands with the issue that the run has made, and is written again at the same address", async () => {
    const repo = await projectWith("Boat", "BOA");
    const name = "alert-check stg 7f-1 | Too many errors";
    await tell(repo, name);
    const first = await send(repo, name);
    expect(first).toEqual({ status: 200, body: { issue: "BOA-1", url: first.body.url, version: 1 } });
    const { url } = first.body;
    expect(await issue("BOA-1")).toMatchObject({
      state: "todo",
      questions: [],
      comment_list: [],
      links: [{ kind: "page", url, title: "Too many errors: explained" }],
    });
    expect(await pageAt(url)).toMatchObject({
      title: "Too many errors: explained",
      project: "Boat",
      versions: [{ version: 1, by_run: true }],
    });
    expect(await textAt(url)).toBe(TEXT.trim());

    // The same once more is no new version. What is other is one.
    expect((await send(repo, name)).body).toMatchObject({ url, version: 1 });
    expect((await send(repo, name, `${TEXT}\nIt is mended.`)).body).toMatchObject({ url, version: 2 });
    expect((await issue("BOA-1")).links).toHaveLength(1);
    expect(await textAt(url)).toContain("It is mended.");

    // The owner sees whose it is: the workflow's, and not their own or an agent's.
    const html = await (await browserGet(new URL(url).pathname, owner.cookie)).text();
    expect(html).toContain("explain.yml (GitHub)");
    const log = await all(
      env.DB,
      sql`select actor_type, actor_label, action, metadata from audit_events where target_id = ${url.slice(-16)} order by event_at`,
    );
    expect(log).toMatchObject([
      { actor_label: "explain.yml (GitHub)", action: "artifact.create" },
      { actor_label: "explain.yml (GitHub)", action: "artifact.update" },
    ]);
    expect(JSON.stringify(log)).toContain("53273516478");
    // It is no computer that the owner has let in.
    const settings = await (await browserGet("/settings", owner.cookie)).text();
    expect(settings).not.toContain("explain.yml (GitHub)");
  });

  it("puts nothing into the issue that the run has said", async () => {
    const repo = await projectWith("Cove", "COV");
    await tell(repo, "alert-check stg c-1 | A leak");
    const { status } = await send(repo, `alert-check stg c-1 | ${FOREIGN}`, `# ${FOREIGN}\n\n${FOREIGN}`);
    expect(status).toBe(200);
    expect(JSON.stringify(await issue("COV-1"))).not.toContain(FOREIGN);
    for (const table of ["issues", "issue_comments", "issue_events", "issue_refs", "issue_runs"]) {
      const { results } = await env.DB.prepare(`select * from ${table}`).all();
      expect(JSON.stringify(results), table).not.toContain(FOREIGN);
    }
  });

  it("is one for each run, also when two are sent at once", async () => {
    const repo = await projectWith("Pier", "PIE");
    await tell(repo, "alert-check stg p-1 | Slow");
    await tell(repo, "alert-check stg p-2 | Slow", { number: 143 });
    const both = await Promise.all([1, 2].map(() => send(repo, "alert-check stg p-1 | Slow")));
    const good = both.filter(({ status }) => status === 200);
    expect(good.length).toBeGreaterThan(0);
    for (const { status } of both) expect([200, 409]).toContain(status);
    expect((await send(repo, "alert-check stg p-1 | Slow")).body.url).toBe(good[0]!.body.url);
    const other = await send(repo, "alert-check stg p-2 | Slow");
    expect(other.body).toMatchObject({ issue: "PIE-1", version: 1 });
    expect((await pages()).filter(({ project }) => project === "Pier")).toHaveLength(2);
    expect((await issue("PIE-1")).links).toHaveLength(2);
  });

  it("stays as the owner has left it: changed, deleted, or with its issue gone", async () => {
    const repo = await projectWith("Quay", "QUA");
    const names = ["q-1", "q-2", "q-3"].map((id) => `alert-check stg ${id} | Alert ${id}`);
    for (const name of names) await tell(repo, name);
    const urls: string[] = [];
    for (const name of names) urls.push((await send(repo, name)).body.url);
    const [changed, deleted] = urls.map((url) => `/a/${url.slice(-16)}`) as [string, string];

    const save = { csrf: owner.csrf, base_version: "1", title: "Alert q-1: explained", markdown: "# Mine" };
    expect((await browserPost(`${changed}/edit`, owner.cookie, save)).status).toBe(303);
    expect(await send(repo, names[0]!, "# Other")).toMatchObject({ status: 409, body: { error: { code: "changed" } } });
    expect(await textAt(urls[0]!)).toBe("# Mine");

    expect((await signedFetch(device, "DELETE", `/api/v1/artifacts/${deleted.slice(3)}`)).status).toBe(200);
    expect(await send(repo, names[1]!, "# Other")).toMatchObject({ status: 410, body: { error: { code: "deleted" } } });
    await run(env.DB, sql`update issues set deleted_at = '2027-01-01' where project = 'Quay' and number = 3`);
    expect(await send(repo, names[2]!, "# Other")).toMatchObject({ status: 410, body: { error: { code: "deleted" } } });
  });
});

describe("a run that sends a page", () => {
  let repo: string;
  const NAME = "alert-check stg r-1 | Alert";
  beforeAll(async () => {
    repo = await projectWith("Reef", "REE");
    await tell(repo, NAME);
  });
  beforeEach(() => {
    github.says = undefined;
  });
  const written = async () => (await pages()).filter(({ project }) => project === "Reef").length;

  it("is refused unless GitHub says that it is one of the workflow that the owner has allowed", async () => {
    const WORKFLOWS = `${repo}/.github/workflows`;
    const refused: [string, object][] = [
      ["another workflow", { workflow_ref: `${WORKFLOWS}/ci.yml@refs/heads/main` }],
      [
        "the workflow on another branch",
        { ref: "refs/heads/topic", workflow_ref: `${WORKFLOWS}/explain.yml@refs/heads/topic` },
      ],
      ["the workflow of main, for another branch", { ref: "refs/heads/topic" }],
      [
        "the workflow of another repository",
        { workflow_ref: "stranger/reef/.github/workflows/explain.yml@refs/heads/main" },
      ],
      ["another repository", { ...claims("stranger/reef") }],
      ["a later repository of the same name", { repository_id: "1" }],
      ...["push", "pull_request", "pull_request_target", "issues", "issue_comment", "workflow_run"].map(
        (event_name): [string, object] => [event_name, { event_name }],
      ),
    ];
    for (const [who, said] of refused)
      expect(await send(repo, NAME, TEXT, said), who).toMatchObject({
        status: 403,
        body: { error: { code: "not_allowed" } },
      });
    expect(await written()).toBe(0);
  });

  it("is refused with a token that is not GitHub's, not for this site, or of another time", async () => {
    const good = claims(repo);
    const now = Math.floor(Date.now() / 1000);
    const [head, body, signature] = (await signed(good)).split(".") as [string, string, string];
    const other = (await signed({ ...good, repository: "harbor/elsewhere" })).split(".")[1]!;
    const none = Buffer.from(JSON.stringify({ alg: "none", kid: "k1" })).toString("base64url");
    const tokens: [string, string][] = [
      ["nothing", ""],
      ["no token", "abc"],
      ["too long", `${head}.${body}.${signature}${"A".repeat(10_000)}`],
      ["somebody else's key", await signed(good, { by: "others" })],
      ["other words under the same signature", `${head}.${other}.${signature}`],
      ["without a signature", `${none}.${body}.`],
      ["signed with what is public", await signed(good, { head: { alg: "HS256" } })],
      ["another issuer", await signed({ ...good, iss: "https://token.example.com" })],
      ["for another site", await signed({ ...good, aud: "https://elsewhere.example" })],
      ["over", await signed({ ...good, exp: now - 120 })],
      ["not yet", await signed({ ...good, nbf: now + 120 })],
      ["without a run", await signed({ ...good, run_id: undefined })],
    ];
    for (const [which, token] of tokens)
      expect(await post(token, { run: NAME, markdown: TEXT }), which).toMatchObject({
        status: 401,
        body: { error: { code: "bad_token" } },
      });
    expect(await written()).toBe(0);
  });

  it("asks for GitHub's keys once, and again only after a while for one that is not known", async () => {
    forgetKeys();
    github.asked = 0;
    const stranger = async () =>
      post(await signed(claims(repo), { head: { kid: "k2" } }), { run: NAME, markdown: TEXT });
    for (let n = 0; n < 3; n++) expect((await stranger()).status).toBe(401);
    expect(github.asked).toBe(1);

    forgetKeys();
    github.says = () => new Response("no", { status: 500 });
    expect(await send(repo, NAME)).toMatchObject({ status: 503, body: { error: { code: "no_keys" } } });
    github.says = undefined;
    expect(await written()).toBe(0);
  });

  it("names a run that has an issue", async () => {
    for (const name of ["alert-check stg r-9 | Alert", "alert-check prd r-1 | Alert", "something else"])
      expect(await send(repo, name)).toMatchObject({ status: 404, body: { error: { code: "no_issue" } } });
  });

  it("sends words, tables, code and links that were allowed, and nothing else", async () => {
    const wrong = [
      "<b>bold</b>",
      "| a |\n|---|\n| <script>alert(1)</script> |",
      "<!-- hidden -->",
      "![a picture](https://github.com/a.png)",
      "[x](https://evil.example)",
      "[x](http://github.com/a)",
      "[x](https://github.com@evil.example/)",
      "[x](https://github.com&#46;evil.example/)",
      "[x](https://github.com.evil.example/)",
      "[x](//evil.example)",
      "[x](/a/0123456789abcdef)",
      "[x](javascript:alert(1))",
      "[x]\n\n[x]: https://evil.example",
      "<https://evil.example>",
      "See www.evil.example.",
      "Write to sam@evil.example.",
      "{{include /a/0123456789abcdef}}",
      "{{recent}}",
      "{{field}}",
      "- [ ] Do it",
    ];
    for (const markdown of wrong)
      expect(await send(repo, NAME, markdown), markdown).toMatchObject({
        status: 400,
        body: { error: { code: "not_plain" } },
      });
    for (const body of ["{", { run: NAME }, { run: NAME, markdown: "  " }, { markdown: TEXT }, []])
      expect((await post(await signed(claims(repo)), body)).status, JSON.stringify(body)).toBe(400);
    for (const long of ["a".repeat(100_001), "あ".repeat(40_000), "a".repeat(700_000)])
      expect((await send(repo, NAME, long)).status).toBe(413);
    expect(await written()).toBe(0);

    const right = [
      "## Words\n\n**Bold**, *not*, `a@1.2.3`, a<br>line and \\* a star.",
      "> A quote\n\n1. One\n   - Two\n\n---\n\n| a | b |\n|---|:-:|\n| [x](#words) | [y](https://www.npmjs.com/package/x) |",
      "```js\nconst a = '<b>';\n```\n\n```mermaid\nflowchart TD\n  a --> b\n```",
      "See https://github.com/harbor/reef and [this](https://GitHub.com?a=1).",
    ];
    for (const markdown of right) expect((await send(repo, NAME, markdown)).status, markdown).toBe(200);
  });
});

describe("the rule of a page", () => {
  it("is a part of what the owner says yes to, and without it a run writes none", async () => {
    await api("POST", "/issues/trackers", { project: "Ramp", key: "RAM" });
    const wanted = { ...RULE, project: "Ramp", source: "harbor/ramp" };
    const { body } = await api<RunRuleSummary>("POST", "/issues/runs", wanted);
    expect(body.page).toEqual({ ...PAGE, workflow: ".github/workflows/explain.yml" });
    const shown = async () => (await browserGet("/projects/Ramp", owner.cookie)).text();
    const html = await shown();
    for (const said of [
      "{title}: explained",
      ".github/workflows/explain.yml",
      "github.com, www.npmjs.com",
      "before anybody has checked it",
    ])
      expect(html).toContain(said);
    // Another wish is another request, also when only the page is other.
    const less = await api<RunRuleSummary>("POST", "/issues/runs", { ...wanted, page: { ...PAGE, hosts: [] } });
    expect(less.status).toBe(201);
    expect(less.body.id).not.toBe(body.id);
    expect(await shown()).toContain("It has no links to other sites.");

    const repo = await projectWith("Lamp", "LAM", { page: undefined });
    const name = "alert-check stg l-1 | Alert";
    await tell(repo, name);
    expect((await send(repo, name)).status).toBe(403);
    expect(
      (await api<{ runs: RunRuleSummary[] }>("GET", "/issues/runs")).body.runs.find((r) => r.project === "Lamp")?.page,
    ).toBeNull();
  });

  it("is refused when it cannot be read", async () => {
    await api("POST", "/issues/trackers", { project: "Sail", key: "SAI" });
    for (const page of [
      { title: "Explained" },
      { title: "{title} {id}" },
      { title: "{title} {title}" },
      { workflow: "../explain.yml" },
      { hosts: ["*.github.com"] },
      { hosts: ["https://github.com"] },
      { hosts: ["localhost"] },
    ])
      expect(
        (
          await api("POST", "/issues/runs", {
            ...RULE,
            project: "Sail",
            source: "harbor/sail",
            page: { ...PAGE, ...page },
          })
        ).status,
        JSON.stringify(page),
      ).toBe(400);
  });

  it("holds for issues that were made once the site knew the repository by its number", async () => {
    const repo = await projectWith("Knot", "KNO");
    const name = "alert-check stg k-1 | Alert";
    await tell(repo, name);
    // As the site has it from before an update.
    await run(env.DB, sql`update issue_runs set repo_id = null, branch = null where project = 'Knot'`);
    expect((await send(repo, name)).status).toBe(403);
  });
});
