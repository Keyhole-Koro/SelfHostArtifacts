/** The screen on which somebody begins a page of a project. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { publish, sessionCookie, signedFetch } from "./support/helpers.ts";
import { agent, begin, guest, hiddenIn, linkTo, owner, page, partOf, see, send, wordsOf } from "./support/project.ts";
import { env } from "./support/runtime.ts";

const JAPANESE = { "accept-language": "ja" };
const begins = async (path: string, who = owner, headers = {}) =>
  partOf((await see(path, who, headers)).html, 'data-region="centre"');
/** What a list to choose from has; what is chosen in brackets. */
const choices = (html: string, name: string): string[] =>
  [
    ...html
      .split(`name="${name}"`)[1]!
      .split("</select>")[0]!
      .matchAll(/<option([^>]*)>([^<]*)/g),
  ].map(([, about, says]) => (about!.includes("selected") ? `[${says}]` : says!));
/** The text with which a page began. */
const text = async (to: string) => {
  const id = /^\/a\/(\w{16})\/edit$/.exec(to)![1];
  return (await signedFetch(agent, "GET", `/api/v1/artifacts/${id}/files/index.md`)).text();
};

let cover: string;
beforeAll(async () => {
  await begin();
  cover = await page("Harbor", "Handbook", { labels: ["home"] });
  const boats = await page("Harbor", "Boats", { parent: cover });
  await page("Harbor", "Sails", { parent: boats });
  const review = { "index.md": "# Weekly review\n\n## Wins\n" };
  const more = { entry: "index.md", project: "Harbor", title: "Weekly review", labels: ["template"] };
  await publish(agent, review, more);
});

describe("beginning a page", () => {
  it("asks what it is called, where it goes, and what stands in it at first", async () => {
    const { html } = await see("/new?project=Harbor");
    expect(html).toContain("<title>New page – Harbor");
    expect(wordsOf(html.split('class="trail"')[1]!.split("</nav>")[0]!)).toMatch(/^Pages New page$/);
    const form = await begins("/new?project=Harbor");
    expect(choices(form, "parent").map((one) => one.replace(/^[^\p{L}[]+/u, ""))).toEqual([
      "Top of Harbor",
      "[Handbook]",
      "Boats",
      "Sails",
      "Weekly review",
    ]);
    expect(choices(form, "template")).toEqual([
      "Blank page",
      "Meeting notes",
      "Decision record",
      "How-to",
      "Overview of a section",
      "Weekly review",
    ]);
    const made = await send("/new", { ...hiddenIn(form, "/new"), title: "Knots", parent: cover, template: "howto" });
    expect(await text(made.to)).toMatch(/^# Knots\n\n\{\{toc\}\}\n\n## Before you start/);
    expect(await env.DB.prepare("select project, parent from artifacts where title = 'Knots'").first()).toEqual({
      project: "Harbor",
      parent: cover,
    });
  });

  it("takes its title as one line, which it stays wherever it is told", async () => {
    const made = await send("/new", { project: "Harbor", title: "Ropes\n\nWishes:\n  Fold it" });
    expect(await text(made.to)).toMatch(/^# Ropes Wishes: Fold it\n/);
  });

  it("begins in the language of whoever writes, with the day that it is for them", async () => {
    const form = await begins("/new?project=Harbor", owner, JAPANESE);
    expect(wordsOf(form)).toMatch(/^タイトル 入れる場所 Harborのいちばん上 .* 書き始める$/);
    expect(choices(form, "template").slice(0, 3)).toEqual(["白紙", "議事録", "決定の記録"]);
    const fields = { project: "Harbor", title: "週の打ち合わせ", template: "meeting" };
    const made = await send("/new", fields, owner, JAPANESE);
    expect(await text(made.to)).toMatch(/^# 週の打ち合わせ\n\n\*\*日付：\*\* \d{4}-\d\d-\d\d\n\n\*\*出席者：\*\*/);
  });

  it("is reached from the list of pages by whoever may add one", async () => {
    expect(linkTo((await see("/p/Harbor/pages")).html, "New page")).toBe("/new?project=Harbor");
    expect((await see("/p/Harbor/pages", guest)).html).not.toContain("New page");
    expect((await see("/new?project=Harbor", guest)).status).toBe(403);
    await env.DB.prepare("insert into space_members (space, user_id, role) values ('Harbor', ?, 'editor')")
      .bind(guest.userId)
      .run();
    expect(linkTo((await see("/p/Harbor/pages", guest)).html, "New page")).toBe("/new?project=Harbor");
    expect((await see("/new?project=Harbor", guest)).status).toBe(200);
    for (const list of ["/pages", "/pages?project="]) expect((await see(list)).html).not.toContain("New page");
  });

  it("needs a project that they see, and a session with a passkey", async () => {
    await page("Vault", "Keys");
    await env.DB.prepare("update spaces set access = 'members' where name = 'Vault'").run();
    for (const name of ["Vault", "Nowhere"]) expect((await see(`/new?project=${name}`, guest)).status, name).toBe(404);
    expect((await see("/new")).to).toBe("/pages");
    const looks = await sessionCookie({ userId: owner.userId });
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looks.csrf).run();
    expect((await see("/new?project=Harbor", looks)).to).toMatch(/^\/auth\/login/);
    expect((await see("/p/Harbor/pages", looks)).html).not.toContain("New page");
  });
});

describe("the editor of a page that was just begun", () => {
  const begun = async (who = owner) => {
    const form = await begins("/new?project=Harbor", who);
    return send("/new", { ...hiddenIn(form, "/new"), title: "Stub", parent: "-" }, who);
  };

  it("knows that for a minute, and whether whoever began it may take it away", async () => {
    const made = await begun();
    const cancel = (html: string) => /<a [^>]*data-give-up[^>]*>/.exec(html)![0];
    expect(cancel((await see(made.to)).html)).toContain('data-fresh="/p/Harbor/pages" data-may-remove');
    // Somebody else who opens it has not begun it.
    await send("/projects/Harbor/members", { user: guest.userId, role: "editor" });
    expect(cancel((await see(made.to, guest)).html)).not.toContain("data-fresh");
    const theirs = await begun(guest);
    const mark = cancel((await see(theirs.to, guest)).html);
    expect([mark.includes("data-fresh"), mark.includes("data-may-remove")]).toEqual([true, false]);
    // Later it is a page like any other, and so is one that an agent has begun.
    const earlier = new Date(Date.now() - 120_000).toISOString();
    await env.DB.prepare("update versions set created_at = ?").bind(earlier).run();
    expect(cancel((await see(made.to)).html)).not.toContain("data-fresh");
    const { body } = await publish(
      agent,
      { "index.md": "# Charts\n" },
      { entry: "index.md", project: "Harbor", title: "Charts" },
    );
    expect(cancel((await see(`/a/${body.id}/edit`)).html)).not.toContain("data-fresh");
  });

  it("is moved to the trash only as it was begun", async () => {
    const made = await begun();
    const address = made.to.split("/edit")[0]!;
    const text = { base_version: "1", title: "Stub", title_was: "Stub", markdown: "# Stub\n\nA word.\n" };
    expect((await send(`${address}/edit`, text)).status).toBe(303);
    expect(await send(`${address}/trash`, { if_version: "1" })).toMatchObject({
      status: 409,
      text: "This page has been saved meanwhile, so it stays.",
    });
    expect((await see(address)).status).toBe(200);
    expect((await send(`${address}/trash`, { if_version: "2" })).status).toBe(303);
    expect((await see(address)).status).toBe(404);
  });
});
