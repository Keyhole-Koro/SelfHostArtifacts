import type { IssueDetail, IssueListResponse, IssueQuestion, IssueSummary } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { sha256Hex } from "../src/core/encoding.ts";
import { loadConfig } from "../src/core/env.ts";
import { cleanup } from "../src/cron.ts";
import {
  createDevice,
  createTestUser,
  ORIGIN,
  publish,
  signedFetch,
  signedJson,
  type TestDevice,
} from "./support/helpers.ts";
import { overtakenBy } from "./support/overtaken.ts";
import { env } from "./support/runtime.ts";

let device: TestDevice;
let other: TestDevice;
const PROJECT = "Harbor";

beforeAll(async () => {
  device = await createDevice("laptop");
  other = await createDevice("desktop");
});

async function call(method: string, path: string, json?: unknown, by = device): Promise<{ status: number; body: any }> {
  const res =
    json === undefined
      ? await signedFetch(by, method, `/api/v1/issues${path}`)
      : await signedJson(by, method, `/api/v1/issues${path}`, json);
  return { status: res.status, body: await res.json() };
}
/** Creates an issue in Harbor (key HAR) and returns it. */
async function make(title: string, more: object = {}): Promise<IssueSummary> {
  const { status, body } = await call("POST", "", { project: PROJECT, key: "HAR", title, ...more });
  if (status !== 201) throw new Error(JSON.stringify(body));
  return body.issue;
}
const read = async (key: string): Promise<IssueDetail> => (await call("GET", `/${key}`)).body;
const list = async (query = ""): Promise<IssueListResponse> => (await call("GET", encodeURI(`?${query}`))).body;
const keys = (r: { issues: IssueSummary[] }) => r.issues.map((i) => i.key);
const events = async (key: string) => {
  const [k, n] = key.split("-");
  const { results } = await env.DB.prepare(
    "select e.kind, e.detail, e.actor_name from issue_events e join issues i on i.id = e.issue_id join issue_trackers t on t.project = i.project where t.key = ? and i.number = ? order by e.at, e.rowid",
  )
    .bind(k!, Number(n))
    .all<{ kind: string; detail: string | null; actor_name: string }>();
  return results.map((e) => ({ kind: e.kind, by: e.actor_name, ...(e.detail ? JSON.parse(e.detail) : {}) }));
};

describe("a project's issues", () => {
  it("start with a key, which guards against a project's misspelt name", async () => {
    const no = await call("POST", "", { project: "Harbor", title: "First" });
    expect(no).toMatchObject({ status: 400, body: { error: { code: "no_tracker" } } });
    expect(no.body.error.message).toContain("name a key");
    const goal = await call("POST", "/milestones", { project: "Harbor", name: "Launch" });
    expect(goal.body.error.message).toContain("The first one starts them: make it with a key");
    const first = await make("First");
    expect(first).toMatchObject({
      key: "HAR-1",
      url: `${ORIGIN}/issues/HAR-1`,
      project: "Harbor",
      state: "todo",
      priority: 0,
      comments: 0,
    });
    // The name's case does not matter from then on, and the numbers go on.
    expect((await call("POST", "", { project: "harbor", title: "Second" })).body.issue).toMatchObject({
      key: "HAR-2",
      project: "Harbor",
    });
    expect((await call("POST", "", { project: "Harbor", key: "ABC", title: "x" })).status).toBe(409);
    expect((await call("POST", "/trackers", { project: "Another", key: "har" })).body.error.message).toContain(
      "is the key of the project Harbor",
    );
    expect((await call("POST", "/trackers", { project: "Another", key: "ano" })).body).toEqual({
      project: "Another",
      key: "ANO",
    });
  });

  it("do not start with one that is refused: its key stays free", async () => {
    const first = (project: string, key: string, more: object = {}) =>
      call("POST", "", { project, key, title: "First", ...more });
    expect((await first("Boat", "BOA", { milestone: "Nowhere" })).body.error.code).toBe("no_milestone");
    expect((await first("Boathouse", "BOA")).body.issue.key).toBe("BOA-1");
    expect((await first("Boat", "BOT")).body.issue.key).toBe("BOT-1");
  });

  it("have their numbers to themselves, also when many come at once", async () => {
    const made = await Promise.all(Array.from({ length: 8 }, (_, i) => make(`At once ${i}`)));
    expect(new Set(made.map((m) => m.key)).size).toBe(8);
  });

  it("answer to a key in any case, and tell what there is when there is none", async () => {
    expect((await call("GET", "/har-1")).body.title).toBe("First");
    expect((await call("GET", "/HAR-9999")).body.error.message).toContain("There is no issue HAR-9999");
    expect((await call("GET", "/NOPE-1")).body.error.message).toContain("HAR (Harbor)");
    expect((await call("GET", "/what")).status).toBe(400);
  });
});

describe("an issue", () => {
  it("is written with all that belongs to it", async () => {
    await call("POST", "/milestones", { project: PROJECT, name: "Launch", due: "2027-01-31" });
    const parent = await make("Payments");
    const before = await make("Get the contract");
    const { body: page } = await publish(device, { "index.html": "<p>plan</p>" }, { title: "Payment plan" });
    const it_ = await make("Card payments", {
      body: `Why: see ${page.url}\n\n- [x] Read\n- [ ] Write`,
      state: "In Progress",
      priority: "high",
      labels: ["Bug", "監視・運用", "bug"],
      parent: parent.key,
      milestone: "launch",
      branch: "claude/cards",
      blocked_by: [before.key],
      links: [
        { url: "https://github.com/o/app/pull/3/files" },
        { url: "https://docs.example.com/x", title: "The docs" },
      ],
    });
    expect(it_).toMatchObject({
      state: "in_progress",
      priority: 2,
      labels: ["Bug", "監視・運用"],
      parent: parent.key,
      milestone: "Launch",
      branch: "claude/cards",
      blocked_by: [before.key],
      boxes: { done: 1, total: 2 },
    });
    expect(it_.pulls).toEqual([{ url: "https://github.com/o/app/pull/3", title: null, state: null, closes: false }]);
    const full = await read(it_.key);
    expect(full).toMatchObject({
      author: "laptop",
      by_agent: true,
      parent_issue: { key: parent.key, title: "Payments" },
      blocked_by_list: [{ key: before.key }],
    });
    expect(full.started_at).not.toBeNull();
    expect(full.links).toEqual(
      expect.arrayContaining([
        { url: page.url, title: "Payment plan", kind: "page" },
        { url: "https://docs.example.com/x", title: "The docs", kind: "link" },
      ]),
    );
    expect((await read(parent.key)).parts).toEqual({ done: 0, total: 1 });
    expect((await read(before.key)).blocks.map((b) => b.key)).toEqual([it_.key]);
    // What blocks it stops blocking once it is done.
    await call("PATCH", `/${before.key}`, { state: "done" });
    expect((await read(it_.key)).blocked_by).toEqual([]);
  });

  it("keeps a history, and what a description said before", async () => {
    const i = await make("History", { body: "old text" });
    await call("PATCH", `/${i.key}`, {
      title: "Its history",
      body: "new text",
      state: "in review",
      labels: ["Docs"],
      priority: 1,
    });
    await call("PATCH", `/${i.key}`, { body: "newer text" });
    await call("PATCH", `/${i.key}`, { body: "by another" }, other);
    const all = await events(i.key);
    expect(all.map((e) => e.kind)).toEqual(["created", "body", "title", "priority", "state", "labels", "body", "body"]);
    expect(all[1]).toEqual({ kind: "body", by: "laptop", was: "old text" });
    expect(all[4]).toMatchObject({ from: "todo", to: "in_review" });
    expect(all[7]).toEqual({ kind: "body", by: "desktop", was: "newer text" });
    // Several agents work on one computer, so each rewrite is a line of its own, with what the other one wrote.
    const j = await make("Sitting", { body: "one" });
    await call("PATCH", `/${j.key}`, { body: "two" });
    await call("PATCH", `/${j.key}`, { body: "three" });
    expect((await events(j.key)).filter((e) => e.kind === "body").map((e) => e.was)).toEqual(["one", "two"]);
  });

  it("loses nothing of what changes in the same moment", async () => {
    const lines = Array.from({ length: 6 }, (_, k) => `line ${k}`);
    const i = await make("Many hands", { body: lines.join("\n\n") });
    const base = lines.join("\n\n");
    const all = await Promise.all(
      lines.map((l, k) =>
        call("PATCH", `/${i.key}`, { base, body: base.replace(l, `${l} by ${k}`) }, k % 2 ? other : device),
      ),
    );
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect((await read(i.key)).body).toBe(lines.map((l, k) => `${l} by ${k}`).join("\n\n"));
    const boxes = await make("Boxes", { body: lines.map((l) => `- [ ] ${l}`).join("\n") });
    await Promise.all(lines.map((l) => call("PATCH", `/${boxes.key}`, { check: [l] })));
    expect((await read(boxes.key)).boxes).toEqual({ done: 6, total: 6 });
    expect((await events(boxes.key)).filter((e) => e.kind === "boxes").map((e) => e.of[0])).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("reads a text with the line ends of Windows as any other", async () => {
    const i = await make("From Windows", { body: "- [ ] one\r\n- [x] two\r\n" });
    expect(i.boxes).toEqual({ done: 1, total: 2 });
    expect((await read(i.key)).body).toBe("- [ ] one\n- [x] two\n");
  });

  it("merges two changes of a description, and refuses those that clash", async () => {
    const i = await make("Merge", { body: "a\nb\nc\nd" });
    await call("PATCH", `/${i.key}`, { body: "A\nb\nc\nd" }, other);
    const ok = await call("PATCH", `/${i.key}`, { base: "a\nb\nc\nd", body: "a\nb\nc\nD" });
    expect(ok.body.notes[0]).toContain("both changes are in it");
    expect((await read(i.key)).body).toBe("A\nb\nc\nD");
    const no = await call("PATCH", `/${i.key}`, { base: "a\nb\nc\nd", body: "x\nb\nc\nd" });
    expect(no).toMatchObject({ status: 409, body: { error: { code: "body_conflict" } } });
    expect((await read(i.key)).body).toBe("A\nb\nc\nD");
  });

  it("ticks task boxes by their text", async () => {
    const i = await make("Boxes", { body: "- [ ] Write the *tests*\n- [ ] Ship" });
    const r = await call("PATCH", `/${i.key}`, { check: ["write the tests"] });
    expect(r.body.issue.boxes).toEqual({ done: 1, total: 2 });
    expect((await call("PATCH", `/${i.key}`, { check: ["nothing"] })).body.error.message).toContain(
      'no task box says "nothing"; there are: Write the *tests* / Ship',
    );
    expect((await read(i.key)).body).toBe("- [x] Write the *tests*\n- [ ] Ship");
    expect((await events(i.key)).at(-1)).toEqual({
      kind: "boxes",
      by: "laptop",
      done: ["write the tests"],
      cleared: [],
      of: [1, 2],
    });
  });

  it("takes no label more than it may have, and drops none for it", async () => {
    const labels = Array.from({ length: 20 }, (_, n) => `Label ${n}`);
    const i = await make("Labeled", { labels });
    expect(await call("PATCH", `/${i.key}`, { add_labels: ["One more"] })).toEqual({
      status: 400,
      body: { error: { code: "too_many_labels", message: "An issue has at most 20 labels." } },
    });
    expect((await read(i.key)).labels.sort()).toEqual([...labels].sort());
    const swapped = await call("PATCH", `/${i.key}`, { add_labels: ["One more"], remove_labels: ["Label 0"] });
    expect(swapped.body.issue.labels).toContain("One more");
  });

  it("is not taken from who works on it", async () => {
    const i = await make("Mine");
    expect((await call("PATCH", `/${i.key}`, { state: "in_progress", branch: "a" })).status).toBe(200);
    const no = await call("PATCH", `/${i.key}`, { state: "in_progress", branch: "b" }, other);
    expect(no.status).toBe(409);
    expect(no.body.error.message).toContain("already in progress on the branch a");
    expect((await call("PATCH", `/${i.key}`, { state: "in_progress", branch: "a" })).status).toBe(200);
    expect(
      (await call("PATCH", `/${i.key}`, { state: "in_progress", branch: "b", take: true }, other)).body.issue.branch,
    ).toBe("b");
    // Neither saying only that it is started, nor only another branch, takes it either.
    for (const change of [{ state: "in_progress" }, { branch: "c" }])
      expect((await call("PATCH", `/${i.key}`, change)).body.error.code).toBe("taken");
    // Of many who start it in the same moment, one does.
    const j = await make("Race");
    const all = await Promise.all(
      Array.from({ length: 6 }, (_, k) => call("PATCH", `/${j.key}`, { state: "in_progress", branch: `b${k}` })),
    );
    expect(all.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409, 409]);
  });

  it("is linked both ways, and refuses what makes no sense", async () => {
    const [a, b, c] = [await make("A"), await make("B"), await make("C")];
    await call("PATCH", `/${a.key}`, { blocks: [b.key], related: [c.key] });
    expect((await read(b.key)).blocked_by).toEqual([a.key]);
    expect((await read(c.key)).related.map((r) => r.key)).toEqual([a.key]);
    await call("PATCH", `/${b.key}`, { unlink: [a.key] });
    expect((await read(a.key)).blocks).toEqual([]);
    await call("PATCH", `/${b.key}`, { duplicate_of: a.key });
    expect(await read(b.key)).toMatchObject({ state: "canceled", duplicate_of: [{ key: a.key }] });
    expect((await read(a.key)).duplicates.map((d) => d.key)).toEqual([b.key]);
    await call("PATCH", `/${b.key}`, { parent: a.key });
    expect((await call("PATCH", `/${a.key}`, { parent: b.key })).body.error.code).toBe("bad_parent");
    expect((await call("PATCH", `/${a.key}`, { parent: a.key })).body.error.code).toBe("bad_parent");
    expect((await call("PATCH", `/${a.key}`, { blocks: [a.key] })).body.error.code).toBe("bad_link");
    expect((await call("PATCH", `/${a.key}`, { blocks: ["HAR-9999"] })).status).toBe(404);
    expect((await call("PATCH", `/${a.key}`, { milestone: "No such" })).body.error.message).toContain(
      'There are: "Launch"',
    );
    expect((await call("PATCH", `/${a.key}`, {})).body.error.message).toContain("nothing to change");
    expect((await call("PATCH", `/${a.key}`, { state: "someday" })).body.error.message).toContain(
      'there is no state "someday"',
    );
  });
});

describe("what the owner has to decide", () => {
  it("puts an issue on top until the owner decides", async () => {
    const i = await make("Which one?");
    const asked = await call("POST", `/${i.key}/comments`, { body: "A or B? I would take A.", ask: true });
    expect(asked.body.issue).toMatchObject({
      decision_since: expect.any(String),
      questions: [{ id: asked.body.id, body: "A or B? I would take A.", choices: [], author: "laptop" }],
    });
    const reply = { as_me: true, decides: true, reply_to: asked.body.id };
    expect(keys(await list("deciding=1"))).toEqual([i.key]);
    // An agent's comment does not decide, and neither does a person's that only says something.
    const root = await createTestUser("root", "Kim");
    await call("POST", `/${i.key}/comments`, { body: "More about A" });
    expect((await call("POST", `/${i.key}/comments`, { ...reply, body: "x" })).body.error.code).toBe("nobody");
    await env.DB.prepare("update devices set user_id = ? where id = ?").bind(root, device.id).run();
    await call("POST", `/${i.key}/comments`, { body: "Let me think", as_me: true });
    expect((await read(i.key)).decision_since).not.toBeNull();
    const answer = await call("POST", `/${i.key}/comments`, { ...reply, body: "A." });
    expect(answer.body.issue).toMatchObject({ decision_since: null, questions: [] });
    const { comment_list } = await read(i.key);
    expect(
      comment_list.map((c) => [c.author, c.by_agent, c.by_owner, c.via, c.asks, c.settled, c.answers, c.reply_to]),
    ).toEqual([
      ["laptop", true, false, null, true, true, false, null],
      ["laptop", true, false, null, false, false, false, null],
      ["Kim", false, true, "laptop", false, false, false, null],
      ["Kim", false, true, "laptop", false, false, true, asked.body.id],
    ]);
    expect((await call("POST", `/${i.key}/comments`, { ...reply, body: "B." })).body.error.code).toBe("settled");
    expect((await call("POST", `/${i.key}/comments`, { body: "B.", as_me: true, decides: true })).body.error.code).toBe(
      "nothing_asked",
    );
    // Who came through a computer is told apart in the log.
    expect(
      await env.DB.prepare("select actor_label from audit_events where action = 'issue.decide'").first("actor_label"),
    ).toBe("laptop");
    // A viewer's computer decides nothing.
    await env.DB.prepare("update devices set user_id = ? where id = ?")
      .bind(await createTestUser("viewer", "Lee"), other.id)
      .run();
    const again = await call("POST", `/${i.key}/comments`, { body: "Again?", ask: true });
    expect(
      (await call("POST", `/${i.key}/comments`, { ...reply, reply_to: again.body.id, body: "Yes." }, other)).body.error
        .code,
    ).toBe("not_owner");
    const { body } = await call("PATCH", `/${i.key}`, { decision: null });
    expect(body).toMatchObject({ issue: { decision_since: null }, notes: [`Settled: "Again?" (${again.body.id}).`] });
  });

  it("is answered one question at a time, each as it was read", async () => {
    const i = await make("Two at once", { decision: "Deploy now?", choices: ["Yes", "No"] });
    await call(
      "POST",
      `/${i.key}/comments`,
      { body: `Delete the old table?\n${"It is large. ".repeat(9)}`, ask: true, choices: ["Yes", "No"] },
      other,
    );
    const [deploy, drop] = (await read(i.key)).questions;
    const say = (body: string, more: object = {}) =>
      call("POST", `/${i.key}/comments`, { body, as_me: true, decides: true, ...more });
    // An answer to nothing in particular would be read as one to either.
    const which = (await say("Yes")).body.error;
    expect(which.code).toBe("which_question");
    const few = `Delete the old table? ${"It is large. ".repeat(4)}It is…`; // 80 letters, in one line
    expect(which.message).toContain(`"Deploy now?" (${deploy!.id}), "${few}" (${drop!.id})`);
    const one = await say("Yes", { reply_to: deploy!.id, as_of: deploy!.as_of });
    expect(one.body.issue).toMatchObject({ decision_since: drop!.asked_at, questions: [{ id: drop!.id }] });
    // The second is changed after it was read.
    await call("PATCH", `/${i.key}/comments/${drop!.id}`, { body: "Delete all tables?" }, other);
    expect((await say("Yes", { reply_to: drop!.id, as_of: drop!.as_of })).body.error.code).toBe("question_changed");
    const now = (await read(i.key)).questions[0]!;
    expect(now).toMatchObject({ id: drop!.id, body: "Delete all tables?" });
    expect((await say("No", { reply_to: now.id, as_of: now.as_of })).body.issue.decision_since).toBeNull();
    // What was decided stays as it was asked.
    expect(
      (await call("PATCH", `/${i.key}/comments/${drop!.id}`, { body: "Delete the old table?" }, other)).body.error.code,
    ).toBe("settled");
    expect((await read(i.key)).comment_list.filter((c) => c.answers).map((c) => [c.body, c.reply_to])).toEqual([
      ["Yes", deploy!.id],
      ["No", drop!.id],
    ]);
  });

  it("gets choices, or other ones, when whoever asked it corrects it", async () => {
    const i = await make("Typed", { decision: "Which berth?" });
    const [{ id, as_of }] = i.questions as [IssueQuestion];
    const edit = async (json: object, at = id) => (await call("PATCH", `/${i.key}/comments/${at}`, json)).body;
    const picks = { choices: ["Berth 2", "Berth 4"], recommended: "Berth 4" };
    const [asks] = (await edit({ body: "Which berth?", ...picks })).issue.questions;
    expect(asks).toMatchObject({ id, body: "Which berth?", ...picks });
    expect(asks.as_of, "an answer to what it was before does not count").not.toBe(as_of);
    const { body: said } = await call("POST", `/${i.key}/comments`, { body: "Berth 2 is shallow" });
    for (const more of [picks, { recommended: "Berth 4" }])
      expect((await edit({ body: "x", ...more }, said.id)).error.code).toBe("no_question");
  });

  it("keeps what a correction leaves out, and recommends one of the choices that it has", async () => {
    const picks = { choices: ["Berth 2", "Berth 4"], recommended: "Berth 4" };
    const i = await make("Moored", { decision: "Which berth?", ...picks });
    const send = async (edit: object) =>
      (await call("PATCH", `/${i.key}/comments/${i.questions[0]!.id}`, edit)).body as any;
    const asksThen = async (edit: object) => (await send(edit)).issue.questions[0];
    const refused = async (edit: object) => (await send(edit)).error.message;
    expect(await asksThen({ body: "Which one?" })).toMatchObject({ body: "Which one?", ...picks });
    const other = { body: "Which one?", ...picks, recommended: "Berth 2" };
    expect(await asksThen({ recommended: "Berth 2" })).toMatchObject(other);
    expect(await refused({ recommended: "Berth 3" })).toMatch(/The question has "Berth 2", "Berth 4"\.$/);
    expect(await asksThen({ choices: [] })).toMatchObject({ body: "Which one?", choices: [], recommended: null });
    expect(await refused({ recommended: "Berth 2" })).toMatch(/The question has none yet: send them with it\.$/);
    expect(await refused({})).toBe("there is nothing to change");
  });

  it("can be settled by an agent that was told elsewhere", async () => {
    const i = await make("Told", { decision: "One?" });
    const { body: two } = await call("POST", `/${i.key}/comments`, { body: "Two?", ask: true });
    const told = await call("POST", `/${i.key}/comments`, {
      body: "Kim said: two, yes.",
      settles: true,
      reply_to: two.id,
    });
    expect(told.body.issue.questions.map((q: any) => q.body)).toEqual(["One?"]);
    expect((await call("POST", `/${i.key}/comments`, { body: "And one.", settles: true })).body.issue).toMatchObject({
      decision_since: null,
      questions: [],
    });
    expect((await read(i.key)).comment_list.some((c) => c.answers)).toBe(false);
    expect((await call("POST", `/${i.key}/comments`, { body: "x", decides: true })).body.error.message).toContain(
      "Only the owner decides",
    );
  });

  it("is not asked of a closed issue, and closing ends the wait", async () => {
    const i = await make("Open question", { decision: "Now or later?" });
    expect(i.decision_since).not.toBeNull();
    expect((await call("PATCH", `/${i.key}`, { state: "done" })).body.issue.decision_since).toBeNull();
    expect((await call("POST", `/${i.key}/comments`, { body: "?", ask: true })).body.error.code).toBe("closed");
    expect((await call("PATCH", `/${i.key}`, { decision: "?" })).body.error.code).toBe("closed");
    // Open again, it waits for what nobody had answered.
    expect((await call("PATCH", `/${i.key}`, { state: "todo" })).body.issue).toMatchObject({
      state: "todo",
      decision_since: i.decision_since,
      questions: [{ body: "Now or later?" }],
    });
    // One that is set waiting as it is opened again waits from then on, also without any question.
    const quiet = await make("Without a question", { state: "done" });
    const { issue } = (await call("PATCH", `/${quiet.key}`, { state: "todo", waiting: true })).body;
    expect(issue).toMatchObject({ decision_since: issue.updated_at, questions: [] });
    await call("PATCH", `/${i.key}`, { state: "done" });
    expect(
      (await call("PATCH", `/${i.key}`, { decision: "Really?", state: "todo" })).body.issue.questions.map(
        (q: any) => q.body,
      ),
    ).toEqual(["Now or later?", "Really?"]);
  });
});

describe("comments", () => {
  it("answer one another, and are changed by who wrote them", async () => {
    const i = await make("Talk");
    const first = (await call("POST", `/${i.key}/comments`, { body: "One" })).body;
    expect(first.url).toBe(`${ORIGIN}/issues/${i.key}#c-${first.id}`);
    const second = (await call("POST", `/${i.key}/comments`, { body: "Two", reply_to: first.id })).body;
    const third = (await call("POST", `/${i.key}/comments`, { body: "Three", reply_to: second.id })).body;
    expect((await read(i.key)).comment_list.map((c) => c.reply_to)).toEqual([null, first.id, first.id]);
    expect((await call("PATCH", `/${i.key}/comments/${third.id}`, { body: "3" }, other)).status).toBe(403);
    await call("PATCH", `/${i.key}/comments/${third.id}`, { body: "3" });
    expect((await read(i.key)).comment_list[2]).toMatchObject({ body: "3" });
    expect((await call("POST", `/${i.key}/comments`, { body: "x", reply_to: "nope" })).status).toBe(404);
    expect((await call("POST", `/${i.key}/comments`, { body: "  " })).body.error.message).toContain(
      "the comment is empty",
    );
  });
});

describe("the list", () => {
  it("finds by state, label, milestone, parent and words", async () => {
    const parent = await make("Listing");
    const a = await make("決済の監視を足す", {
      labels: ["Watch"],
      priority: "urgent",
      milestone: "Launch",
      parent: parent.key,
    });
    const b = await make("Nothing special", { labels: ["Watch"], state: "backlog", body: "about 決済 too" });
    const c = await make("Third", { labels: ["Watch"], state: "done" });
    await call("POST", `/${b.key}/comments`, { body: "zebra crossing" });
    expect(keys(await list("label=watch"))).toEqual([a.key, b.key]);
    expect(keys(await list("label=watch&state=all"))).toEqual([a.key, b.key, c.key]);
    expect(await list("label=watch&state=done")).toMatchObject({
      issues: [{ key: c.key }],
      counts: { todo: 1, backlog: 1, done: 1, canceled: 0 },
    });
    expect(keys(await list("q=決済&label=Watch"))).toEqual([a.key, b.key]);
    expect(keys(await list("q=監視を"))).toEqual([a.key]);
    expect(keys(await list("q=Zebra"))).toEqual([b.key]);
    expect(keys(await list(`q=${c.key}&state=all`))).toEqual([c.key]);
    expect(keys(await list(`parent=${parent.key}`))).toEqual([a.key]);
    expect(keys(await list("milestone=launch&label=Watch"))).toEqual([a.key]);
    expect(keys(await list("milestone=none&label=Watch"))).toEqual([b.key]);
    expect(await list("label=Watch&limit=1")).toMatchObject({ more: true });
    for (const s of ["Open", "OPEN", "open"])
      expect(keys(await list(`label=Watch&state=${s}`)), s).toEqual([a.key, b.key]);
    expect(keys(await list("label=Watch&state=Closed"))).toEqual([c.key]);
    expect((await call("GET", "?state=someday")).status).toBe(400);
    expect(await list("label=Watch&state=all&limit=2.5")).toMatchObject({ issues: [{}, {}], more: true });
    expect(keys(await list("project=Nowhere"))).toEqual([]);
  });

  it("finds words that only look like a key or a number", async () => {
    const i = await make("Encoding", { body: "The file is UTF-8, and the server says 503." });
    for (const q of ["UTF-8", "utf-8", "503"]) expect(keys(await list(`q=${q}`)), q).toEqual([i.key]);
    expect(keys(await list(`q=${i.key.toLowerCase()}`))).toEqual([i.key]);
  });

  it("goes on when an issue has a very long talk", async () => {
    const i = await make("Long talk");
    for (let k = 0; k < 24; k += 6)
      await Promise.all(
        Array.from({ length: 6 }, () => call("POST", `/${i.key}/comments`, { body: "あ".repeat(50_000) })),
      );
    expect((await call("POST", `/${i.key}/comments`, { body: "the last word" })).status).toBe(201);
    expect((await call("PATCH", `/${i.key}`, { title: "Long talk, renamed" })).status).toBe(200);
    expect(keys(await list("q=last word"))).toEqual([i.key]);
  });

  it("tells each project's milestones and labels", async () => {
    const { body } = await call("GET", "/trackers");
    const harbor = body.trackers.find((t: any) => t.key === "HAR");
    expect(harbor).toMatchObject({
      project: "Harbor",
      milestones: [{ name: "Launch", due: "2027-01-31", closed: false }],
    });
    expect(harbor.labels).toContain("Watch");
    expect(harbor.open).toBeGreaterThan(5);
  });

  it("tells by one value whether anything changed since", async () => {
    const now = async () => (await call("GET", "/pulse")).body.v as string;
    const i = await make("Beats");
    let before = await now();
    expect(await now()).toBe(before);
    for (const change of [
      () => call("PATCH", `/${i.key}`, { add_labels: ["pulse"] }),
      () => call("POST", `/${i.key}/comments`, { body: "Hm" }),
      () =>
        call("POST", "/pulls", {
          pulls: [{ url: "https://github.com/o/r/pull/7001", title: `${i.key}: x`, branch: "x", state: "open" }],
        }),
      () => make("Another"),
      () => call("POST", "/milestones", { project: "Harbor", name: "Beat" }),
      () => call("POST", "/milestones", { project: "Harbor", name: "Beat", due: "2027-02-01" }),
    ]) {
      await change();
      const after = await now();
      expect(after > before, String(change)).toBe(true);
      before = after;
    }
  });
});

it("keeps to a project's own name, however it is written", async () => {
  await env.DB.prepare("insert into spaces (name, access, created_at) values ('Quarry', 'members', ?)")
    .bind(new Date().toISOString())
    .run();
  expect((await call("POST", "", { project: "quarry", key: "QUA", title: "x" })).body.issue).toMatchObject({
    key: "QUA-1",
    project: "Quarry",
  });
  expect(
    (await env.DB.prepare("select name, access from spaces where name = 'quarry' collate nocase").all()).results,
  ).toEqual([{ name: "Quarry", access: "members" }]);
});

describe("milestones", () => {
  it("are made, renamed and closed", async () => {
    expect((await call("POST", "/milestones", { project: PROJECT, name: "Beta" })).status).toBe(201);
    const i = await make("In beta", { milestone: "Beta" });
    expect(
      (await call("POST", "/milestones", { project: PROJECT, name: "beta", rename: "Public beta", closed: true })).body,
    ).toEqual({ project: PROJECT, name: "Public beta", due: null, closed: true, created: false });
    expect((await read(i.key)).milestone).toBe("Public beta");
    expect(
      (await call("POST", "/milestones", { project: PROJECT, name: "launch", rename: "Public Beta" })).status,
    ).toBe(409);
    expect((await call("POST", "/milestones", { project: "Nowhere", name: "x" })).status).toBe(404);
    // Several at the same moment: one makes it, the others find it.
    const same = await Promise.all(
      ["Gamma", "gamma", "GAMMA", "Gamma", "gamma", "Gamma"].map((name) =>
        call("POST", "/milestones", { project: PROJECT, name }),
      ),
    );
    expect(same.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 200, 201]);
    expect(new Set(same.map((r) => r.body.name)).size).toBe(1);
  });

  it("tell how much of them is done, without what was given up or deleted", async () => {
    await call("POST", "/milestones", { project: PROJECT, name: "Counted" });
    await call("POST", "/milestones", { project: PROJECT, name: "Empty" });
    for (const state of ["todo", "done", "done", "canceled", "in_review", "done"])
      await make(`A ${state} one`, { milestone: "Counted", state });
    await env.DB.prepare(
      "update issues set deleted_at = updated_at where number = (select max(number) from issues where project = ?) and project = ?",
    )
      .bind(PROJECT, PROJECT)
      .run();
    const { trackers } = (await call("GET", "/trackers")).body;
    const of = (name: string) =>
      trackers.find((t: any) => t.key === "HAR").milestones.find((m: any) => m.name === name);
    expect([of("Counted"), of("Empty")]).toEqual([
      { name: "Counted", due: null, closed: false, done: 2, total: 4 },
      { name: "Empty", due: null, closed: false, done: 0, total: 0 },
    ]);
  });
});

describe("pages in issues", () => {
  it("belong to the issue as long as a text links to them", async () => {
    const { body: page } = await publish(device, { "index.html": "x" }, { title: "Notes" });
    const i = await make("Uses a page", { body: `[notes](/a/${page.id})` });
    expect((await read(i.key)).links).toEqual([{ url: page.url, title: "Notes", kind: "page" }]);
    const c = (await call("POST", `/${i.key}/comments`, { body: `again ${page.url}` })).body;
    await call("PATCH", `/${i.key}`, { body: "no more" });
    expect((await read(i.key)).links).toHaveLength(1);
    await call("PATCH", `/${i.key}/comments/${c.id}`, { body: "gone" });
    expect((await read(i.key)).links).toEqual([]);
    // One linked by hand stays, and goes by hand.
    await call("PATCH", `/${i.key}`, { links: [{ url: `${page.url}?v=1` }] });
    await call("PATCH", `/${i.key}`, { body: "still" });
    expect((await read(i.key)).links).toHaveLength(1);
    await call("PATCH", `/${i.key}`, { remove_links: [page.url] });
    expect((await read(i.key)).links).toEqual([]);
  });
});

describe("pictures", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(7)]);
  const upload = async (bytes: Uint8Array<ArrayBuffer>) => {
    const sha = await sha256Hex(bytes);
    await signedFetch(device, "PUT", `/api/v1/blobs/${sha}`, {
      body: bytes,
      headers: { "content-type": "application/octet-stream", "content-length": String(bytes.length) },
    });
    return sha;
  };

  it("are kept while an issue shows them", async () => {
    const sha = await upload(png);
    const { status, body } = await call("POST", "/files", { project: PROJECT, sha256: sha, name: "shot.png" });
    expect(status).toBe(201);
    expect(body.path).toBe(`/issues/files/${sha}.png`);
    const res = await signedFetch(device, "GET", `/api/v1${body.path}`);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png);
    const i = await make("Has a picture", { body: `![shot](${body.path})` });
    const later = new Date(Date.now() + 40 * 864e5);
    await cleanup(env, loadConfig(env), later);
    expect(await env.BLOBS.head(`blobs/${sha}`)).not.toBeNull();
    // Its history still shows it, in what the description said before.
    await call("PATCH", `/${i.key}`, { body: "no picture" });
    await cleanup(env, loadConfig(env), later);
    expect(await env.BLOBS.head(`blobs/${sha}`)).not.toBeNull();
    await env.DB.prepare("update issues set deleted_at = ? where project = ? and number = ?")
      .bind(new Date().toISOString(), PROJECT, Number(i.key.slice(4)))
      .run();
    await cleanup(env, loadConfig(env), later);
    expect(await env.BLOBS.head(`blobs/${sha}`)).toBeNull();
    expect((await signedFetch(device, "GET", `/api/v1${body.path}`)).status).toBe(404);
  });

  it("are not shown when they go with the cleanup at the same moment", async () => {
    const sha = await upload(new Uint8Array([...png, 2]));
    const later = new Date(Date.now() + 2 * 864e5);
    const gone = overtakenBy(() => cleanup(env, loadConfig(env), later));
    const res = await gone(device, "POST", "/api/v1/issues/files", { project: PROJECT, sha256: sha, name: "late.png" });
    expect([res.status, await res.json()]).toMatchObject([409, { error: { code: "overtaken" } }]);
    expect(await env.DB.prepare("select 1 from issue_files where sha256 = ?").bind(sha).first()).toBeNull();
  });

  it("that nothing ever showed go after a while", async () => {
    const sha = await upload(new Uint8Array([...png, 1]));
    await call("POST", "/files", { project: PROJECT, sha256: sha, name: "unused.png" });
    await cleanup(env, loadConfig(env), new Date(Date.now() + 864e5));
    expect(await env.BLOBS.head(`blobs/${sha}`)).not.toBeNull();
    await cleanup(env, loadConfig(env), new Date(Date.now() + 40 * 864e5));
    expect(await env.BLOBS.head(`blobs/${sha}`)).toBeNull();
  });

  it("are pictures, whatever their name says", async () => {
    const sha = await upload(new TextEncoder().encode("<svg onload=alert(1)>") as Uint8Array<ArrayBuffer>);
    expect((await call("POST", "/files", { project: PROJECT, sha256: sha, name: "x.png" })).body.error.code).toBe(
      "bad_picture",
    );
    expect(
      (await call("POST", "/files", { project: PROJECT, sha256: "0".repeat(64), name: "x.png" })).body.error.code,
    ).toBe("missing_blobs");
  });

  it("are not empty files", async () => {
    const sha = await upload(new Uint8Array());
    expect(await call("POST", "/files", { project: PROJECT, sha256: sha, name: "empty.png" })).toMatchObject({
      status: 400,
      body: { error: { code: "bad_picture" } },
    });
  });
});

it("forgets an issue some time after it was deleted, but not its number", async () => {
  const i = await make("Doomed", { labels: ["x"], body: "unmistakable words" });
  await call("POST", `/${i.key}/comments`, { body: "c" });
  await env.DB.prepare("update issues set deleted_at = ? where project = ? and number = ?")
    .bind(new Date().toISOString(), PROJECT, Number(i.key.slice(4)))
    .run();
  expect((await call("GET", `/${i.key}`)).status).toBe(404);
  expect(keys(await list("q=unmistakable&state=all"))).toEqual([]);
  await cleanup(env, loadConfig(env), new Date(Date.now() + 31 * 864e5));
  expect(await env.DB.prepare("select count(*) as n from issue_text where text like '%unmistakable%'").first("n")).toBe(
    0,
  );
  expect(
    await env.DB.prepare(
      "select count(*) as n from issue_comments where issue_id not in (select id from issues)",
    ).first("n"),
  ).toBe(0);
  expect(Number((await make("Next")).key.slice(4))).toBe(Number(i.key.slice(4)) + 1);
});

it("lets nobody in who does not sign", async () => {
  const { SELF } = await import("./support/runtime.ts");
  expect((await SELF.fetch(`${ORIGIN}/api/v1/issues`)).status).toBe(401);
  expect((await SELF.fetch(`${ORIGIN}/api/v1/issues/HAR-1`)).status).toBe(401);
});
