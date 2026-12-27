/** The settings: their parts, who has them, what is brought back from the trash, and the log. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { run, sql } from "../src/core/sql.ts";
import { browserPost, ORIGIN, publish, signedFetch } from "./support/helpers.ts";
import {
  agent,
  begin,
  did,
  guest,
  issue,
  json,
  owner,
  page,
  partOf,
  read,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

const JAPANESE = { "accept-language": "ja" };
const heading = (html: string) => wordsOf(`>${partOf(html, 'data-region="centre"').split(/<\/?h2>/)[1]}`);
const toast = (html: string) => wordsOf(partOf(html, 'class="toast"'));

/** Each part of the site's settings, and what it is called. */
const PARTS = {
  "/account": ["Account", "アカウント"],
  "/settings/people": ["People", "人"],
  "/settings/devices": ["Computers", "パソコン"],
  "/settings/design": ["How pages look", "ページの書き方"],
  "/settings/secrets": ["Secrets", "秘密の受け渡し"],
  "/settings/external": ["Outside contacts", "外部との通信"],
  "/settings/search": ["Search", "検索"],
  "/settings/trash": ["Trash", "ゴミ箱"],
  "/settings/log": ["Log", "記録"],
};

beforeAll(begin);

describe("the settings", () => {
  it("are a screen for each part, in the reader's language, with the list of all of them beside it", async () => {
    await page("Harbor", "Tide tables");
    for (const [path, [english, japanese]] of Object.entries(PARTS)) {
      const [en, ja] = [await see(path), await see(path, owner, JAPANESE)];
      expect([en.status, heading(en.html), heading(ja.html)], path).toEqual([200, english, japanese]);
      const list = partOf(en.html, 'data-region="left"');
      expect([...list.matchAll(/href="([^"]+)"/g)].map(([, href]) => href)).toEqual([
        ...Object.keys(PARTS),
        "/projects/Harbor",
      ]);
      expect(/href="([^"]+)"[^>]* aria-current="true"/.exec(list)?.[1], path).toBe(path);
    }
    expect(heading((await see("/projects/Harbor", owner, JAPANESE)).html)).toBe("Harbor");
  });

  it("begin with the list on a phone, and with the account beside it elsewhere", async () => {
    const begins = await see("/settings");
    expect(heading(begins.html)).toBe("Account");
    expect(begins.html).toContain('class="proj listed at-list');
    expect((await see("/account")).html).toContain('class="proj listed has-left"');
  });

  it("are only an account for a guest, who can find nothing else there", async () => {
    for (const path of ["/settings", "/account"]) {
      const { status, html } = await see(path, guest);
      expect([status, heading(html)]).toEqual([200, "Account"]);
      expect(html).not.toContain('data-region="left"');
      expect(html).not.toContain('href="/settings/');
    }
    for (const path of [...Object.keys(PARTS).slice(1), "/projects/Harbor"])
      expect((await see(path, guest)).status, path).toBe(403);
  });

  it("say what was done, to whoever did it and to nobody else", async () => {
    const { to } = await send("/account/name", { name: "Mika" });
    expect(to).toBe(`/account?${did("renamed")}`);
    expect(toast((await see(to)).html)).toBe("Name saved");
    expect(toast((await see(to, owner, JAPANESE)).html)).toBe("名前を保存しました");
    expect(toast((await see(to, guest)).html)).toBe("");
    expect(toast((await see(`/account?${did("constructor")}`)).html)).toBe("");
  });

  it("show a new invite on a screen of its own, and cancel each one that nobody has taken up alone", async () => {
    const people = async () => (await see("/settings/people")).html;
    const cancels = (html: string) => [...html.matchAll(/action="(\/settings\/invites\/[0-9a-f]{64}\/revoke)"/g)];
    expect(read(await people(), "centre")).not.toContain("Not used yet");
    const made = await browserPost("/settings/invites", owner.cookie, { csrf: owner.csrf });
    const { html } = await see(made.headers.get("location")!);
    expect([made.status, heading(html)]).toEqual([303, "Invite link"]);
    const [link] = new RegExp(`${ORIGIN}/invite/[A-Za-z0-9_-]{40,}`).exec(html)!;
    expect(html).toContain(`data-copy="${link}"`);
    // A second one, a day later: each has a line that says until when it works, and its own button.
    await run(env.DB, sql`update invites set expires_at = ${new Date(Date.now() + 6 * 864e5).toISOString()}`);
    await send("/settings/invites");
    const both = await people();
    expect(read(both, "centre").match(/Invite link Not used yet Until \w{3} \d+(, \d{4})? \d+:\d\d/g)).toHaveLength(2);
    expect(cancels(both)).toHaveLength(2);
    // The one that was made last goes, and the first one still works.
    const { to } = await send(cancels(both)[1]![1]!);
    expect(toast((await see(to)).html)).toBe("The link does not work any more");
    expect(toast((await see(to, owner, JAPANESE)).html)).toBe("招待リンクを無効にしました");
    expect(cancels(await people())).toEqual([cancels(both)[0]]);
    expect((await see(new URL(link).pathname, guest)).status).toBe(200);
    // Whoever presses the same button on a screen that is still open is told that it is gone already.
    const late = await send(cancels(both)[1]![1]!);
    expect([late.status, late.text]).toEqual([409, expect.stringContaining("was used or cancelled")]);
    await send(cancels(both)[0]![1]!);
    expect(read(await people(), "centre")).not.toContain("Not used yet");
  });
});

describe("the trash", () => {
  it("has pages and issues, what was deleted last first, and gives back each of them", async () => {
    const [plan, key] = [await page("Pier", "The plan"), await issue("Pier", "Paint the rail", { key: "PIE" })];
    const yesterday = new Date(Date.now() - 864e5).toISOString();
    await run(env.DB, sql`update artifacts set deleted_at = ${yesterday} where id = ${plan}`);
    await send(`/issues/${key}/delete`);
    const { html } = await see("/settings/trash");
    const there = read(html, "centre");
    expect(there.indexOf(`${key} Paint the rail`)).toBeLessThan(there.indexOf("The plan"));

    const [issues, pages] = ["issues", "pages"].map(
      (kind) => new RegExp(`action="(/settings/trash/${kind}/[^/"]+/restore)"`).exec(html)![1]!,
    );
    const page_ = await see((await send(pages!)).to);
    expect(partOf(page_.html, 'class="toast"')).toContain(`The page is back</span></p><a href="/a/${plan}">Open</a>`);
    expect(read(page_.html, "centre")).not.toContain("The plan");
    const issue_ = await see((await send(issues!)).to, owner, JAPANESE);
    expect(partOf(issue_.html, 'class="toast"')).toContain(
      `課題を元に戻しました</span></p><a href="/issues/${key}">開く</a>`,
    );
    expect(read(issue_.html, "centre")).toContain("ゴミ箱は空です。");
    expect((await see(`/issues/${key}`)).status).toBe(200);
  });

  it("gives a page back with the pages that stood under it, where they still are as it left them", async () => {
    const parentOf = async (id: string) =>
      ((await (await signedFetch(agent, "GET", `/api/v1/artifacts/${id}`)).json()) as { parent: string | null }).parent;
    const guide = await page("Dock", "Guide");
    const boat = await page("Dock", "Boat", { parent: guide });
    const [tides, knots, sails] = [
      await page("Dock", "Tides", { parent: boat }),
      await page("Dock", "Knots", { parent: boat }),
      await page("Dock", "Sails", { parent: boat }),
    ];
    const charts = await page("Dock", "Charts", { parent: tides });
    await send(`/a/${boat}/trash`);
    expect([await parentOf(tides), await parentOf(knots), await parentOf(charts)]).toEqual([guide, guide, tides]);
    // Meanwhile one of them is put elsewhere, and one goes to the trash itself: those stay where they are.
    await json("PATCH", `/api/v1/artifacts/${knots}`, { parent: tides });
    await send(`/a/${sails}/trash`);
    await send(`/settings/trash/pages/${boat}/restore`);
    expect(await parentOf(boat)).toBe(guide);
    expect([await parentOf(tides), await parentOf(knots), await parentOf(charts)]).toEqual([boat, tides, tides]);
    // It went to the trash from where it had moved up to, and that is where it comes back.
    await send(`/settings/trash/pages/${sails}/restore`);
    expect(await parentOf(sails)).toBe(guide);

    // At the top of a project, and when an agent has moved it to the trash, it is the same.
    const log = await page("Wharf", "Log");
    const days = [await page("Wharf", "Monday", { parent: log }), await page("Wharf", "Tuesday", { parent: log })];
    await signedFetch(agent, "DELETE", `/api/v1/artifacts/${log}`);
    expect([await parentOf(days[0]!), await parentOf(days[1]!)]).toEqual([null, null]);
    await send(`/settings/trash/pages/${log}/restore`);
    expect([await parentOf(log), await parentOf(days[0]!), await parentOf(days[1]!)]).toEqual([null, log, log]);
    // Twice in a row, each time what stood there then.
    await send(`/a/${days[1]!}/trash`);
    await send(`/a/${log}/trash`);
    await send(`/settings/trash/pages/${log}/restore`);
    await send(`/settings/trash/pages/${days[1]!}/restore`);
    expect([await parentOf(days[0]!), await parentOf(days[1]!)]).toEqual([log, log]);
    // Whoever sends the same once more puts nothing under it that was taken out since.
    await send(`/a/${log}/trash`);
    await send(`/settings/trash/pages/${log}/restore`);
    await json("PATCH", `/api/v1/artifacts/${days[0]!}`, { parent: null });
    await send(`/settings/trash/pages/${log}/restore`);
    expect([await parentOf(log), await parentOf(days[0]!), await parentOf(days[1]!)]).toEqual([null, null, log]);
  });

  it("takes the id in a page's address for a name and nothing else, on the way back to that page", async () => {
    const other = await page("Wharf", "Ropes");
    // Signs that mean something in a pattern: the way back is the trash, as for every address that is not the page's.
    for (const id of ["x)", "(", ".*", `x|a/${other}`]) {
      const sent = await send(`/settings/trash/pages/${encodeURIComponent(id)}/restore`, { back: `/a/${other}` });
      expect([id, sent.status, sent.to.split("?")[0]]).toEqual([id, 303, "/settings/trash"]);
    }
    const mine = await page("Wharf", "Nets");
    await send(`/a/${mine}/trash`);
    const sent = await send(`/settings/trash/pages/${mine}/restore`, { back: `/a/${mine}?about=1` });
    expect(sent.to).toBe(`/a/${mine}?about=1`);
  });

  it("knows what is not there any more", async () => {
    expect(await send("/settings/trash/issues/0000000000000000/restore")).toMatchObject({
      status: 404,
      text: "There is no such issue any more.",
    });
  });
});

describe("the log", () => {
  /** Its lines, as a person reads them, without the time. */
  const lines = (html: string) =>
    partOf(html, 'data-region="centre"')
      .split("<li>")
      .slice(1)
      .map((line) => wordsOf(`>${line.split("</li>")[0]!.replace(/<time[^>]*>[^<]*<\/time>/g, "")}`));

  it("says what was done to what, with a way there as long as it is there", async () => {
    await run(env.DB, sql`delete from audit_events`);
    const [chart, old] = [await page("Harbor", "Star chart"), await page("Harbor", "Old chart")];
    await run(env.DB, sql`update artifacts set deleted_at = '2027-01-02T00:00:00.000Z' where id = ${old}`);
    const key = await issue("Harbor", "Mend the net", { key: "HAR" });
    await send(`/issues/${key}/delete`);
    await send("/projects/Harbor/members", { user: guest.userId, role: "editor" });
    await json("POST", "/api/v1/secrets", { label: "Key of the shed" });
    await run(
      env.DB,
      sql`insert into audit_events (id, event_at, request_id, actor_type, action, target_type, result, ip_address)
        values ('old', '2026-06-01T00:00:00.000Z', 'r', 'anonymous', 'of.another.version', 'thing', 'denied', '203.0.113.9')`,
    );
    const { html } = await see("/settings/log");
    expect(lines(html).sort()).toEqual([
      "Deleted an issue HAR-1 Mika",
      "Made a link for a secret Key of the shed laptop",
      "Made somebody a member Harbor : Viewer Mika",
      "Published a page Old chart laptop",
      "Published a page Star chart laptop",
      "of.another.version Refused Somebody who is not signed in 203.0.113.9",
    ]);
    expect(html).toContain(`href="/a/${chart}"`);
    expect(html).not.toContain(`href="/a/${old}"`);
    expect(html).toContain('href="/p/Harbor"');
    expect(lines((await see("/settings/log", owner, JAPANESE)).html)).toContain(
      "ページを公開しました Star chart laptop",
    );
  });

  it("goes on to what is older, also where many things happened at once", async () => {
    await run(env.DB, sql`delete from audit_events`);
    await run(
      env.DB,
      sql`with recursive n(i) as (select 1 union all select i + 1 from n where i < 120)
        insert into audit_events (id, event_at, request_id, actor_type, actor_label, action, target_type, result)
        select printf('%03d', i), '2026-06-01T00:00:00.000Z', 'r', 'device', printf('No. %03d', i), 'auth.login', 'user', 'success' from n`,
    );
    const seen: string[] = [];
    let path: string | undefined = "/settings/log";
    for (let i = 0; path && i < 4; i++) {
      const { html } = await see(path);
      seen.push(...lines(html));
      path = /href="(\/settings\/log\?before=[^"]+)"/.exec(html)?.[1];
    }
    expect(seen.length).toBe(120);
    expect(new Set(seen).size).toBe(120);
  });

  it("keeps an invite to itself", async () => {
    await run(env.DB, sql`delete from audit_events`);
    const shown = await see((await send("/settings/invites")).to);
    const token = /\/invite\/([A-Za-z0-9_-]+)/.exec(shown.html)![1]!;
    const { html } = await see("/settings/log");
    expect(lines(html)).toEqual(["Made an invite link Mika"]);
    expect(html).not.toContain(token);
    const { results } = await env.DB.prepare("select metadata from audit_events").all<{ metadata: string | null }>();
    expect(JSON.stringify(results)).not.toContain(token);
  });
});

describe("pages that reach other sites", () => {
  it("are listed with those sites, and can be stopped", async () => {
    const files = { "index.html": "x" };
    const { body } = await publish(agent, files, {
      title: "Tides",
      allow_connect: ["api.example.com", "tides.example"],
    });
    const { html } = await see("/settings/external");
    expect(read(html, "centre")).toContain("Tides api.example.com tides.example");
    const { to } = await send(`/settings/connect/${body.id}/revoke`);
    const after = await see(to);
    expect(toast(after.html)).toBe("The page cannot reach other sites any more");
    expect(read(after.html, "centre")).toContain("No page talks to other sites.");
    expect(
      await env.DB.prepare("select allow_connect from versions where artifact_id = ?")
        .bind(body.id)
        .first("allow_connect"),
    ).toBeNull();
  });
});
