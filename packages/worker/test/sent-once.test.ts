/** A form whose answer was lost on the way is sent again: what it makes is made once. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { loadConfig } from "../src/core/env.ts";
import { cleanup } from "../src/cron.ts";
import { sessionCookie } from "./support/helpers.ts";
import { begin, guest, issue, json, owner, page, send } from "./support/project.ts";
import { env } from "./support/runtime.ts";

beforeAll(async () => {
  await begin();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
});

const KEY = "0123456789abcdefghij";
let n = 0;
/** A key as the frame makes one: another for each send. */
const key = () => `${KEY}${String(++n).padStart(4, "0")}`;

const commentsOf = async (id: string): Promise<{ body: string }[]> =>
  (
    await env.DB.prepare("select body from comments where artifact_id = ? order by created_at")
      .bind(id)
      .all<{ body: string }>()
  ).results;
const count = async (table: string, where = "1"): Promise<number> =>
  (await env.DB.prepare(`select count(*) n from ${table} where ${where}`).first<{ n: number }>())!.n;

describe("a form that is sent twice with the same key", () => {
  it("makes one comment on a page, and leads to the same place both times", async () => {
    const boat = await page("Harbor", "Boat");
    const once = key();
    const first = await send(`/a/${boat}/comments`, { body: "Which red?", quote: "Boat", once });
    const again = await send(`/a/${boat}/comments`, { body: "Which red?", quote: "Boat", once });
    expect([first.status, again.status]).toEqual([303, 303]);
    expect(first.to).toMatch(/^\/a\/\w+\?comments=1&thread=\w+$/);
    expect(again.to).toBe(first.to);
    expect(await count("comments", `artifact_id = '${boat}'`)).toBe(1);
    // A reply in the thread, too.
    const thread = new URL(first.to, "http://x").searchParams.get("thread")!;
    const reply = { body: "Vermilion.", reply_to: thread, back: `/a/${boat}?thread=${thread}`, once: key() };
    expect((await send(`/a/${boat}/comments`, reply)).to).toBe((await send(`/a/${boat}/comments`, reply)).to);
    expect(await count("comments", `artifact_id = '${boat}'`)).toBe(2);
  });

  it("makes one comment on an issue, one issue, one page and one wish", async () => {
    const crane = await issue("Harbor", "Repair the crane");
    const said = { body: "Oil it first.", once: key() };
    const [one, two] = [await send(`/issues/${crane}/comments`, said), await send(`/issues/${crane}/comments`, said)];
    expect(one.to).toMatch(/^\/issues\/HAR-\d+#c-\w+$/);
    expect(two.to).toBe(one.to);
    expect(await count("issue_comments", `body = 'Oil it first.'`)).toBe(1);

    const buoys = { project: "Harbor", title: "Count the buoys", once: key() };
    const [made, madeAgain] = [await send("/issues/new", buoys), await send("/issues/new", buoys)];
    expect(made.to).toMatch(/^\/issues\/HAR-\d+$/);
    expect(madeAgain.to).toBe(made.to);
    expect(await count("issues", `title = 'Count the buoys'`)).toBe(1);

    const lighthouse = { project: "Harbor", title: "Lighthouse", once: key() };
    const [begun, begunAgain] = [await send("/new", lighthouse), await send("/new", lighthouse)];
    expect(begun.to).toMatch(/^\/a\/\w+\/edit$/);
    expect(begunAgain.to).toBe(begun.to);
    expect(await count("artifacts", `title = 'Lighthouse'`)).toBe(1);

    // And one sentence for the next agent, which would read two of them as two wishes.
    const wish = { text: "Show the tides first.", once: key() };
    const [wished, wishedAgain] = [
      await send("/p/Harbor/front/wishes", wish),
      await send("/p/Harbor/front/wishes", wish),
    ];
    expect([wished.status, wishedAgain.to]).toEqual([303, wished.to]);
    expect(await count("front_wishes", `text = 'Show the tides first.'`)).toBe(1);
  });

  it("makes it twice without a key, as a form without a script sends it, and with another key", async () => {
    const boat = await page("Harbor", "Sail");
    await send(`/a/${boat}/comments`, { body: "Me too." });
    await send(`/a/${boat}/comments`, { body: "Me too." });
    await send(`/a/${boat}/comments`, { body: "Me too.", once: key() });
    await send(`/a/${boat}/comments`, { body: "Me too.", once: key() });
    // What is no key (too short, other signs) counts as none.
    await send(`/a/${boat}/comments`, { body: "Me too.", once: "1" });
    await send(`/a/${boat}/comments`, { body: "Me too.", once: "1" });
    expect((await commentsOf(boat)).length).toBe(6);
  });

  it("does not take the key of a send that was refused, or that of somebody else", async () => {
    const boat = await page("Harbor", "Mast");
    const once = key();
    expect((await send(`/a/${boat}/comments`, { body: " ", once })).status).toBe(400);
    expect((await send(`/a/${boat}/comments`, { body: "It is tall.", once })).status).toBe(303);
    expect((await commentsOf(boat)).map(({ body }) => body)).toEqual(["It is tall."]);
    // Whoever has the same key by chance, or has read it somewhere, makes their own and is not led to the other's.
    const theirs = await send(`/a/${boat}/comments`, { body: "How tall?", once }, guest);
    expect(theirs.status).toBe(303);
    expect((await commentsOf(boat)).length).toBe(2);
    // A person's key is theirs in each of their browsers.
    const elsewhere = await sessionCookie({ userId: owner.userId });
    const again = await send(`/a/${boat}/comments`, { body: "It is tall.", once }, elsewhere);
    expect(again.status).toBe(303);
    expect((await commentsOf(boat)).length).toBe(2);
  });

  it("says that the first one is still on its way, when that has no answer yet, and takes it anew a minute later", async () => {
    const boat = await page("Harbor", "Keel");
    const once = key();
    const at = new Date().toISOString();
    await env.DB.prepare("insert into sends (id, user_id, created_at) values (?, ?, ?)")
      .bind(once, owner.userId, at)
      .run();
    const early = await send(`/a/${boat}/comments`, { body: "Is it lead?", once });
    expect(early.status).toBe(409);
    expect(early.text).toContain("on its way");
    expect((await commentsOf(boat)).length).toBe(0);
    // The first one has made its answer meanwhile.
    await env.DB.prepare("update sends set answer = ? where id = ?").bind(`/a/${boat}?thread=x`, once).run();
    expect((await send(`/a/${boat}/comments`, { body: "Is it lead?", once })).to).toBe(`/a/${boat}?thread=x`);
    // One that never made an answer has failed.
    const lost = key();
    const before = new Date(Date.now() - 61_000).toISOString();
    await env.DB.prepare("insert into sends (id, user_id, created_at) values (?, ?, ?)")
      .bind(lost, owner.userId, before)
      .run();
    expect((await send(`/a/${boat}/comments`, { body: "Is it lead?", once: lost })).status).toBe(303);
    expect((await commentsOf(boat)).length).toBe(1);
  });

  it("is forgotten by the daily cleanup after a day", async () => {
    const boat = await page("Harbor", "Oar");
    const once = key();
    await send(`/a/${boat}/comments`, { body: "Ash wood.", once });
    expect(await count("sends", `id = '${once}'`)).toBe(1);
    await cleanup(env, loadConfig(env), new Date(Date.now() + 23 * 36e5));
    expect(await count("sends", `id = '${once}'`)).toBe(1);
    await cleanup(env, loadConfig(env), new Date(Date.now() + 25 * 36e5));
    expect(await count("sends", `id = '${once}'`)).toBe(0);
  });
});
