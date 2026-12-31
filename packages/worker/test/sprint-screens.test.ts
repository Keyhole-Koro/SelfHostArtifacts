/** The screens of a sprint: what is planned, how far it is, whom it waits for, and what it says once it is over. */
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { ORIGIN, sessionCookie } from "./support/helpers.ts";
import {
  agent,
  begin,
  did,
  dock,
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
import { env, SELF } from "./support/runtime.ts";

type Who = typeof owner;
let robin: Who;
beforeAll(async () => {
  await begin();
  robin = await sessionCookie("viewer");
  await env.DB.batch([
    env.DB.prepare("update users set name = 'Robin' where id = ?").bind(robin.userId),
    env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id),
  ]);
});

const JA = { "accept-language": "ja" };
const project = (name: string, key: string) => json("POST", "/api/v1/issues/trackers", { project: name, key });
const change = (key: string, update: object) => json("PATCH", `/api/v1/issues/${key}`, update);
const plan = (name: string, add: { key: string; why?: string }[], goal?: string) =>
  json("POST", "/api/v1/sprints/plan", { project: name, add, goal });
const takesUp = (...projects: string[]) => json("POST", "/api/v1/issues/takes", { projects });
const deed = (key: string, what: string, more: object = {}) => send(`/issues/${key}/sprint`, { what, ...more });
const centre = (html: string): string => read(html, "centre");
/** One of the parts of the centre. */
const block = (html: string, id: string): string =>
  wordsOf(partOf(html, `data-block="${id}"`).split(/<\/section>|data-block=/)[0]!);
const decide = (html: string): string => wordsOf(partOf(html, 'class="decide"').split("</section>")[0]!);
const toast = (html: string): string => wordsOf(partOf(html, 'class="toast"').split("</div>")[0]!);

async function start(name: string): Promise<string> {
  const { html } = await see(`/p/${name}/plan`);
  const [form] = html.split(`action="/p/${name}/plan/start"`)[1]!.split("</form>");
  const fields = [...form!.matchAll(/name="(seen|back)" value="([^"]+)"/g)].map(([, field, value]) => [field!, value!]);
  const res = await SELF.fetch(`${ORIGIN}/p/${name}/plan/start`, {
    method: "POST",
    headers: { cookie: owner.cookie, origin: ORIGIN },
    body: new URLSearchParams([["csrf", owner.csrf], ...fields]),
    redirect: "manual",
  });
  return res.headers.get("location") ?? `${res.status}`;
}

describe("the plan", () => {
  it("is where the place of sprints leads to until one is started, and is there for others once something is in it", async () => {
    await project("Harbor", "HAR");
    const { status, to } = await see("/p/Harbor/sprint");
    expect([status, to]).toEqual([302, "/p/Harbor/plan"]);
    const { html } = await see("/p/Harbor/plan");
    expect(linkTo(html, "Sprint")).toBe("/p/Harbor/sprint");
    expect(centre(html)).toBe(
      "Sprint 1 Save In this order Nothing is planned yet. Add issues from below. What could go in No issue waits to be planned. Add at least one issue. Start",
    );
    expect(html).toContain('placeholder="What will be different once it is done?"');
    expect(html, "there is nothing to start").toMatch(/<button class="btn go" disabled>/);
    expect(dock(html)).toEqual(["Home", "Menu", "Sprint"]);

    const places = async () =>
      wordsOf(partOf((await see("/p/Harbor", guest)).html, 'class="places"').split("</nav>")[0]!);
    expect(await places()).toBe("Top Issues 0");
    const key = await issue("Harbor", "Mend the crane");
    await plan("Harbor", [{ key, why: "Nothing is unloaded without it" }]);
    expect(await places()).toBe("Top Sprint Issues 1");
    const others = (await see("/p/Harbor/plan", guest)).html;
    expect(centre(others)).toBe(
      "Sprint 1 No goal is written down. In this order 1 1 Mend the crane HAR-1 Nothing is unloaded without it",
    );
    expect(others).not.toContain("<form method");
    expect((await see("/p/Harbor/plan", owner, JA)).html).toContain("<title>スプリント – Harbor –");
    expect((await see("/p/Nowhere/plan")).status).toBe(404);
  });

  it("has the proposals of agents, of which one is taken with a tap or something else is written", async () => {
    await project("Pier", "PIE");
    await plan("Pier", [], "Boats find their berth");
    await plan("Pier", [], "Nobody waits <long>");
    const { html } = await see("/p/Pier/plan");
    expect(block(html, "goal")).toBe(
      "Sprint 1 Save Proposed goals 1 Nobody waits &lt;long&gt; 2 Boats find their berth",
    );
    const { to } = await send("/p/Pier/plan/goal", {
      ...hiddenIn(html, "/p/Pier/plan/goal"),
      goal: "Boats find their berth",
    });
    expect(to).toBe(`/p/Pier/plan?${did("goal")}`);
    const now = (await see(to)).html;
    expect(block(now, "goal")).toMatch(/^Sprint 1 Boats find their berth /);
    expect(toast(now)).toBe("The goal is saved");
  });

  it("tells of each issue who does it and who receives it, and what has to be decided before it is begun", async () => {
    await project("Quay", "QUA");
    const [a, b] = [
      await issue("Quay", "Light the lamp", { priority: "high" }),
      await issue("Quay", "Paint the wall", {
        decision: "Which colour?",
        choices: ["Red", "Blue"],
        recommended: "Blue",
      }),
    ];
    await issue("Quay", "Sweep the yard", { state: "backlog" });
    const last = await issue("Quay", "Mend the fence");
    await deed(last, "by");
    await plan("Quay", [{ key: a }, { key: b }]);
    const order = async () => block((await see("/p/Quay/plan")).html, "order");
    expect(await order()).toMatch(
      /^In this order 2 1 Light the lamp QUA-1 High .*Done by An agent An agent You Robin.* 2 Paint the wall QUA-2 .*To decide first Which colour\?/,
    );
    await send(`/issues/${a}/doer`, { doer: owner.userId });
    await send(`/issues/${b}/receiver`, { receiver: robin.userId });
    expect(await order()).toMatch(/Light the lamp .*Done by You .*Paint the wall .*Received by Robin/);
    const { html } = await see("/p/Quay/plan");
    expect(block(html, "candidates")).toBe("What could go in 2 Mend the fence QUA-4 Put by Sweep the yard QUA-3");
    expect(decide(html)).toBe(
      "One of them has something to decide first. It is begun once that is answered. Start with 2",
    );
    // They may look at one of them beside the plan. That it is begun follows from the start, and not from another button.
    const open = (await see(`/p/Quay/plan?open=${a}`)).html;
    expect(read(open, "right")).toContain("It is in the plan for the next sprint, and is taken up once that starts.");
    expect((await see("/p/Quay/plan?q=yard")).html).not.toContain("Mend the fence");
  });

  it("says whether anybody begins by themselves", async () => {
    await project("Mole", "MOL");
    await plan("Mole", [{ key: await issue("Mole", "Lay a stone") }]);
    const foot = async () => decide((await see("/p/Mole/plan")).html);
    expect(await foot()).toBe(
      "Just now, no computer starts on issues by itself. Turn that on in Agent Deck. Start with 1",
    );
    await takesUp("Mole");
    expect(await foot()).toBe("Agents begin with the first and go on from there. Start with 1");
  });

  it("goes on with what is open in the sprint that runs", async () => {
    expect(await start("Mole")).toBe(`/p/Mole/sprint?${did("started.1")}`);
    const { html } = await see("/p/Mole/plan");
    expect(wordsOf(partOf(html, 'class="sprint-head"').split("</div>")[0]!)).toBe("Now Next plan Sprint 2");
    expect(block(html, "order")).toContain(
      "1 open from the sprint now They go on in the next sprint, before the others.",
    );
    expect(decide(html)).toBe(
      "Agents begin with the first and go on from there. The sprint now ends with that. Start with 1",
    );
  });
});

describe("the sprint that runs", () => {
  let crane: string;
  let hook: string;
  let rope: string;
  let sail: string;
  let mast: string;
  beforeAll(async () => {
    await project("Wharf", "WHA");
    await takesUp("Wharf");
    crane = await issue("Wharf", "Crane");
    hook = await issue("Wharf", "Hook", { decision: "How long?", choices: ["Short", "Long"] });
    rope = await issue("Wharf", "Rope");
    sail = await issue("Wharf", "Sail");
    mast = await issue("Wharf", "Mast", { blocked_by: [sail] });
    await plan(
      "Wharf",
      [crane, hook, rope, sail, mast].map((key) => ({ key })),
    );
    await send(`/issues/${rope}/doer`, { doer: robin.userId });
    await send(`/issues/${sail}/receiver`, { receiver: robin.userId });
    await start("Wharf");
    await change(crane, { report: "It turns." });
    await change(sail, { report: "It holds the wind." });
  });
  const run = async (who = owner, headers = {}) => (await see("/p/Wharf/sprint", who, headers)).html;

  it("tells everybody first what waits for them, and of the rest what it waits for", async () => {
    const html = await run();
    expect(block(html, "goal")).toMatch(/Waits for you 2 On the way 1 To come 2$/);
    expect(block(html, "yours")).toMatch(/^Waiting for you 2 Hook WHA-2 How long\? .*Crane WHA-1 To receive$/);
    expect(block(html, "rest")).toBe(
      "The others 3 Sail WHA-4 Robin looks at it Rope WHA-3 Robin does it Mast WHA-5 After WHA-4",
    );
    expect(linkTo(html, "Crane")).toBe(`/p/Wharf/review?issue=${crane}`);
    expect(decide(html)).toBe("One thing is made and waits for you. Look at 1");

    const theirs = await run(robin);
    expect(block(theirs, "yours")).toBe("Waiting for you 1 Sail WHA-4 To receive");
    expect(block(theirs, "doing")).toBe("For you to do 1 Rope WHA-3 Not begun");
    expect(block(theirs, "rest")).toBe(
      "The others 3 Crane WHA-1 The owner looks at it Hook WHA-2 The owner is asked Mast WHA-5 After WHA-4",
    );
    expect(theirs).not.toContain('/sprint" method');

    const nobodys = await run(guest, JA);
    expect(block(nobodys, "goal")).toMatch(/進行中 2 これから 3$/);
    expect(block(nobodys, "rest")).toMatch(/^課題 5 .*オーナーが確かめています.*Robinがやります/);
    expect(nobodys).not.toContain('class="decide"');
  });

  it("asks the owner of what came up whether it can wait, and says what they did with the way back", async () => {
    const [bell, buoy] = [await issue("Wharf", "Bell"), await issue("Wharf", "Buoy")];
    await issue("Wharf", "Begun by somebody", { state: "in_progress" });
    const html = await run();
    expect(block(html, "came-up")).toMatch(
      /^Came up on the way 2 Not in this sprint\. Say whether it can wait\. Buoy WHA-7 \S+ (AM |PM )?Later Do it now Bell /,
    );
    expect(centre(html)).toContain("1 more in progress besides this sprint");
    expect(await run(robin)).not.toContain('data-block="came-up"');
    const press = async (key: string, what: "by" | "now") => {
      const row = html
        .split(`action="/issues/${key}/sprint"`)
        .slice(1)
        .find((form) => form.includes(`value="${what}"`))!;
      const fields = hiddenIn(`action="/issues/${key}/sprint"${row}`, `/issues/${key}/sprint`);
      const { to } = await send(`/issues/${key}/sprint`, fields);
      return { to, html: (await see(to)).html };
    };
    const later = await press(bell, "by");
    expect(later.to).toBe(`/p/Wharf/sprint?${did(`by.${bell}`)}`);
    expect(toast(later.html)).toBe(`${bell} is put by for the next sprint Undo`);
    const now = await press(buoy, "now");
    expect(toast(now.html)).toBe(`${buoy} is done now, before the others Undo`);
    expect(block(now.html, "rest")).toContain("Buoy WHA-7 Waits for its turn");
    expect(now.html).not.toContain('data-block="came-up"');
    const undo = hiddenIn(now.html.split('class="toast"')[1]!, `/issues/${buoy}/sprint`);
    expect(undo).toMatchObject({ what: "leave" });
    await send(`/issues/${buoy}/sprint`, undo);
    expect(block(await run(), "came-up")).toContain("Buoy");
  });

  it("asks the owner to read again what an agent has rewritten since", async () => {
    await change(mast, { title: "Two masts" });
    const html = await run();
    expect(block(html, "yours")).toContain(
      "Two masts WHA-5 Its text was changed after you started it. Read it again. Let an agent do it",
    );
    expect(block(await run(robin), "rest")).toContain("Two masts WHA-5 After WHA-4");
    const { to } = await send(`/issues/${mast}/reviewed`, hiddenIn(html, `/issues/${mast}/reviewed`));
    expect(toast((await see(to)).html)).toBe(`An agent takes up ${mast}`);
  });

  it("is chosen on the issue itself too", async () => {
    const facts = async (key: string, who = owner) => read((await see(`/issues/${key}`, who)).html, "right");
    const key = await issue("Wharf", "Gull");
    expect(await facts(key)).toContain("Sprint None Now (sprint 1) In the next plan None");
    await deed(key, "in");
    expect(await facts(key)).toContain("Sprint In the next plan Now (sprint 1)");
    expect(await facts(crane), "somebody looks at it, so it does not begin").toContain(
      "Sprint Now (sprint 1) Now (sprint 1) In the next plan ",
    );
    expect(await facts(rope)).toContain("Done by Robin");
    expect(await facts(key, robin)).toContain("Sprint In the next plan Updated");
    expect(linkTo((await see(`/issues/${key}`, robin)).html, "In the next plan")).toBe("/p/Wharf/plan");
    await project("Cove", "COV");
    expect(await facts(await issue("Cove", "Sand")), "which has none").not.toContain("Sprint");
  });

  it("looks back once all of it is done, and stays to be read when the next one runs", async () => {
    for (const key of [crane, hook, rope, sail, mast]) await change(key, { state: "done", decision: null });
    await send(`/issues/${sail}/sprint`, { what: "leave" }); // Nobody takes out what is done.
    const html = await run();
    expect(block(html, "back")).toMatch(/^Looking back Done 5 Given back 0/);
    expect(block(html, "done")).toMatch(/^Done 5 Crane WHA-1 .*Two masts WHA-5$/);
    expect(decide(html)).toBe("All of it is done. To the next plan");
    expect(block(html, "goal"), "it is too late to ask what it is for").toMatch(/No goal is written down\.$/);
    expect(await run(robin)).not.toContain('class="decide"');

    expect(await start("Wharf")).toContain("started.2");
    const second = await run();
    expect(block(second, "past")).toMatch(/^Earlier sprints Sprint 1 5 done /);
    expect(linkTo(second, "Sprint 1")).toBe("/p/Wharf/sprint?n=1");
    const first = await see("/p/Wharf/sprint?n=1", robin);
    expect(block(first.html, "done")).toMatch(/^Done 5 /);
    expect(first.html).not.toContain('class="far"');
    expect((await see("/p/Wharf/sprint?n=2")).to).toBe("/p/Wharf/sprint");
    expect((await see("/p/Wharf/sprint?n=9")).to).toBe("/p/Wharf/plan");
    expect(read((await see(`/issues/${crane}`)).html, "right")).toContain("Sprint Sprint 1");
    expect(linkTo((await see(`/issues/${crane}`)).html, "Sprint 1")).toBe("/p/Wharf/sprint?n=1");
  });
});
