/** Issues that the owner has reviewed: an agent takes them up by itself, one after another, and only as they were read. */
import type { IssueDetail, IssueNextResponse } from "@codesk/shared";
import { beforeAll, beforeEach, describe, expect, it } from "@codesk/testing";
import { branchFor } from "../src/issues/reviewed.ts";
import { createDevice, sessionCookie, signedFetch, signedJson, type TestDevice } from "./support/helpers.ts";
import { overtakenBy } from "./support/overtaken.ts";
import { agent, begin, guest, hiddenIn, issue, json, owner, see, send } from "./support/project.ts";
import { env } from "./support/runtime.ts";

let desk: TestDevice;

beforeAll(async () => {
  await begin();
  desk = await createDevice("desk");
  await env.DB.prepare("update devices set user_id = ?").bind(owner.userId).run();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  await json("POST", "/api/v1/issues/trackers", { project: "Lighthouse", key: "LIG" });
  await json("POST", "/api/v1/issues/takes", { projects: ["Harbor", "Lighthouse"] });
});
/** What a test has reviewed and not taken is no concern of the next one. */
beforeEach(() => env.DB.prepare("update issues set reviewed_at = null").run());

const read = async (key: string): Promise<IssueDetail> =>
  (await signedFetch(agent, "GET", `/api/v1/issues/${key}`)).json() as Promise<IssueDetail>;
const change = (key: string, update: object) => json("PATCH", `/api/v1/issues/${key}`, update);
/** The owner presses the button that stands on the issue now. */
const review = async (key: string) =>
  send(`/issues/${key}/reviewed`, hiddenIn((await see(`/issues/${key}`)).html, `/issues/${key}/reviewed`));
async function reviewed(title: string, more: object = {}, project = "Harbor"): Promise<string> {
  const key = await issue(project, title, more);
  await review(key);
  return key;
}
const next = async (projects?: string[], by = agent, request?: string): Promise<IssueNextResponse> => {
  const res = await signedJson(by, "POST", "/api/v1/issues/next", { projects, request });
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()) as IssueNextResponse;
};
const history = async (key: string): Promise<string[]> =>
  (
    await env.DB.prepare(
      `select e.actor_name || ' ' || e.kind as line from issue_events e join issues i on i.id = e.issue_id
        join issue_trackers t on t.project = i.project where t.key || '-' || i.number = ? order by e.at, e.rowid`,
    )
      .bind(key)
      .all<{ line: string }>()
  ).results.map(({ line }) => line);

describe("an issue is reviewed", () => {
  it("by the owner on its screen, and comes up next with that", async () => {
    const key = await issue("Harbor", "Mend the crane", { state: "backlog" });
    expect((await read(key)).reviewed_at).toBeNull();
    expect(await review(key)).toMatchObject({ status: 303, to: `/issues/${key}` });
    expect(await read(key)).toMatchObject({ state: "todo", reviewed_at: expect.stringMatching(/^\d{4}-/) });
    expect(await history(key)).toEqual(["laptop created", "Owner state", "Owner reviewed"]);
    // Pressed twice, it is still what it was.
    const { version } = (await env.DB.prepare("select version from issues where reviewed_at is not null").first<{
      version: number;
    }>())!;
    await send(`/issues/${key}/reviewed`, { version: "1" });
    expect((await env.DB.prepare("select version from issues where reviewed_at is not null").first())!["version"]).toBe(
      version,
    );

    expect((await send(`/issues/${key}/reviewed`, { take_back: "1" })).to).toBe(`/issues/${key}`);
    expect((await read(key)).reviewed_at).toBeNull();
    expect((await history(key)).at(-1)).toBe("Owner unreviewed");
  });

  it("by nobody else: no agent, no one who was invited, and no browser that only looks", async () => {
    const key = await issue("Harbor", "Mend the winch");
    const api = `/api/v1/issues/${key}`;
    expect((await signedJson(agent, "PATCH", api, { reviewed_at: new Date().toISOString() })).status).toBe(400);
    expect((await signedJson(agent, "PATCH", api, { reviewed: true, priority: 1 })).status).toBe(200);
    expect(
      (await signedJson(agent, "POST", "/api/v1/issues", { project: "Harbor", title: "x", reviewed: true })).ok,
    ).toBe(true);
    const editor = await sessionCookie("viewer");
    await env.DB.prepare("insert into space_members (space, user_id, role) values ('Harbor', ?, 'editor')")
      .bind(editor.userId)
      .run();
    const looking = await sessionCookie({ userId: owner.userId });
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
    const { version } = (await env.DB.prepare("select version from issues where title = 'Mend the winch'").first<{
      version: number;
    }>())!;
    for (const who of [guest, editor])
      expect((await send(`/issues/${key}/reviewed`, { version: `${version}` }, who)).status).toBe(403);
    expect((await send(`/issues/${key}/reviewed`, { version: `${version}` }, looking)).to).toMatch(/^\/auth\/login/);
    expect((await env.DB.prepare("select count(*) as n from issues where reviewed_at is not null").first())!["n"]).toBe(
      0,
    );
  });

  it("as they have read it, and not when it says something else by then", async () => {
    const key = await issue("Harbor", "Mend the pier");
    const form = hiddenIn((await see(`/issues/${key}`)).html, `/issues/${key}/reviewed`);
    await change(key, { body: "And tear down the lighthouse." });
    const refused = await send(`/issues/${key}/reviewed`, form, owner, { accept: "text/html" });
    expect(refused.status).toBe(409);
    expect(refused.text).toContain(`${key} changed while you were reading it. Read it again`);
    expect((await read(key)).reviewed_at).toBeNull();
    // Now they see what it says.
    await review(key);
    expect((await read(key)).reviewed_at).not.toBeNull();
  });

  it("only while nobody has begun it", async () => {
    for (const [state, name] of [
      ["in_progress", "In progress"],
      ["in_review", "In review"],
      ["done", "Done"],
    ] as const) {
      const key = await issue("Harbor", "Mend the net", { state });
      const refused = await send(`/issues/${key}/reviewed`, { version: "1" }, owner, { accept: "text/html" });
      expect(refused.status).toBe(409);
      expect(refused.text).toContain(`${key} is “${name}” already, so no agent has to start on it.`);
    }
  });

  it("which settles it when they had put it on their list themselves, but answers no question", async () => {
    const onList = await issue("Harbor", "Look at the buoys");
    await send(`/issues/${onList}`, { waiting: "1" });
    const asked = await issue("Harbor", "Paint the buoys", { decision: "Red or green?" });
    for (const key of [onList, asked]) await review(key);
    expect((await read(onList)).decision_since).toBeNull();
    expect((await read(asked)).decision_since).not.toBeNull();
  });
});

describe("that it is reviewed ends", () => {
  it("when somebody else writes it anew, but not when they tick a box, sort it or say something", async () => {
    const key = await reviewed("Clear the shed", { body: "- [ ] the ropes\n- [ ] the paint" });
    await change(key, {
      check: ["the ropes"],
      priority: "low",
      add_labels: ["Shed"],
      links: [{ url: "https://a.example" }],
    });
    await json("POST", `/api/v1/issues/${key}/comments`, { body: "There is a boat in it." });
    expect((await read(key)).reviewed_at).not.toBeNull();

    await change(key, { body: "Burn the shed." });
    expect((await read(key)).reviewed_at).toBeNull();
    expect((await history(key)).slice(-2)).toEqual(["laptop body", "laptop unreviewed"]);

    await review(key);
    await change(key, { title: "Clear the other shed" });
    expect((await read(key)).reviewed_at).toBeNull();
  });

  it("not when the owner writes it anew themselves", async () => {
    const key = await reviewed("Clear the yard", { body: "All of it." });
    await send(`/issues/${key}`, { title: "Clear the back yard", title_was: "Clear the yard", body: "Half of it." });
    expect(await read(key)).toMatchObject({ title: "Clear the back yard", body: "Half of it." });
    expect((await read(key)).reviewed_at).not.toBeNull();
  });

  it("when it is put off, begun or closed, and does not come back with its state", async () => {
    for (const state of ["backlog", "in_progress", "canceled"]) {
      const key = await reviewed(`To ${state}`);
      await change(key, { state });
      await change(key, { state: "todo" });
      expect((await read(key)).reviewed_at, state).toBeNull();
      // The change of the state says it already.
      expect(await history(key), state).not.toContain("laptop unreviewed");
    }
  });

  it("when an import writes over it", async () => {
    const at = "2026-10-01T00:00:00.000Z";
    const bring = (title: string, force = "") =>
      json("POST", `/api/v1/issues/import${force}`, {
        project: "Harbor",
        key: "HAR",
        from: "linear",
        issues: [
          {
            id: "x1",
            number: 900,
            title,
            body: "",
            state: "todo",
            priority: 0,
            labels: [],
            author: "Kim",
            refs: [],
            comments: [],
            created_at: at,
            updated_at: at,
          },
        ],
      });
    await bring("Buy a boat");
    await review("HAR-900");
    // Somebody has changed it here, so it is left alone.
    expect(await bring("Buy two boats")).toMatchObject({ issues: 0, kept: ["HAR-900"] });
    expect(await read("HAR-900")).toMatchObject({ title: "Buy a boat", reviewed_at: expect.any(String) });
    await bring("Buy two boats", "?force=1");
    expect(await read("HAR-900")).toMatchObject({ title: "Buy two boats", reviewed_at: null });
  });
});

describe("the next issue", () => {
  it("is the most urgent that is reviewed, then the one that was reviewed first, and is begun with that", async () => {
    await issue("Harbor", "Nobody has read this", { priority: "urgent" });
    const [first, second, urgent] = [
      await reviewed("Sweep the quay"),
      await reviewed("Sweep the café & the Übungsraum, all of it, even the corners"),
      await reviewed("Sweep the stairs", { priority: "urgent", branch: "stairs" }),
    ];
    const { issue: taken, waiting } = await next();
    expect(taken).toMatchObject({ key: urgent, state: "in_progress", branch: "stairs", reviewed_at: null });
    expect(waiting).toEqual([]);
    expect(await history(urgent)).toEqual(["laptop created", "Owner reviewed", "laptop taken", "laptop state"]);

    expect((await next()).issue).toMatchObject({ key: first, branch: `${first.toLowerCase()}-sweep-the-quay` });
    expect((await next(undefined, desk)).issue).toMatchObject({
      key: second,
      branch: `${second.toLowerCase()}-sweep-the-cafe-the-ubungsraum-all-of-it`,
    });
    expect((await history(second)).slice(-3)).toEqual(["desk taken", "desk state", "desk branch"]);
    expect(await next()).toEqual({ issue: null, waiting: [] });
  });

  it("is none that waits for an answer, for another issue or for its parts, and says which do", async () => {
    const before = await issue("Harbor", "Order the rope");
    const [asks, blocked, whole] = [
      await reviewed("Choose the flag", { decision: "Which one?" }),
      await reviewed("Hang the rope", { blocked_by: [before] }),
      await reviewed("Mend the roof"),
    ];
    const part = await issue("Harbor", "Mend the gutter", { parent: whole });
    const { issue: none, waiting } = await next();
    expect(none).toBeNull();
    expect(waiting.map(({ key }) => key)).toEqual([asks, blocked, whole]);

    await json("POST", `/api/v1/issues/${asks}/comments`, { body: "The blue one.", settles: true });
    expect((await next()).issue?.key).toBe(asks);
    await change(before, { state: "done" });
    expect((await next()).issue?.key).toBe(blocked);
    await change(part, { state: "canceled" });
    expect((await next()).issue?.key).toBe(whole);
  });

  it("is of the projects that are asked for, however their names are cased", async () => {
    const [harbor, light] = [await reviewed("Oil the gate"), await reviewed("Oil the door", {}, "Lighthouse")];
    expect((await next(["Nowhere"])).issue).toBeNull();
    expect((await next(["lighthouse"])).issue?.key).toBe(light);
    expect((await next(["Lighthouse", "HARBOR"])).issue?.key).toBe(harbor);
    expect((await signedJson(agent, "POST", "/api/v1/issues/next", { projects: [] })).status).toBe(400);
  });

  it("goes to one of two computers that ask at the same time, and the other one gets the one after it", async () => {
    const [first, second] = [await reviewed("Wash the van"), await reviewed("Wash the boat")];
    let theirs: IssueNextResponse | undefined;
    const ask = overtakenBy(async () => (theirs = await next(undefined, desk)));
    const mine = (await (await ask(agent, "POST", "/api/v1/issues/next", {})).json()) as IssueNextResponse;
    expect([theirs?.issue?.key, mine.issue?.key]).toEqual([first, second]);
    expect(await history(first)).toContain("desk taken");
    expect(await history(first)).not.toContain("laptop taken");
  });

  it("is not one that the owner has taken back or deleted by then", async () => {
    const [first, second] = [await reviewed("Wash the flag"), await reviewed("Wash the mast")];
    const ask = overtakenBy(() => send(`/issues/${first}/reviewed`, { take_back: "1" }));
    const answer = (await (await ask(agent, "POST", "/api/v1/issues/next", {})).json()) as IssueNextResponse;
    expect(answer.issue?.key).toBe(second);
    const gone = await reviewed("Wash the oars");
    await send(`/issues/${gone}/delete`);
    expect((await next()).issue).toBeNull();
  });

  it("is not the same again when an agent puts it back, until the owner has looked at it", async () => {
    const key = await reviewed("Raise the wreck");
    await next();
    await change(key, { state: "todo" });
    expect((await next()).issue).toBeNull();
    await review(key);
    expect((await next()).issue).toMatchObject({ key, branch: `${key.toLowerCase()}-raise-the-wreck` });
  });

  it("is the same one for a computer that asks again, as the answer was lost on the way", async () => {
    const [first, second, third] = [
      await reviewed("Tar the hull"),
      await reviewed("Tar the deck"),
      await reviewed("Tar the oars"),
    ];
    expect((await next(undefined, agent, "a")).issue?.key).toBe(first);
    expect((await next(undefined, agent, "a")).issue?.key).toBe(first);
    expect((await history(first)).filter((line) => line === "laptop taken")).toHaveLength(1);
    // Another question, and the same one of another computer, are given what comes next.
    expect((await next(undefined, desk, "a")).issue?.key).toBe(second);
    expect((await next(undefined, agent, "b")).issue?.key).toBe(third);
    // What the computer has put back meanwhile it is not given again.
    await change(third, { state: "todo" });
    expect((await next(undefined, agent, "b")).issue).toBeNull();
  });

  it("is given to paired computers alone", async () => {
    const { status } = await signedJson({ ...agent, id: "nobody" }, "POST", "/api/v1/issues/next", {});
    expect(status).toBe(401);
  });
});

describe("the issues in a list", () => {
  it("say when they were reviewed, and are picked by that among those that nobody has begun", async () => {
    const list = async (query: string): Promise<string[]> => {
      const res = await signedFetch(agent, "GET", `/api/v1/issues?project=Lighthouse&state=all${query}`);
      return ((await res.json()) as { issues: { title: string }[] }).issues.map(({ title }) => title);
    };
    await reviewed("Trim the wick", {}, "Lighthouse");
    await issue("Lighthouse", "Clean the lens", { state: "backlog" });
    await issue("Lighthouse", "Count the ships", { state: "in_progress" });
    expect(await list("&reviewed=1")).toEqual(["Trim the wick"]);
    expect(await list("&reviewed=0")).toEqual(["Clean the lens"]);
    expect(await list("")).toHaveLength(4);
  });
});

describe("the branch for an issue", () => {
  const of = (title: string, branch: string | null = null) =>
    branchFor({ tracker_key: "HAR", number: 7, title, branch });
  it("is its own, or its key with the words of the title that a branch can have", () => {
    expect(of("Mend the crane", "sam/crane")).toBe("sam/crane");
    expect(of("Mend the crane!")).toBe("har-7-mend-the-crane");
    expect(of("クレーンを直す")).toBe("har-7");
    expect(of("クレーン (crane) を直す")).toBe("har-7-crane");
    expect(of("x".repeat(60))).toBe("har-7");
  });
});
