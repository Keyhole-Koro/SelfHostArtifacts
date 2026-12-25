import { type IssueImport, type IssueImportReport, type IssueListResponse, issueImportSchema } from "@artifact/shared";
import { afterEach, beforeEach, describe, expect, it, mock } from "@artifact/testing";
import { differences } from "../src/issues/linear/compare.ts";
import { convert, stateOf } from "../src/issues/linear/convert.ts";
import { formatLinear, importIssues, importLinear, portions } from "../src/issues/linear/import.ts";
import type { LinearIssue, LinearProject, LinearTeam } from "../src/issues/linear/read.ts";
import { filesOf, textFrom } from "../src/issues/linear/text.ts";
import { pairedHome, useProfile } from "./cli-fixture.ts";

const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T00:00:00.000Z`;
const issue = (number: number, more: Partial<LinearIssue> = {}): LinearIssue => ({
  id: `id-${number}`,
  number,
  title: `Issue ${number}`,
  description: null,
  priority: 0,
  dueDate: null,
  estimate: null,
  trashed: null,
  createdAt: at(1),
  updatedAt: at(2),
  startedAt: null,
  completedAt: null,
  canceledAt: null,
  state: { name: "Todo", type: "unstarted" },
  labels: { nodes: [] },
  creator: { name: "Sam" },
  botActor: null,
  assignee: null,
  parent: null,
  project: null,
  comments: { nodes: [] },
  attachments: { nodes: [] },
  relations: { nodes: [] },
  ...more,
});
const comment = (id: string, body: string, day: number, more: object = {}) => ({
  id,
  body,
  quotedText: null,
  createdAt: at(day),
  editedAt: null,
  parent: null,
  user: { name: "Sam" },
  botActor: null,
  externalUser: null,
  ...more,
});
const pull = (n: number, metadata: object) => ({
  url: `https://github.com/o/r/pull/${n}/files`,
  title: `#${n}`,
  metadata: {
    title: `Fix: the bell, no. ${n}`,
    status: "open",
    draft: false,
    linkKind: "closes",
    branch: `feat/${n}`,
    ...metadata,
  },
});
const project = (id: string, more: Partial<LinearProject> = {}): LinearProject => ({
  id,
  name: `Project ${id}`,
  description: null,
  content: null,
  targetDate: null,
  createdAt: at(1),
  completedAt: null,
  canceledAt: null,
  ...more,
});
const team = (issues: LinearIssue[], more: Partial<LinearTeam> = {}): LinearTeam => ({
  key: "HAR",
  issues,
  projects: [],
  waiting: new Map(),
  ...more,
});
const other = (number: number, team = "HAR") => ({
  id: team === "HAR" ? `id-${number}` : `${team}-${number}`,
  team: { key: team },
});
const none = new Map<string, string>();
const UPLOAD = "https://uploads.linear.app/aa/bb/cc";

describe("texts from Linear", () => {
  const left: string[] = [];
  const text = (md: string) =>
    textFrom(md, {
      key: "HAR",
      files: new Map([[UPLOAD, "/issues/files/x.png"]]),
      pulls: new Map([["fix-the-bell-no-7", "https://github.com/o/r/pull/7"]]),
      left: (u) => left.push(u),
    });

  it("name issues instead of leading to them there", () => {
    expect(
      text("[HAR-1](https://linear.app/w/issue/HAR-1/some-slug) と [har-2](https://linear.app/w/issue/HAR-2)。"),
    ).toBe("HAR-1 と HAR-2。");
    expect(
      text(
        "[この話](https://linear.app/w/issue/HAR-3/x#comment-1234abcd) と [a [b] c](https://linear.app/w/issue/HAR-4/x)",
      ),
    ).toBe("[この話](/issues/HAR-3) と [a [b] c](/issues/HAR-4)");
    expect(
      text(
        "(https://linear.app/w/issue/HAR-5）で, https://linear.app/w/issue/HAR-6. <https://linear.app/w/issue/HAR-7/slug>",
      ),
    ).toBe("(HAR-5）で, HAR-6. HAR-7");
    // An address that Linear made a link together with the words after it.
    expect(
      text("[https://linear.app/w/issue/HAR-8）に合わせる。](<https://linear.app/w/issue/HAR-8%EF%BC%89%E3%81%AB>)"),
    ).toBe("HAR-8）に合わせる。");
  });

  it("keep what stands after an address: the end of a sentence, or of what is emphasized", () => {
    expect(
      text(
        "See https://linear.app/w/issue/HAR-6/fix-login. Then **https://linear.app/w/issue/HAR-6/fix-login** is first, _https://linear.app/w/issue/HAR-7_!",
      ),
    ).toBe("See HAR-6. Then **HAR-6** is first, _HAR-7_!");
    expect(
      text(
        "https://linear.app/w/issue/HAR-1,https://linear.app/w/issue/HAR-2/x,https://linear.app/w/issue/HAR-3#comment-1; (https://linear.app/w/issue/HAR-4/x)",
      ),
    ).toBe("HAR-1,HAR-2,HAR-3; (HAR-4)");
    // The words of a title may be Japanese, as they are or as an address writes them.
    expect(
      text(
        "https://linear.app/w/issue/HAR-1/ログイン修正 と https://linear.app/w/issue/HAR-2/%E3%83%AD、https://linear.app/w/issue/HAR-3を見る <https://linear.app/w/issue/HAR-4/ログイン>",
      ),
    ).toBe("HAR-1 と HAR-2、HAR-3を見る HAR-4");
    expect(text(`${UPLOAD}. https://linear.app/w/review/fix-the-bell-no-7-13be80d47ec5!`)).toBe(
      "[/issues/files/x.png](/issues/files/x.png). https://github.com/o/r/pull/7!",
    );
  });

  it("lead to pull requests instead of Linear's reviews of them, and to files here", () => {
    expect(
      text(
        "[o/r#251](https://linear.app/w/review/何か-13be80d47ec5), [Fix: the bell, no. 7](https://linear.app/w/review/fix-the-bell-no-7-13be80d47ec5)",
      ),
    ).toBe("[o/r#251](https://github.com/o/r/pull/251), [Fix: the bell, no. 7](https://github.com/o/r/pull/7)");
    expect(text(`![図](${UPLOAD}) [file](<${UPLOAD}> "x")`)).toBe(
      "![図](/issues/files/x.png) [file](/issues/files/x.png)",
    );
  });

  it("stay as they are in code, for other teams and elsewhere, and what still leads there is told", () => {
    left.length = 0;
    const same =
      "`https://linear.app/w/issue/HAR-1`\n```\nhttps://linear.app/w/issue/HAR-1\n```\n[b](https://linear.app/w/issue/OPS-1/x) https://linear.app/docs [c](https://a.example/linear.app/w/issue/HAR-1) ![g](https://uploads.linear.app/gone)";
    expect(text(same)).toBe(same);
    expect(left).toEqual([
      "https://linear.app/w/issue/OPS-1/x",
      "https://linear.app/docs",
      "https://uploads.linear.app/gone",
    ]);
    expect(text("```\n```\nhttps://linear.app/w/issue/HAR-1")).toBe("```\n```\nHAR-1");
  });
});

describe("issues from Linear", () => {
  it("are what the site takes, with all that belongs to them", () => {
    const c = convert(
      team(
        [
          issue(2, {
            title: " Bell ",
            description: `See [HAR-1](https://linear.app/w/issue/HAR-1/x).`,
            priority: 2,
            dueDate: "2027-01-31",
            state: { name: "In Review", type: "started" },
            startedAt: at(3),
            labels: { nodes: [{ name: "Bug" }, { name: "要判断" }, { name: "a, b" }] },
            assignee: { name: "Sam" },
            estimate: 3,
            parent: other(1),
            project: { id: "p1" },
            comments: {
              nodes: [
                comment("c2", "Second", 5, { parent: { id: "c1" }, editedAt: at(6) }),
                comment("c1", "First", 4, {
                  user: null,
                  botActor: { name: "GitHub" },
                  quotedText: "that\nhttps://linear.app/w/issue/HAR-1/x",
                }),
                comment("c3", "  ", 6),
              ],
            },
            attachments: {
              nodes: [
                pull(7, { status: "merged", linkKind: "contributes" }),
                pull(8, {}),
                { url: "https://github.com/o/r/commit/0123456789abcdef", title: "A commit", metadata: {} },
                { url: "https://site.example/a/x7k2m9q4p1r8t3v6", title: "A page", metadata: null },
                { url: "not an address", title: "?", metadata: null },
              ],
            },
            relations: {
              nodes: [
                { type: "blocks", relatedIssue: other(1) },
                { type: "similar", relatedIssue: other(1) },
                { type: "related", relatedIssue: other(9, "OPS") },
              ],
            },
          }),
          issue(1, {
            state: { name: "Shipped", type: "completed" },
            completedAt: at(9),
            labels: { nodes: [{ name: "要判断" }] },
            creator: null,
            parent: other(1, "OPS"),
          }),
          issue(3, { trashed: true }),
        ],
        {
          projects: [
            project("p1", {
              name: "Winter  storms",
              description: "Short",
              content: "After [HAR-1](https://linear.app/w/issue/HAR-1/x), https://linear.app/w/project/x",
              targetDate: "2027-02-01",
              completedAt: at(8),
            }),
            project("p2"),
          ],
          waiting: new Map([[2, at(4)]]),
        },
      ),
      none,
      "要判断",
    );
    expect(
      issueImportSchema.safeParse({
        project: "Deck",
        key: "HAR",
        from: "linear",
        highest: c.highest,
        milestones: c.milestones,
        issues: c.issues,
        relations: c.relations,
      }).error,
    ).toBeUndefined();
    expect(c.highest).toBe(3);
    expect(c.issues.map((i) => i.number)).toEqual([1, 2]);
    expect(c.issues[0]).toMatchObject({
      state: "done",
      closed_at: at(9),
      author: "Linear",
      labels: [],
      decision_at: null,
      body: "",
    });
    expect(c.issues[1]).toMatchObject({
      title: "Bell",
      body: "Due 2027-01-31.\n\nSee HAR-1.",
      state: "in_review",
      priority: 2,
      labels: ["Bug", "a b"],
      decision_at: at(4),
      milestone: "p1",
      branch: "feat/8",
      author: "Sam",
      started_at: at(3),
      closed_at: null,
    });
    expect(c.issues[1]!.comments).toEqual([
      {
        id: "c1",
        reply_to: null,
        author: "GitHub",
        body: "> that\n> HAR-1\n\nFirst",
        created_at: at(4),
        edited_at: null,
      },
      { id: "c2", reply_to: "c1", author: "Sam", body: "Second", created_at: at(5), edited_at: at(6) },
    ]);
    expect(c.issues[1]!.refs).toEqual([
      {
        url: "https://github.com/o/r/pull/7",
        kind: "pull",
        title: "Fix: the bell, no. 7",
        state: "merged",
        closes: false,
      },
      {
        url: "https://github.com/o/r/pull/8",
        kind: "pull",
        title: "Fix: the bell, no. 8",
        state: "open",
        closes: true,
      },
      { url: "https://github.com/o/r/commit/0123456789abcdef", kind: "commit", title: "A commit" },
      { url: "https://site.example/a/x7k2m9q4p1r8t3v6", kind: "link", title: "A page" },
    ]);
    expect(c.relations).toEqual({
      parents: [{ child: "id-2", parent: "id-1" }],
      links: [{ from: "id-2", to: "id-1", kind: "blocks" }],
    });
    expect(c.milestones).toEqual([
      {
        id: "p1",
        name: "Winter storms",
        body: "Short\n\nAfter HAR-1, https://linear.app/w/project/x",
        due: "2027-02-01",
        closed_at: at(8),
        created_at: at(1),
      },
    ]);
    expect(c.left).toEqual([
      "1 issues in Linear's trash",
      "1 issues have an assignee, which issues here do not have",
      "1 issues have an estimate",
      "1 issues are part of one that is another team's, or in the trash",
      "2 links lead to another team's issues, or only say that two are similar",
      "1 attachments are no web address",
      "1 projects without issues",
      'The milestone "Winter  storms" still leads to https://linear.app/w/project/x',
    ]);
  });

  it("have the state that is meant", () => {
    const all = [
      ["In Progress", "started", "in_progress"],
      ["Code review", "started", "in_review"],
      ["Doing", "started", "in_progress"],
      ["Triage", "triage", "backlog"],
      ["Later", "backlog", "backlog"],
      ["Next", "unstarted", "todo"],
      ["Cancelled", "canceled", "canceled"],
      ["Duplicate", "duplicate", "canceled"],
      ["Odd", "new", "todo"],
      ["Closed", "canceled", "canceled"],
      ["Closed", "completed", "done"],
      ["Todo", "canceled", "canceled"],
      ["Done", "started", "in_progress"],
    ];
    expect(all.map(([name, type]) => [name, type, stateOf({ name: name!, type: type! })])).toEqual(all);
  });

  it("go in portions, none too large", () => {
    expect(portions([..."abcde"], 2).map((p) => p.join(""))).toEqual(["ab", "cd", "e"]);
    expect(portions(["x".repeat(60), "y".repeat(60), "z"], 10, 100).map((p) => p.length)).toEqual([1, 2]);
    expect(portions([])).toEqual([]);
  });

  it("are compared with what is here", () => {
    const c = convert(team([issue(1, { labels: { nodes: [{ name: "Bug" }] } }), issue(2), issue(3)]), none);
    const here = {
      key: "HAR-1",
      title: "Issue 1",
      state: "todo",
      priority: 0,
      labels: ["bug"],
      comments: 0,
      milestone: null,
      parent: null,
      decision_since: null,
      pulls: [],
    };
    const r = {
      issues: [here, { ...here, key: "HAR-2", title: "Other", labels: [], comments: 2 }],
      counts: {},
      more: false,
    } as unknown as IssueListResponse;
    const told = { kept: [], moved: [], taken: [], elsewhere: [] };
    expect(differences(c, "HAR", { ...told, taken: ["HAR-3"] }, r)).toEqual([
      'HAR-2: the title is "Other", not "Issue 2"',
      "HAR-2: the number of comments is 2, not 0",
    ]);
    expect(differences(c, "HAR", told, r)).toContain("HAR-3 is not there");
    expect(differences(c, "HAR", told, { ...r, more: true })).toContain("Only the first 2 were compared.");
    // What GitHub has told here is newer, and no difference: how an issue stands, and more pull requests.
    const done = { ...here, state: "done", decision_since: null, pulls: [{ url: "x" }, { url: "y" }] };
    const after = { ...r, issues: [done] } as unknown as IssueListResponse;
    const others = { ...told, kept: ["HAR-2"], elsewhere: [{ key: "HAR-3", here: "OLD-3" }] };
    expect(differences(c, "HAR", { ...others, moved: ["HAR-1"] }, after)).toEqual([]);
    expect(differences(c, "HAR", others, after)).toContain('HAR-1: the state is "done", not "todo"');
  });

  it("tell which files Linear keeps", () => {
    expect([
      ...filesOf(
        team(
          [
            issue(4, {
              description: `![a](${UPLOAD}) \`${UPLOAD}/code\``,
              comments: { nodes: [comment("c", `${UPLOAD}/2.`, 3, { quotedText: `${UPLOAD}/3` })] },
            }),
          ],
          { projects: [project("p1", { content: `![](${UPLOAD}/4)` })] },
        ),
      ),
    ]).toEqual([UPLOAD, `${UPLOAD}/3`, `${UPLOAD}/2`, `${UPLOAD}/4`]);
  });
});

describe("the move from Linear", () => {
  const real = globalThis.fetch;
  let sent: { path: string; body: Record<string, unknown> }[];
  let keys: { to: string; key: string | null }[];
  let issues: LinearIssue[];
  /** Keys that the site says another issue has. */
  let took: string[];
  /** What else it says of the issues that it is sent. */
  let told: Partial<IssueImportReport>;
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

  beforeEach(() => {
    useProfile(pairedHome("site.example"));
    process.env["ARTIFACT_PROJECT"] = "Deck";
    process.env["LINEAR_API_KEY"] = "lin_secret";
    sent = [];
    keys = [];
    issues = [
      issue(1, {
        description: `![a](${UPLOAD}) [v](${UPLOAD}/video)`,
        project: { id: "p1" },
        labels: { nodes: [{ name: "Ask" }] },
      }),
      issue(2, {
        comments: { nodes: [comment("c1", "One", 3)], pageInfo: { hasNextPage: true, endCursor: "more" } },
        parent: other(1),
      }),
    ];
    took = [];
    told = {};
    let limited = 1;
    globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
      const url = new URL(input);
      const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      keys.push({ to: url.host, key: new Headers(init.headers).get("authorization") });
      if (url.host === "api.linear.app") {
        const { query, variables } = JSON.parse(init.body as string) as {
          query: string;
          variables: Record<string, string | null>;
        };
        if (limited-- > 0)
          return answer({ errors: [{ message: "Slow down", extensions: { code: "RATELIMITED" } }] }, 400);
        if (query.includes("teams(")) return answer({ data: { teams: { nodes: [{ id: "t1", key: "HAR" }] } } });
        if (query.includes("projects(")) return answer({ data: { team: { projects: { nodes: [project("p1")] } } } });
        if (query.includes("history("))
          return answer({
            data: {
              issue: {
                history: {
                  nodes: [
                    { createdAt: at(7), addedLabels: [{ name: "Ask" }] },
                    { createdAt: at(5), addedLabels: null },
                  ],
                },
              },
            },
          });
        if (query.includes("issue(id: $id) { comments("))
          return answer({
            data: {
              issue: {
                comments: { nodes: [comment("c2", "Two", 4)], pageInfo: { hasNextPage: false, endCursor: null } },
              },
            },
          });
        return answer({
          data: {
            issues: variables["after"]
              ? { nodes: [issues[1]], pageInfo: { hasNextPage: false } }
              : { nodes: [issues[0]], pageInfo: { hasNextPage: true, endCursor: "next" } },
          },
        });
      }
      if (url.host === "uploads.linear.app") return new Response(PNG);
      const path = url.pathname.replace("/api/v1", "") + url.search;
      const body =
        init.body && new Headers(init.headers).get("content-type") === "application/json"
          ? (JSON.parse(new TextDecoder().decode(init.body as Uint8Array)) as Record<string, unknown>)
          : {};
      sent.push({ path, body });
      if (path === "/blobs/check") return answer({ missing: body["hashes"] });
      if (path === "/issues/files")
        return (body["name"] as string).includes("video")
          ? answer({ error: { code: "bad_picture", message: "No picture" } }, 400)
          : answer({ path: "/issues/files/a.png" }, 201);
      if (path.startsWith("/issues/import"))
        return issueImportSchema.safeParse(body).success
          ? answer({
              issues: 0,
              comments: 0,
              milestones: 0,
              links: 0,
              kept: [],
              taken: body["issues"] ? took : [],
              ...(body["issues"] ? told : {}),
            } satisfies IssueImportReport)
          : answer({ error: { message: "refused" } }, 400);
      if (path.startsWith("/issues?")) {
        const all = sent.flatMap((s) => (s.body as Partial<IssueImport>).issues ?? []);
        return answer({
          more: false,
          issues: all
            .filter((i) => !took.includes(`HAR-${i.number}`))
            .map((i) => ({
              key: `HAR-${i.number}`,
              title: i.title,
              state: i.state,
              priority: i.priority,
              labels: i.labels,
              comments: i.comments.length,
              milestone: i.milestone ? "Project p1" : null,
              parent: i.number === 2 ? "HAR-1" : null,
              decision_since: i.decision_at,
              pulls: [],
            })),
        });
      }
      return answer({});
    }) as typeof fetch;
    // It waits before it asks Linear again; here it does not have to.
    mock.method(globalThis, "setTimeout", (then: () => void) => {
      queueMicrotask(then);
      return 0;
    });
  });

  afterEach(() => {
    globalThis.fetch = real;
    mock.restoreAll();
    delete process.env["ARTIFACT_PROJECT"];
    delete process.env["LINEAR_API_KEY"];
  });

  it("brings everything over, and compares it", async () => {
    const r = await importLinear({ team: "har", waitingLabel: "Ask" });
    expect(r).toMatchObject({
      project: "Deck",
      key: "HAR",
      issues: 2,
      comments: 2,
      milestones: 1,
      links: 1,
      pictures: 1,
      waiting: 1,
      states: { todo: 2 },
      kept: [],
      taken: [],
      differs: [],
      left: [`HAR-1 still leads to ${UPLOAD}/video`],
    });
    const imports = sent.filter((s) => s.path === "/issues/import").map((s) => s.body as Partial<IssueImport>);
    expect(imports.map((b) => Object.keys(b).filter((k) => !["project", "key", "from"].includes(k)))).toEqual([
      ["highest", "milestones"],
      ["milestones"],
      ["issues"],
      ["relations"],
    ]);
    expect([imports[0]!.highest, imports[3]!.relations]).toEqual([
      2,
      { parents: [{ child: "id-2", parent: "id-1" }], links: [] },
    ]);
    expect(imports[2]!.issues!.map((i) => [i.body, i.decision_at, i.labels, i.comments.map((c) => c.body)])).toEqual([
      [`![a](/issues/files/a.png) [v](${UPLOAD}/video)`, at(7), [], []],
      ["", null, [], ["One", "Two"]],
    ]);
    // Linear's key goes to Linear, and nowhere else.
    expect(new Set(keys.filter((k) => k.key?.includes("lin_secret")).map((k) => k.to))).toEqual(
      new Set(["api.linear.app", "uploads.linear.app"]),
    );
    expect(keys.filter((k) => k.to === "site.example").every((k) => k.key && !k.key.includes("lin_secret"))).toBe(true);
    expect(formatLinear(r)).toMatch(
      /^Brought over: 2 issues \(2 Todo\) with 2 comments.*\nWhat does not come along:\n.*\nCompared with Linear: every issue is here/s,
    );
  });

  it("tells which issues did not come because their key is taken", async () => {
    took = ["HAR-2"];
    const r = await importLinear({ team: "HAR" });
    expect(r).toMatchObject({ taken: ["HAR-2"], differs: [] });
    expect(formatLinear(r)).toContain("Not brought, because another issue has their key here: HAR-2");
  });

  it("tells what stays here as it is, and what is here under another key", async () => {
    told = { moved: ["HAR-1"], elsewhere: [{ key: "HAR-2", here: "OPS-7" }] };
    const r = await importLinear({ team: "HAR" });
    expect(r).toMatchObject({ ...told, differs: [] });
    expect(formatLinear(r)).toContain(
      "Moved here by pull requests, so they stay in the state that they have: HAR-1\n" +
        "Not brought, because they are in another project here: HAR-2 is OPS-7\n",
    );
    expect(importIssues.failed!(r)).toBe(true);
    // One with another number in the same project is brought up to date where it is.
    const renumbered = { ...r, elsewhere: [{ key: "HAR-2", here: "HAR-9" }] };
    expect(formatLinear(renumbered)).toContain("Here under another number, which they keep: HAR-2 is HAR-9\n");
    expect(importIssues.failed!(renumbered)).toBe(false);
  });

  it("sends nothing in a dry run", async () => {
    const r = await importLinear({ team: "HAR", dryRun: true });
    expect(sent).toEqual([]);
    expect(r).toMatchObject({ dry_run: true, issues: 2, pictures: 2, left: [], differs: [] });
    expect(formatLinear(r)).toMatch(/^There are: 2 issues .*Nothing was sent\. Without --dry-run it is\.$/s);
  });

  it("says what is wrong before it sends anything", async () => {
    await expect(importLinear({ team: "OPS" })).rejects.toThrow("Linear has no team OPS; there is: HAR.");
    await expect(importLinear({ team: "HAR", waitingLabel: "Nope" })).rejects.toThrow('No issue has the label "Nope".');
    expect(sent).toEqual([]);
  });
});
