import type { IssueDetail } from "@codesk/shared";
import { beforeAll, beforeEach, describe, expect, it } from "@codesk/testing";
import { all, run, sql } from "../src/core/sql.ts";
import {
  browserGet,
  browserPost,
  createDevice,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
} from "./support/helpers.ts";
import { env } from "./support/runtime.ts";

type Session = Awaited<ReturnType<typeof sessionCookie>>;
let device: TestDevice;
let owner: Session;

const api = async <T>(method: string, path: string, json?: unknown): Promise<{ status: number; body: T }> => {
  const at = `/api/v1/issues${path}`;
  const res = await (json ? signedJson(device, method, at, json) : signedFetch(device, method, at));
  return { status: res.status, body: (await res.json()) as T };
};
const make = async (title: string, more: object = {}) =>
  (await api<{ issue: { key: string } }>("POST", "", { project: "Harbour", title, ...more })).body.issue.key;
const change = (key: string, fields: Record<string, string>, who = owner) =>
  browserPost(`/issues/${key}`, who.cookie, { csrf: who.csrf, ...fields });
const screen = async (path: string, who = owner) => (await browserGet(path, who.cookie)).text();
/** The line over a screen, without its sign. */
const lineOn = async (path: string, who = owner) =>
  /<a class="alarm-line[^>]*>.*?<\/a>/.exec(await screen(path, who))?.[0].replace(/<svg.*?<\/svg>/g, "");
const alarms = () => all<{ issue_id: string }>(env.DB, sql`select issue_id from alarms`);

beforeAll(async () => {
  [device, owner] = [await createDevice(), await sessionCookie("root")];
  await api("POST", "/trackers", { project: "Harbour", key: "HAR" });
});
beforeEach(async () => {
  await run(env.DB, sql`delete from alarms`);
});

describe("an alarm", () => {
  it("is what the owner makes urgent, and not what an agent calls so", async () => {
    const key = await make("The pier sinks", { priority: "urgent" });
    await api("PATCH", `/${key}`, { priority: "high" });
    await api("PATCH", `/${key}`, { priority: "urgent" });
    expect(await alarms()).toEqual([]);
    expect(await lineOn("/search")).toBeUndefined();

    expect((await change(key, { priority: "high" })).status).toBe(303);
    expect((await change(key, { priority: "urgent" })).status).toBe(303);
    expect(await alarms()).toHaveLength(1);
    // Of one that the owner has made, agents say that it is done as of any other. That it is none, only the owner says.
    expect((await api("PATCH", `/${key}`, { priority: "low" })).status).toBe(409);
    expect((await api("PATCH", `/${key}`, { state: "done" })).status).toBe(200);
    expect(await lineOn("/search")).toBeUndefined();
    expect((await change(key, { state: "todo" })).status).toBe(303);
    expect(await lineOn("/search")).toContain("The pier sinks");
    expect((await change(key, { priority: "medium" })).status).toBe(303);
    expect(await alarms()).toEqual([]);
  });

  it("stands over every screen of the owner, in one line that leads to it, and over nobody else's", async () => {
    const key = await make("The mast <b>breaks</b>");
    await change(key, { priority: "urgent" });
    const viewer = await sessionCookie("viewer");
    for (const path of ["/search", "/notifications", "/account", "/settings", "/p/Harbour", "/p/Harbour/issues"]) {
      expect(await lineOn(path), path).toBe(
        `<a class="alarm-line" href="/issues/${key}"><span class="kind">Urgent</span><span class="t">The mast &lt;b&gt;breaks&lt;/b&gt;</span></a>`,
      );
      expect(await lineOn(path, viewer), path).toBeUndefined();
    }
    // There one reads it anyway.
    expect(await lineOn(`/issues/${key}`)).toBeUndefined();

    await api("POST", `/${key}/comments`, { body: "Saw it off?", ask: true });
    expect(await lineOn("/search")).toContain('class="alarm-line yours"');
    expect(await lineOn("/search")).toContain("Your turn");

    // What waits for the owner is named first, and home has them all.
    const other = await make("The rudder is gone");
    await change(other, { priority: "urgent" });
    const line = (await lineOn(`/issues/${key}`))!;
    for (const said of ['href="/"', "The mast", "1 more"]) expect(line).toContain(said);
  });

  it("stands at home in full, with what the owner is asked", async () => {
    const [going, asking, made] = [await make("The pump"), await make("The anchor"), await make("The sail")];
    for (const key of [going, asking, made]) await change(key, { priority: "urgent" });
    await api("PATCH", `/${asking}`, {
      decision: "\n**Cut** the [chain](https://example.com)?\n\nOr wait for the tide.",
    });
    await api("PATCH", `/${made}`, { state: "in_review", report: "It is sewn." });
    const html = await screen("/");
    const [first, second, third] = html.match(/<article class="alarm.*?<\/article>/gs)!;
    expect(first).toContain('class="alarm yours"');
    expect(first).toContain("Cut the chain?");
    expect(first).toContain(`href="/issues/${asking}#ask"`);
    expect(second).toContain("The sail");
    expect(second).toContain("waits for you to look at it");
    expect(third).toContain("Nobody has begun with it yet");
    expect(third).not.toContain("btn");
    await api("PATCH", `/${going}`, { state: "in_progress" });
    expect(await screen("/")).toContain("nothing for you to do now");
    expect(html).not.toContain("alarm-line");
    expect(await screen("/", await sessionCookie("viewer"))).not.toContain('class="alarm');

    // Once it is answered, it goes on.
    const { questions } = (await api<IssueDetail>("GET", `/${asking}`)).body;
    const { id, as_of } = questions[0]!;
    await browserPost(`/issues/${asking}/comments`, owner.cookie, {
      csrf: owner.csrf,
      decides: "1",
      reply_to: id,
      as_of,
      body: "Cut it",
    });
    expect((await screen("/")).match(/class="alarm yours"/g)).toHaveLength(1);
  });

  it("is written down as one from the start when the owner does so", async () => {
    const values = { csrf: owner.csrf, project: "Harbour", title: "Water in the hold", priority: "urgent" };
    expect((await browserPost("/issues/new", owner.cookie, values)).status).toBe(303);
    expect(await lineOn("/search")).toContain("Water in the hold");
  });
});
