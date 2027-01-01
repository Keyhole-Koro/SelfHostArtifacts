/** The settings of a project: what it is about, who sees it, its issues, milestones, and repositories on GitHub. */
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { first, run, sql } from "../src/core/sql.ts";
import { ORIGIN } from "./support/helpers.ts";
import { begin, guest, hiddenIn, issue, owner, page, partOf, read, see, send, wordsOf } from "./support/project.ts";
import { env, SELF } from "./support/runtime.ts";

const JAPANESE = { "accept-language": "ja" };
const toast = (html: string) => wordsOf(partOf(html, 'class="toast"'));
/** A section of the screen, as a person reads it. */
const section = (html: string, id: string) => wordsOf(html.split(`<section id="${id}"`)[1]!.split("</section>")[0]!);

beforeAll(async () => {
  await begin();
  await page("Pier", "Tide tables");
});

describe("what a project is", () => {
  const kept = () =>
    first<{ description: string | null; access: string }>(
      env.DB,
      sql`select description, access from spaces where name = 'Pier'`,
    );

  it("says who reads what the owner writes about it", async () => {
    const settings = async (headers = {}) => read((await see("/projects/Pier", owner, headers)).html, "centre");
    expect(await settings()).toContain("Agents read this before they change");
    expect(await settings(JAPANESE)).toContain("画面を変える前にこれを読みます。");
  });

  it("is changed one thing at a time: what it is about, and who sees it", async () => {
    let { to } = await send("/projects/Pier", { description: "Boats and berths" });
    expect(toast((await see(to)).html)).toBe("Saved");
    expect(await kept()).toEqual({ description: "Boats and berths", access: "everyone" });

    ({ to } = await send("/projects/Pier", { access: "members" }));
    expect(toast((await see(to, owner, JAPANESE)).html)).toBe("メンバーだけが見られるようにしました");
    expect(await kept()).toEqual({ description: "Boats and berths", access: "members" });
    expect((await see("/p/Pier", guest)).status).toBe(404);

    await send("/projects/Pier", { description: " " });
    expect(await kept()).toEqual({ description: null, access: "members" });
    ({ to } = await send("/projects/Pier", { access: "everyone" }));
    expect(toast((await see(to)).html)).toBe("Everybody sees it now");
    expect((await send("/projects/Pier", { access: "nobody" })).status).toBe(400);
  });

  it("has members, who may read or edit", async () => {
    const people = async () => read((await see("/projects/Pier")).html, "centre");
    expect(await people()).toContain("No members yet.");
    let { to } = await send("/projects/Pier/members", { user: guest.userId, role: "viewer" });
    expect(toast((await see(to)).html)).toBe("Viewer is a member");
    expect(await people()).toContain("Viewer Reads");
    expect(await people()).toContain("Everybody whom you have invited is a member.");

    // The card beside the name lets them edit, and takes them out again.
    await send("/projects/Pier/members", { user: guest.userId, role: "editor" });
    expect(await people()).toContain("Viewer Reads and edits");
    ({ to } = await send("/projects/Pier/members/remove", { user: guest.userId }));
    expect(toast((await see(to, owner, JAPANESE)).html)).toBe("Viewerをメンバーから外しました");
    expect(await people()).toContain("No members yet.");
  });

  it("says what is wrong in the reader's words", async () => {
    const wrong = { user: owner.userId, role: "editor" };
    const [en, ja] = [
      await send("/projects/Pier/members", wrong),
      await send("/projects/Pier/members", wrong, owner, JAPANESE),
    ];
    expect([en.status, en.text]).toEqual([400, "Choose one of the people you invited."]);
    expect([ja.status, ja.text]).toEqual([400, "招待した人の中から選んでください。"]);
  });
});

describe("the issues of a project", () => {
  it("begin with a key, which no other project has", async () => {
    await page("Lighthouse", "Lamps");
    const before = (await see("/projects/Lighthouse")).html;
    expect(before).toContain('name="key" value="LIG"');
    expect(before).not.toContain('<section id="milestones"');
    expect(before).not.toContain('<section id="github"');
    const { to } = await send("/projects/Lighthouse/issues", { key: "lig" });
    const { html } = await see(to);
    expect(toast(html)).toBe("The issues can begin");
    expect(section(html, "issues")).toContain("They are called LIG-1, LIG-2 and so on. 0 open");
    expect(html).toContain('href="/p/Lighthouse/issues"');

    await page("Lagoon", "Depths");
    for (const [form, says] of [
      [{ key: "LIG" }, "その記号は、別のプロジェクトが使っています。別の記号にしてください。"],
      [{ key: "1" }, "記号は、英字で始まる2〜10文字の英数字にしてください。"],
    ] as const)
      expect((await send("/projects/Lagoon/issues", form, owner, JAPANESE)).text).toBe(says);
  });

  it("lead to milestones, which are renamed, closed, opened again and deleted", async () => {
    await page("Slipway", "Plans");
    await send("/projects/Slipway/issues", { key: "SLI" });
    const at = "/projects/Slipway/milestones";
    const now = async () => section((await see("/projects/Slipway")).html, "milestones");
    expect(await now()).toContain("None yet.");
    const next = new Date().getUTCFullYear() + 1; // of a day of this year, the year is not said
    let { to } = await send(at, { name: "First light", due: `${next}-03-01` });
    expect(toast((await see(to)).html)).toBe("Milestone saved");
    expect(await now()).toContain(`First light Due Mar 1, ${next}`);

    await issue("Slipway", "Mend the lamp", { milestone: "First light" });
    expect(await now()).toContain(`First light 0 of 1 done Due Mar 1, ${next}`);
    await send(at, { name: "First light", rename: "Lamp on", due: "" });
    expect(await now()).toContain("Lamp on 0 of 1 done Change");

    ({ to } = await send(at, { name: "Lamp on", closed: "1" }));
    expect(toast((await see(to)).html)).toBe("Milestone closed");
    expect(await now()).toContain("Lamp on Closed");
    ({ to } = await send(at, { name: "Lamp on", closed: "0" }));
    expect(toast((await see(to)).html)).toBe("Milestone open again");

    await send(at, { name: "Second light" });
    expect((await send(at, { name: "Second light", rename: "Lamp on" }, owner, JAPANESE)).text).toBe(
      "同じ名前のマイルストーンが、もうあります。",
    );
    const { id } = hiddenIn((await see("/projects/Slipway")).html, `${at}/delete`);
    ({ to } = await send(`${at}/delete`, { id: id! }));
    expect(toast((await see(to)).html)).toBe("Milestone deleted");
    const left = await now();
    expect(["Lamp on", "Second light"].filter((name) => left.includes(name))).toHaveLength(1);
  });

  it("are moved by GitHub, once the owner has connected a repository", async () => {
    await page("Dock", "Plans");
    expect((await send("/projects/Dock/hooks", { source: "x/dock", of: "this" })).status).toBe(404);
    await send("/projects/Dock/issues", { key: "DOC" });
    const github = async () => section((await see("/projects/Dock")).html, "github");
    expect(await github()).toContain("(DOC-12)");
    expect((await send("/projects/Dock/hooks", { source: "no repository", of: "this" }, owner, JAPANESE)).text).toBe(
      "リポジトリは、my-org/appかmy-orgの形で書いてください。",
    );
    const { to } = await send("/projects/Dock/hooks", { source: "https://github.com/x/dock.git", of: "this" });
    const { html } = await see(to);
    expect(toast(html)).toBe("Connected with x/dock");
    expect(await github()).toContain("x/dock Issues of this project Nothing heard from GitHub yet");
    // Its address and secret are there to be copied. Nothing counts there without that secret.
    const [, path, id] = /data-copy="http:\/\/[^"]+(\/hooks\/github\/([a-z0-9]+))"/.exec(html)!;
    const ping = await SELF.fetch(`${ORIGIN}${path}`, {
      method: "POST",
      body: "{}",
      headers: { "x-github-event": "ping" },
    });
    expect([ping.status, ((await ping.json()) as { error: { code: string } }).error.code]).toEqual([
      401,
      "bad_signature",
    ]);
    const end = await see((await send("/projects/Dock/hooks/end", { id: id! })).to);
    expect(toast(end.html)).toBe("Disconnected");
    expect(end.html).not.toContain(path);

    // One for every project is shown at each of them.
    await send("/projects/Dock/hooks", { source: "x", of: "all" });
    expect(section((await see("/projects/Slipway")).html, "github")).toContain("x Issues of every project");
    await run(env.DB, sql`delete from issue_hooks`);
  });
});

it("the old address of these settings leads to where they are now", async () => {
  expect((await see("/issues/settings?project=Pier")).to).toBe("/projects/Pier");
  expect((await see("/issues/settings")).to).toBe("/settings");
});
