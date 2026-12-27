/** The search as people see it: one field for the pages and issues of all projects that are open to them. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { publish, sessionCookie } from "./support/helpers.ts";
import { agent, begin, guest, issue, linkTo, owner, page, partOf, see, wordsOf } from "./support/project.ts";
import { env } from "./support/runtime.ts";

const JAPANESE = { "accept-language": "ja" };
const centre = async (path: string, who = owner, headers = {}) =>
  partOf((await see(path, who, headers)).html, 'data-region="centre"');
const find = (words: string, who = owner, headers = {}) =>
  centre(`/search?${String(new URLSearchParams({ q: words }))}`, who, headers);
/** The headings, each with the titles of its rows. */
const groups = (html: string): string[][] =>
  html
    .split("<h2>")
    .slice(1)
    .map((group) => {
      const [name = "", ...rows] = group.split('<span class="t"');
      return [
        wordsOf(`>${name.split("</h2>")[0]}`),
        ...rows.map((row) => wordsOf(row.split(/<small>|<span class="(?:quote|m)"/)[0]!)),
      ];
    });
const marked = (html: string): string[] => [...html.matchAll(/<mark>([^<]*)<\/mark>/g)].map(([, words]) => words!);

let map: string;
beforeAll(async () => {
  await begin();
  map = await page("Harbor", "Map of the harbour", { text: "Where the seven buoys lie, and the pier." });
  await page("Vault", "Keys", { text: "Where the seven keys hang." });
  await page(null, "Shopping", { text: "Rope, tar, <b>paint</b>." });
  await env.DB.prepare("update spaces set access = 'members' where name = 'Vault'").run();
  await issue("Harbor", "Paint the buoys", { key: "HAR", body: "All seven of them, before June." });
});

describe("the screen of the search", () => {
  it("finds pages and issues, says where each is, and marks the words in what they say", async () => {
    const found = await find("seven");
    expect(groups(found)).toEqual([
      ["Issues", "Paint the buoys"],
      ["Pages", expect.any(String), expect.any(String)],
    ]);
    expect(wordsOf(found)).toContain("Paint the buoys Harbor HAR-1 Not begun All seven of them, before June.");
    expect(wordsOf(found)).toContain("Map of the harbour Harbor Where the seven buoys lie, and the pier.");
    expect(marked(found)).toEqual(["seven", "seven", "seven"]);
    expect(linkTo(found, "Ha Paint the buoys")).toBe("/issues/HAR-1");
    // A page opens at the words that were looked for: its address says them.
    expect(linkTo(found, "Ha Map of the harbour")).toBe(`/a/${map}?find=seven`);
    expect(linkTo(await find(" the  Seven"), "Ha Map of the harbour")).toBe(`/a/${map}?find=the+Seven`);
    expect(found).toMatch(/<input type="search" name="q" value="seven"/);
    expect((await see("/search?q=seven")).html).toContain("<title>seven – Search – ");
  });

  it("shows what a text says there, and not how that is written", async () => {
    const chart = await page("Harbor", "Chart");
    const list = "- [ ] Ask **the keeper**\n\n| Light | Height |\n|---|--:|\n| North | 40 m |";
    // The address of the link has what is looked for, too: "40", and "keeper" in another way of writing.
    const lights = await page("Harbor", "Lights", {
      text: `See [the chart](/a/${chart}#40-KEEPER) of the shoals.\n\n${"The tide is high. ".repeat(2)}\n${list}`,
    });
    await issue("Harbor", "Mend the lamp", { body: `# Goal\n\n${list}` });
    const says = wordsOf(await find("keeper"));
    expect(says).toContain("Mend the lamp Harbor HAR-2 Not begun Goal Ask the keeper Light Height North 40 m");
    // Both ways of looking: with the index, and for a word that is too short for it.
    for (const words of ["keeper", "40"]) {
      const found = await find(words);
      expect(wordsOf(found)).toMatch(/Lights Harbor [^-[|]*Ask the keeper Light Height Nor/);
      // The excerpt is of where the text says the word, and has it marked: not of where an address has it.
      expect(marked(found.slice(found.indexOf("Lights")))).toEqual([words]);
    }
    expect(wordsOf(await find("shoals"))).not.toContain(chart.slice(-4));
    expect(wordsOf(await find("of"))).not.toContain(chart.slice(-4));
    // A version that came without its text is found by that of the one before, and its excerpt is of that, too.
    await publish(agent, { "index.html": "<h1>Lights</h1>" }, { id: lights, title: "Lights", base_version: 1 });
    expect(marked((await find("keeper")).split("Lights")[1]!)).toEqual(["keeper"]);
  });

  it("looks at 200 places for the excerpts of one screen, and not at 200 in each text", async () => {
    // A long list of links: each has the word in its address, where nobody reads it, and the text says it at its end.
    const links = `[c](/a/moorings) ${"The tide is high and the wind is low. ".repeat(6)}\n\n`.repeat(150);
    for (const name of ["Berths north", "Berths south"])
      await page("Harbor", name, { text: `${links}The moorings are full.` });
    // To see what a place shows, it is drawn. The first text takes 150 of them, and the second one has 50 left.
    expect(marked(await find("moorings"))).toEqual(["moorings"]);
  });

  it("shows nobody what is closed to them, nor that there is anything", async () => {
    expect(groups(await find("seven", guest))).toEqual([
      ["Issues", "Paint the buoys"],
      ["Pages", "Map of the harbour"],
    ]);
    expect(await find("hang", guest)).toBe((await find("hung", guest)).replaceAll("hung", "hang"));
  });

  it("escapes what people wrote, and marks a word once that is a part of another one", async () => {
    const found = await find("paint pai");
    expect(found).toContain("&lt;b&gt;");
    expect(found).not.toContain("<b>");
    expect(marked(await find("buoys buoy")).join("")).toMatch(/^(buoys)+$/);
    expect(await find('"><script>')).not.toContain("<script>");
  });

  it("does not repeat a title in which the words are", async () => {
    await page("Harbor", "Zanzibar");
    expect(wordsOf(await find("Zanzibar"))).toMatch(/^Pages Ha Zanzibar Harbor \d+:\d\d$/);
  });

  it("finds an issue by its key, and leads to all of them when there are more than eight", async () => {
    expect(groups(await find("HAR-1"))[0]).toEqual(["Issues", "Paint the buoys"]);
    for (let n = 1; n <= 8; n++) await issue("Harbor", `Splice rope ${n}`);
    const eight = await find("splice rope");
    expect(groups(eight)[0]).toHaveLength(9);
    expect(linkTo(eight, "All issues with these words")).toBeUndefined();
    await issue("Harbor", "Splice rope 9");
    const nine = await find("splice rope");
    expect(groups(nine)[0]).toHaveLength(9);
    expect(linkTo(nine, "All issues with these words")).toBe("/issues?q=splice+rope");
  });

  it("says that it has found nothing, in the language of the reader", async () => {
    expect(wordsOf(await find("whales"))).toBe("Nothing has all of these words. Try fewer, or others.");
    expect(wordsOf(await find("whales", owner, JAPANESE))).toMatch(/^見つかりませんでした。/);
  });

  it("has the pages that somebody opened last, before they look for anything, and nobody else's", async () => {
    const reader = await sessionCookie("viewer");
    expect(groups(await centre("/search", reader))).toEqual([]);
    await see(`/a/${map}`, reader);
    const plan = await page("Harbor", "Plan");
    await env.DB.prepare("update visits set at = '2026-01-01'").run();
    await see(`/a/${plan}`, reader);
    expect(groups(await centre("/search", reader))).toEqual([["Opened last", "Plan", "Map of the harbour"]]);
    expect(groups(await centre("/search", guest))).toEqual([]);
    // What was closed to them since is not named any more.
    await env.DB.prepare("update artifacts set project = 'Vault' where id = ?").bind(map).run();
    expect(groups(await centre("/search", reader))).toEqual([["Opened last", "Plan"]]);
    await env.DB.prepare("update artifacts set project = 'Harbor' where id = ?").bind(map).run();
  });
});
