/** What the pull requests of an issue change, as the owner looks at it on the issue and where they receive it. */
import { beforeAll, beforeEach, describe, expect, it } from "@codesk/testing";
import { passagesOf } from "../src/issues/diffs.ts";
import { maySecret } from "../src/issues/may-secret.ts";
import { asked, type FileThere, github, standInForGitHub, there } from "./support/github.ts";
import { sessionCookie } from "./support/helpers.ts";
import {
  begin,
  guest,
  hiddenIn,
  issue,
  json,
  linkTo,
  owner,
  partOf,
  read,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env, kept } from "./support/runtime.ts";

const JA = { "accept-language": "ja" };
const TOKEN = "a-token-that-only-reads";
const HEAD = "4f1c2d3".padEnd(40, "0");
const PATCH = `@@ -10,4 +10,5 @@ export function light(
 a line that stays
-  the old lamp
+  the new lamp
+  <b>and another</b>
 the end`;

standInForGitHub();
beforeAll(async () => {
  await begin();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
});
beforeEach(() => {
  env.GITHUB_READ_TOKEN = TOKEN;
  asked.length = 0;
  delete github.says;
  kept.clear();
});

let n = 100;
/** An issue with a pull request on GitHub that changes these files. */
async function made(files: FileThere[], { title = "Light the buoys", tells = {}, state = "in_review" } = {}) {
  const key = await issue("Harbor", title, { state });
  const number = await pullFor(key, files, tells);
  return { key, number, at: `/issues/${key}`, diff: `/issues/${key}?diff=app-${number}` };
}
async function pullFor(key: string, files: FileThere[], tells: object = {}): Promise<number> {
  const number = ++n;
  there.set(`o/app/pulls/${number}`, { head: HEAD, files });
  const pull = {
    url: `https://github.com/o/app/pull/${number}`,
    title: `${key}: the lamps`,
    branch: "work",
    state: "open",
  };
  await json("POST", "/api/v1/issues/pulls", { pulls: [{ ...pull, ...tells }] });
  return number;
}
const centre = (html: string): string => read(html, "centre");
const isOnSite = async (path: string, who = owner, headers = {}) => (await see(path, who, headers)).html;
/** The files that stand there: in brackets those whose lines do. */
const filesIn = (html: string): string[] =>
  [...html.matchAll(/<(details|div) class="file"[\s\S]*?<b>(.*?)<\/b>/g)].map(([, tag, name]) =>
    tag === "details" ? `[${name}]` : name!,
  );

describe("the way there", () => {
  it("says how much a pull request changes, as the webhook or the command has told", async () => {
    const { key, at, number } = await made(
      [
        { filename: "a.ts", additions: 12 },
        { filename: "b.ts", deletions: 4 },
      ],
      { tells: { files: 2, additions: 12, deletions: 4 } },
    );
    for (const path of [at, `/p/Harbor/review?issue=${key}`]) {
      const html = await isOnSite(path);
      const to = linkTo(html, "2 files +12 −4");
      expect(to, path).toBe(`${path}${path.includes("?") ? "&" : "?"}diff=app-${number}`);
      expect(wordsOf(partOf(await isOnSite(path, owner, JA), 'class="btn to-diff"'))).toMatch(/^2ファイル \+12 −4/);
    }
    expect(linkTo(await isOnSite(`/p/Harbor/issues?open=${key}`), "2 files"), "beside a list").toBe(
      `${at}?diff=app-${number}`,
    );
  });

  it("is there before that is known, and knows it once somebody has looked", async () => {
    const { at, diff } = await made([{ filename: "src/lamp.ts", patch: PATCH }]);
    expect(linkTo(await isOnSite(at), "Changes")).toBe(diff);
    await see(diff);
    expect(linkTo(await isOnSite(at), "1 file +2 −1")).toBe(diff);
  });

  it("forgets how much it was when something else is pushed, and nobody says how much that is", async () => {
    const tells = { files: 2, additions: 12, deletions: 4, head: "a".repeat(40) };
    const { key, number } = await made([], { tells });
    const tell = async (more: object) => {
      const pull = { url: `https://github.com/o/app/pull/${number}`, title: key, branch: "work", state: "open" };
      await json("POST", "/api/v1/issues/pulls", { pulls: [{ ...pull, ...more }] });
      const sql = "select files, additions, deletions from issue_refs where url = ?";
      return env.DB.prepare(sql).bind(pull.url).first();
    };
    const known = { files: 2, additions: 12, deletions: 4 };
    expect(await tell({ head: "a".repeat(40) })).toEqual(known);
    expect(await tell({}), "an older command, which does not tell the commit either").toEqual(known);
    expect(await tell({ head: "b".repeat(40) })).toEqual({ files: null, additions: null, deletions: null });
  });

  it("is read ahead once the issue is open, with the token that can only read, and is asked for once", async () => {
    const { at, diff, number } = await made([{ filename: "src/lamp.ts", patch: PATCH }]);
    await see(at);
    expect(asked.map(({ what }) => what).sort()).toEqual([
      `o/app/pulls/${number}`,
      `o/app/pulls/${number}/files?per_page=30&page=1`,
    ]);
    expect(new Set(asked.map(({ token }) => token))).toEqual(new Set([`Bearer ${TOKEN}`]));
    expect(centre(await isOnSite(diff))).toContain("the new lamp");
    expect(asked).toHaveLength(2);
  });

  it("does not read ahead what was given up, and not more than three", async () => {
    const { key, at } = await made([], { tells: { state: "closed" } });
    await see(at);
    expect(asked).toEqual([]);
    for (let i = 0; i < 4; i++) await pullFor(key, []);
    await see(at);
    expect(asked).toHaveLength(6);
  });

  it("is only for the owner who has signed in: nobody else sees that it is there, and nothing is asked for them", async () => {
    const { key, at, diff } = await made([{ filename: "src/lamp.ts", patch: PATCH }]);
    // The same person, by the link of a computer: they only look.
    const linked = await sessionCookie("root");
    await env.DB.prepare("update sessions set session_kind = 'device' where user_id = ?").bind(linked.userId).run();
    for (const who of [guest, linked])
      for (const path of [
        at,
        diff,
        `/p/Harbor/review?issue=${key}`,
        `/p/Harbor/review?issue=${key}&diff=${diff.split("=")[1]}`,
        `/p/Harbor/issues?open=${key}`,
      ]) {
        const { status, html } = await see(path, who);
        expect(status, path).toBe(200);
        expect(html).toContain("Light the buoys");
        expect(html, path).not.toMatch(/to-diff|diff=app|the new lamp/);
      }
    expect(asked).toEqual([]);
  });

  it("is not there for a pull request on another server, and none is asked about an address that only looks like one", async () => {
    const key = await issue("Harbor", "Elsewhere", {
      links: [{ url: "https://git.example.com/o/app/pull/1" }, { url: "https://github.com/o/../pull/1" }],
    });
    const html = await isOnSite(`/issues/${key}`);
    expect(html).toContain("git.example.com/o/app/pull/1");
    expect(html).not.toContain("to-diff");
    await see(`/issues/${key}?diff=app-1`);
    expect(asked).toEqual([]);
  });
});

describe("what stands there", () => {
  it("is each file with its lines, their numbers and their signs, and nothing in them is markup", async () => {
    const { key, diff, number } = await made([
      { filename: "src/lamp.ts", patch: PATCH },
      { filename: "docs/new.md", status: "added", patch: "@@ -0,0 +1 @@\n+Light.\n\\ No newline at end of file" },
      { filename: "src/b.ts", previous_filename: "src/a.ts", status: "renamed" },
      { filename: "pictures/lamp.png" },
    ]);
    const html = await isOnSite(diff);
    expect(html).toContain('<div class="at">export function light(</div><p data-n="10">a line that stays</p>');
    expect(html).toContain('<del data-n="11">  the old lamp</del><ins data-n="11">  the new lamp</ins>');
    expect(html).toContain('<ins data-n="12">  &lt;b&gt;and another&lt;/b&gt;</ins><p data-n="13">the end</p>');
    expect(filesIn(html)).toEqual(["[lamp.ts]", "[new.md]", "b.ts", "lamp.png"]);
    const words = centre(html);
    expect(words).toContain(`${key}: the lamps app#${number} Open 4 files +3 −1 4f1c2d3 On GitHub`);
    for (const says of [
      "was src/a.ts Moved",
      "Only its place is another one.",
      "no text in it to show",
      "No line break",
    ])
      expect(words).toContain(says);
    expect(linkTo(html, "On GitHub")).toBe(`https://github.com/o/app/pull/${number}/files`);
    const ja = centre(await isOnSite(diff, owner, JA));
    for (const says of ["未マージ", "4ファイル", "新規", "場所が変わっただけです。", "最後に改行なし"])
      expect(ja).toContain(says);
  });

  it("is not what may hold a secret: neither its lines nor a way to them", async () => {
    const { diff } = await made([
      { filename: "deploy/.env.production", patch: "@@ -1 +1 @@\n-KEY=old-secret\n+KEY=new-secret" },
      {
        filename: "deploy/notes.txt",
        previous_filename: "deploy/id_rsa",
        status: "renamed",
        patch: "@@ -1 +1 @@\n-old-secret\n+x",
      },
      { filename: ".env.example", patch: "@@ -1 +1 @@\n-KEY=\n+KEY=here" },
    ]);
    for (const path of [diff, `${diff}&file=deploy/.env.production`, `${diff}&file=deploy/notes.txt`]) {
      const html = await isOnSite(path);
      expect(html).not.toContain("old-secret");
      expect(html).not.toContain("new-secret");
      expect(centre(html)).toContain("It may hold a secret, so it is not shown.");
    }
    expect(centre(await isOnSite(diff))).toContain("KEY=here");
  });

  it("leaves folded what nobody reads, what is long and what is gone; each opens by itself", async () => {
    const long = `@@ -0,0 +1,500 @@\n${Array.from({ length: 500 }, (_, i) => `+line ${i + 1}`).join("\n")}`;
    const { diff } = await made([
      { filename: "pnpm-lock.yaml", patch: "@@ -1 +1 @@\n-a\n+locked" },
      { filename: "src/long.ts", patch: long },
      { filename: "src/gone.ts", status: "removed", patch: "@@ -1 +0,0 @@\n-it was here" },
      { filename: "src/lamp.ts", patch: PATCH },
      { filename: "src/too-long.ts", additions: 9000, deletions: 1 },
    ]);
    const html = await isOnSite(diff);
    expect(filesIn(html)).toEqual(["pnpm-lock.yaml", "long.ts", "gone.ts", "[lamp.ts]", "too-long.ts"]);
    expect(html).not.toMatch(/locked|line 7<|it was here/);
    expect(centre(html)).toContain("so long that GitHub leaves it out");
    const way = linkTo(html, "Show 500 lines")!;
    expect(way).toBe(`${diff}&file=src%2Flong.ts`);
    const alone = await isOnSite(decodeURIComponent(way));
    expect(filesIn(alone)).toEqual(["[long.ts]"]);
    expect(alone).toContain('<ins data-n="500">line 500</ins>');
    expect(linkTo(alone, "All files")).toBe(diff);
    expect(asked, "GitHub has said all of it already").toHaveLength(2);
  });

  it("has room for so many lines, and the files after that are folded", async () => {
    const some = (name: string) => ({
      filename: name,
      patch: `@@ -0,0 +1,390 @@\n${"+x\n".repeat(390).trimEnd()}`,
    });
    const { diff } = await made(["a", "b", "c", "d", "e"].map(some));
    expect(filesIn(await isOnSite(diff))).toEqual(["[a]", "[b]", "c", "d", "e"]);
    const { diff: one } = await made([
      { ...some("long"), patch: `@@ -0,0 +1,900 @@\n${"+x\n".repeat(900).trimEnd()}` },
    ]);
    expect(filesIn(await isOnSite(one)), "all that it changes").toEqual(["[long]"]);
  });

  it("comes thirty files at a time", async () => {
    const files = Array.from({ length: 65 }, (_, i) => ({ filename: `f${i + 1}`, patch: PATCH }));
    const { diff } = await made(files);
    const first = await isOnSite(diff);
    expect(filesIn(first)).toHaveLength(30);
    expect(centre(first)).toContain("1–30 of 65");
    expect(linkTo(first, "The files before")).toBeUndefined();
    const second = await isOnSite(linkTo(first, "The next files")!);
    expect(filesIn(second)[0]).toBe("[f31]");
    expect(linkTo(second, "The files before")).toBe(diff);
    const third = await isOnSite(linkTo(second, "The next files")!);
    expect(centre(third)).toContain("61–65 of 65");
    expect(linkTo(third, "The next files")).toBeUndefined();
    expect(linkTo(third, "The files before")).toBe(`${diff}&page=2`);
    for (const odd of ["0", "-1", "x", "1e9"]) expect((await see(`${diff}&page=${odd}`)).status, odd).toBe(200);
  });

  it("goes from one pull request of the issue to the others, and never mixes them", async () => {
    const { key, diff, number } = await made([{ filename: "one.ts", patch: PATCH }]);
    expect(await isOnSite(diff)).not.toContain('class="seg"');
    const other = await pullFor(key, [{ filename: "two.ts", patch: PATCH }]);
    const html = await isOnSite(`${diff}&page=1`);
    expect(wordsOf(partOf(html, 'class="seg"').split("</nav>")[0]!)).toBe(`#${number} #${other}`);
    expect(filesIn(html)).toEqual(["[one.ts]"]);
    const to = linkTo(html, `#${other}`)!;
    expect(to).toBe(`/issues/${key}?diff=app-${other}`);
    expect(filesIn(await isOnSite(to))).toEqual(["[two.ts]"]);
  });
});

describe("where it is received", () => {
  it("has the two buttons below the changes, and the way back to the report", async () => {
    const { key, number } = await made([{ filename: "src/lamp.ts", patch: PATCH }]);
    const at = `/p/Harbor/review?issue=${key}`;
    const html = await isOnSite(`${at}&diff=app-${number}`);
    expect(centre(html)).toContain("the new lamp");
    expect(linkTo(html, "Back to the report")).toBe(at);
    expect(partOf(html, 'class="decide"')).toContain(`action="/issues/${key}/return"`);
    const { to } = await send(`/issues/${key}/accept`, hiddenIn(html, `/issues/${key}/accept`));
    expect(to, "the next one begins with its report").not.toMatch(/diff=/);
    expect((await see(to)).status).toBe(200);
  });
});

describe("why there is nothing to show", () => {
  const limited = { status: 403, headers: { "x-ratelimit-remaining": "0" } };
  for (const [why, says, en, ja] of [
    ["the token is not there", undefined, "no token yet", "まだありません"],
    ["the token is over", () => new Response("{}", { status: 401 }), "needs a new one", "切れています"],
    ["the token does not open it", () => new Response("{}", { status: 404 }), "does not open this", "読めません"],
    ["it was asked too often", () => new Response("{}", limited), "asked too often", "多すぎました"],
    ["GitHub is broken", () => new Response("no", { status: 502 }), "does not answer", "返事がありません"],
    [
      "GitHub cannot be reached",
      () => Promise.reject(new TypeError("fetch failed")),
      "does not answer",
      "返事がありません",
    ],
  ] as const)
    it(`is said, with the way to GitHub, when ${why}`, async () => {
      const { key, diff, number } = await made([{ filename: "src/lamp.ts", patch: PATCH }]);
      if (says) github.says = says;
      else delete env.GITHUB_READ_TOKEN;
      const html = await isOnSite(diff);
      expect(centre(html)).toContain(en);
      expect(centre(await isOnSite(diff, owner, JA))).toContain(ja);
      expect(linkTo(html, "On GitHub")).toBe(`https://github.com/o/app/pull/${number}/files`);
      expect(html).not.toContain(TOKEN);
      const review = await isOnSite(`/p/Harbor/review?issue=${key}&diff=app-${number}`);
      expect(review, "they can decide all the same").toContain(`action="/issues/${key}/accept"`);
      // The issue itself is as it always is, though nothing could be read ahead.
      expect((await see(`/issues/${key}`)).status).toBe(200);
    });

  it("is asked anew the next time: what went wrong is not kept", async () => {
    const { diff } = await made([{ filename: "src/lamp.ts", patch: PATCH }]);
    github.says = () => new Response("no", { status: 502 });
    await see(diff);
    delete github.says;
    expect(centre(await isOnSite(diff))).toContain("the new lamp");
  });
});

describe("a patch", () => {
  it("is taken apart into passages with the numbers of their lines", () => {
    expect(
      passagesOf("@@ -3 +3,2 @@\n-a\n+b\n+c\n\\ No newline at end of file\n@@ -9,2 +10 @@ class X\n--- d\n e"),
    ).toEqual([
      {
        in: "",
        endsBare: true,
        lines: [
          { is: "goes", n: 3, text: "a" },
          { is: "comes", n: 3, text: "b" },
          { is: "comes", n: 4, text: "c" },
        ],
      },
      {
        in: "class X",
        endsBare: false,
        lines: [
          { is: "goes", n: 9, text: "-- d" },
          { is: "stays", n: 10, text: "e" },
        ],
      },
    ]);
  });

  it("is not shown of files that may hold a secret, by their names", () => {
    for (const path of [
      "a/.env",
      ".env.local",
      "x/server.pem",
      "id_ed25519.pub",
      "secrets.yaml",
      ".npmrc",
      "credentials/a.ts",
    ])
      expect(maySecret(path), path).toBe(true);
    for (const path of ["src/env.ts", ".env.example", "docs/secrets.md", "src/secrets/store.ts", "key.ts"])
      expect(maySecret(path), path).toBe(false);
  });
});
