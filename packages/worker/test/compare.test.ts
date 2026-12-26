/** What became of a text: how it is drawn, and the screen that sets two versions of a page against each other. */
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { drawChanges } from "../src/ui/changes.ts";
import { publish } from "./support/helpers.ts";
import { agent, begin, guest, owner, partOf, see, wordsOf } from "./support/project.ts";
import { env } from "./support/runtime.ts";

const JA = { "accept-language": "ja" };
const lines = (n: number, name = "line"): string[] => Array.from({ length: n }, (_, i) => `${name} ${i + 1}`);

describe("changes in a text", () => {
  /** Without what is the same for all of them. */
  const drawn = (before: string[], after: string[]): string =>
    String(drawChanges(before.join("\n"), after.join("\n"), "en")).slice('<div class="diff">'.length, -"</div>".length);

  it("stand between the lines that stay", () => {
    expect(drawn(["one", "two", "", "three"], ["one", "2", "", "three"])).toBe(
      "<p>one\n</p><del>two</del><ins>2</ins><p>\nthree\n</p>",
    );
    expect(drawn(["a"], ["a", "<b>"])).toBe("<p>a\n</p><ins>&lt;b&gt;</ins>");
    expect(drawn(["a", "b"], ["b"])).toBe("<del>a</del><p>b\n</p>");
  });

  it("are marked in a line that is mostly the same, as whole words where there are spaces", () => {
    expect(drawn(["We leave on Monday."], ["We leave on Tuesday."])).toBe(
      "<del>We leave on <b>Monday</b>.</del><ins>We leave on <b>Tuesday</b>.</ins>",
    );
    expect(drawn(["出発は火曜日の朝です。"], ["出発は水曜日の朝です。"])).toBe(
      "<del>出発は<b>火</b>曜日の朝です。</del><ins>出発は<b>水</b>曜日の朝です。</ins>",
    );
    // Something came in, and nothing went.
    expect(drawn(["We leave."], ["We all leave."])).toBe("<del>We leave.</del><ins>We <b>all </b>leave.</ins>");
    // Half of an emoji is none.
    expect(drawn(["🌊 is high"], ["🌙 is high"])).toBe("<del><b>🌊</b> is high</del><ins><b>🌙</b> is high</ins>");
    expect(drawn(["The tide is high."], ["Nobody knows where it went."])).not.toContain("<b>");
  });

  it("are marked each when a line has several, but not in every character", () => {
    const [long, longToo] = [
      "潮が高いうちに港を出て、昼までに岬を回ります。",
      "潮が高いうちに港を出て、昼までに岬を回り、休みます。",
    ];
    expect(drawn([`出発は火曜日の朝です。${long}`], [`出発は水曜日の朝です。${longToo}`])).toBe(
      "<del>出発は<b>火</b>曜日の朝です。潮が高いうちに港を出て、昼までに岬を回ります。</del>" +
        "<ins>出発は<b>水</b>曜日の朝です。潮が高いうちに港を出て、昼までに岬を回り<b>、休み</b>ます。</ins>",
    );
    expect(drawn(["出発は火曜の朝で、昼までに岬を回ります。"], ["出発は水曜の朝で、夕方までに岬を回る。"])).toBe(
      "<del>出発は<b>火</b>曜の朝で、<b>昼</b>までに岬を回<b>ります</b>。</del>" +
        "<ins>出発は<b>水</b>曜の朝で、<b>夕方</b>までに岬を回<b>る</b>。</ins>",
    );
    // 「を」 and 「に」 are in both by chance.
    expect(drawn(["朝は北の港で、水を樽に入れて待つ。"], ["朝は北の港で、荷を船に積んで待つ。"])).toBe(
      "<del>朝は北の港で、<b>水を樽に入れて</b>待つ。</del><ins>朝は北の港で、<b>荷を船に積んで</b>待つ。</ins>",
    );
  });

  it("have two lines around them, and what lies further off is folded", () => {
    const text = lines(20);
    const html = drawn(text, text.with(9, "another"));
    expect(html.match(/<summary>[^<]*/g)).toEqual(["<summary>7 unchanged lines", "<summary>8 unchanged lines"]);
    expect(html).toContain(
      "</details><p>line 8\nline 9\n</p><del>line 10</del><ins>another</ins><p>line 11\nline 12\n</p>",
    );
    // A fold for a line or two would only be in the way.
    expect(drawn(lines(5), [...lines(5), "more"])).not.toContain("<details");
  });

  it("are all there is when nothing was left as it was", () => {
    const html = drawn(lines(2100, "old"), lines(2100, "new"));
    expect([html.split("<del>").length, html.split("<ins>").length]).toEqual([2101, 2101]);
  });
});

describe("two versions of a page", () => {
  const publishText = async (text: string | undefined, more: object, files: Record<string, string> = {}) =>
    (
      await publish(
        agent,
        { "index.md": text ?? "", ...files },
        { title: "Plan", entry: "index.md", project: "Harbor", text, ...more },
      )
    ).body.id as string;
  const centre = (html: string): string => partOf(html, 'data-region="centre"');
  /** The two versions that are chosen. */
  const chosen = (html: string): string[] =>
    [...html.matchAll(/<option value="(\d+)" selected>/g)].map(([, version]) => version!);

  let id = "";
  beforeAll(async () => {
    await begin();
    id = await publishText("one\ntwo", {});
    await publishText("one\nthree", { id }, { "tides.csv": "1", "map.svg": "<svg/>" });
    await publishText("one\nthree", { id }, { "tides.csv": "2", "boat.svg": "<svg/>" });
  });

  it("stand against each other, with who made them", async () => {
    const { html } = await see(`/a/${id}/diff?from=1&to=2`);
    expect(wordsOf(partOf(html, 'class="trail"'))).toBe("Pages Plan Changes");
    expect(chosen(html)).toEqual(["1", "2"]);
    expect(centre(html)).toContain("<p>one\n</p><del>two</del><ins>three</ins>");
    expect(wordsOf(centre(html))).toMatch(/\d+:\d+ · laptop/);
    expect(wordsOf(centre((await see(`/a/${id}/diff?from=1&to=2`, owner, JA)).html))).toMatch(
      /第3版 第2版 第1版 .* ファイル map.svg 加わった tides.csv 加わった$/,
    );
  });

  it("are the latest one and the one before unless the address names others that there are", async () => {
    for (const [asked, compared] of [
      ["", "2 3"],
      ["?from=7&to=9", "2 3"],
      ["?to=2", "1 2"],
      ["?from=x&to=1", "1 1"],
      ["?from=2&to=1", "2 1"],
    ])
      expect(chosen((await see(`/a/${id}/diff${asked}`)).html).join(" ")).toBe(compared);
  });

  it("can have the same text, and differ in their files", async () => {
    const { html } = await see(`/a/${id}/diff?from=2&to=3`);
    expect(wordsOf(centre(html))).toMatch(
      /The text is the same in both\. Files boat\.svg Added map\.svg Removed tides\.csv Changed$/,
    );
    // Of a page in HTML the entry is one of them: only what can be read there was compared.
    const chart = (await publish(agent, { "index.html": "<p>high" }, { project: "Harbor", text: "high" })).body.id;
    await publish(agent, { "index.html": "<b>high" }, { id: chart, text: "high" });
    expect(wordsOf(centre((await see(`/a/${chart}/diff`)).html))).toMatch(/Files index\.html Changed$/);
  });

  it("cannot be compared when the text of one was not kept", async () => {
    const old = await publishText(undefined, {});
    await publishText("now", { id: old });
    expect(wordsOf(centre((await see(`/a/${old}/diff`)).html))).toContain("The text of version 1 was not kept");
  });

  it("cannot be compared when no version was kept", async () => {
    const bare = await publishText("x", {});
    await env.DB.prepare("delete from versions where artifact_id = ?").bind(bare).run();
    for (const path of ["", "/diff"]) expect((await see(`/a/${bare}${path}`)).status).toBe(404);
  });

  it("are chosen among the last hundred, and those that the address names", async () => {
    const long = await publishText("v1", {});
    await env.DB.prepare(
      `with recursive n (i) as (select 2 union all select i + 1 from n where i < 140)
       insert into versions (artifact_id, version, entry, files, text, created_by, created_at)
       select artifact_id, i, entry, files, 'v' || i, created_by, created_at from versions, n where artifact_id = ? and version = 1`,
    )
      .bind(long)
      .run();
    await env.DB.prepare("update artifacts set current_version = 140 where id = ?").bind(long).run();
    const { html } = await see(`/a/${long}/diff?from=3&to=140`);
    const first = html.split("</select>")[0]!;
    expect([...first.matchAll(/<option/g)]).toHaveLength(101);
    expect(chosen(html)).toEqual(["3", "140"]);
    expect(centre(html)).toContain("<del>v3</del><ins>v140</ins>");
  });

  it("of a page without a project stand in the frame of the site", async () => {
    const alone = (await publish(agent, { "index.md": "a" }, { entry: "index.md", title: "Alone", text: "a" })).body.id;
    await publish(agent, { "index.md": "b" }, { id: alone, entry: "index.md", title: "Alone", text: "b" });
    const { html } = await see(`/a/${alone}/diff`);
    expect(wordsOf(partOf(html, 'class="trail"'))).toBe("Alone Changes");
    expect(html).toContain("<del>a</del><ins>b</ins>");
  });

  it("are not there for whoever does not see the page", async () => {
    const shut = await publishText("secret", { project: "Vault room" });
    await env.DB.prepare("update spaces set access = 'members' where name = 'Vault room'").run();
    expect((await see(`/a/${shut}/diff`, guest)).status).toBe(404);
    expect((await see(`/a/${shut}/diff`)).status).toBe(200);
  });
});
