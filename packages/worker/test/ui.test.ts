import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "@rolltop/testing";
import type { Viewer } from "../src/core/app.ts";
import { spotIn } from "../src/fronts/spot.ts";
import { asset, assetResponse } from "../src/ui/assets.ts";
import { attributes, html } from "../src/ui/html.ts";
import { langOf } from "../src/ui/lang.ts";
import { hueOf, lettersOf } from "../src/ui/looks.ts";
import { addressAfter, addressWith, justDone } from "../src/ui/screen.ts";
import { type Clock, fullTime, shortDay, shortTime } from "../src/ui/when.ts";

describe("the language of a screen", () => {
  it("is the one of ours that the browser would rather have", () => {
    for (const [accepts, lang] of [
      ["ja,en-US;q=0.9,en;q=0.8", "ja"],
      ["en-GB,en;q=0.9,ja;q=0.8", "en"],
      ["fr-CH, fr;q=0.9, ja;q=0.4, en;q=0.6", "en"],
      ["fr, ja;q=0.1", "ja"],
      ["de", "en"],
      ["ja;q=0", "en"],
      ["*", "en"],
      ["", "en"],
      [undefined, "en"],
    ] as const)
      expect(langOf(accepts), accepts).toBe(lang);
  });
});

it("calls a thing by the same word on every screen", () => {
  const src = join(import.meta.dirname, "../src");
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("words.ts"));
  expect(files.length).toBeGreaterThan(20);
  const others = /ごみ箱|ブラウザー|題名|通知|[Tt]he bin\b/;
  for (const file of files) expect(others.exec(readFileSync(join(src, file), "utf8"))?.[0], file).toBeUndefined();
});

describe("a time", () => {
  /** Just after midnight on the first of January in Tokyo, where it is still the old year in Greenwich. */
  const tokyo: Clock = { now: Date.parse("2026-12-31T15:30:00Z"), ahead: 540, lang: "ja" };
  const berlin: Clock = { ...tokyo, ahead: 60, lang: "en" };

  it("is as short as it can be, by the clock of whoever reads it", () => {
    for (const [iso, inTokyo, inBerlin] of [
      ["2026-12-31T15:05:00.000Z", "0:05", "16:05"],
      ["2026-12-31T14:59:59.999Z", "昨日", "15:59"],
      ["2026-12-30T12:00:00.000Z", "2026/12/30", "yesterday"],
      ["2026-03-04T12:00:00.000Z", "2026/3/4", "Mar 4"],
      ["2025-03-04T12:00:00.000Z", "2025/3/4", "Mar 4, 2025"],
      ["2027-01-02T12:00:00.000Z", "1/2", "Jan 2, 2027"],
      ["soon", "soon", "soon"],
    ] as const)
      expect([shortTime(iso, tokyo), shortTime(iso, berlin)], iso).toEqual([inTokyo, inBerlin]);
    expect(fullTime("2026-12-31T15:05:00.000Z", tokyo)).toBe("2027/1/1 0:05");
    expect(fullTime("2026-12-31T15:05:00.000Z", berlin)).toBe("Dec 31, 2026 16:05");
  });

  it("without a clock is the same day everywhere", () => {
    expect([shortDay("2027-01-31", tokyo), shortDay("2027-01-31", berlin)]).toEqual(["1/31", "Jan 31, 2027"]);
  });
});

describe("a project where it is named", () => {
  it("has the colour that it was given, or always the same one of its own", () => {
    expect(hueOf({ name: "Harbor", look: { colour: "sky" } })).toBe(228);
    expect(hueOf({ name: "Harbor", look: { sign: "map" } })).toBe(hueOf({ name: "Harbor" }));
    const hues = new Set(Array.from({ length: 200 }, (_, i) => hueOf({ name: `Project ${i}` })));
    expect(hues.size, "all are in use").toBe(8);
    expect(hues.has(33), "vermilion means something else").toBe(false);
  });

  it("has letters in the place of a sign", () => {
    for (const [name, letters] of [
      ["Harbor", "Ha"],
      ["tide-table", "TT"],
      ["TideTable", "TT"],
      ["REGATTA 2026", "Re"],
      ["潮見表", "潮"],
      ["𠮷野 plan", "𠮷"],
      ["x", "X"],
      ["42", "4"],
    ])
      expect(lettersOf(name!), name).toBe(letters);
  });
});

describe("a file that a page loads", () => {
  it("is kept for good under an address that changes with it", () => {
    const [one, two] = [asset("a.js", "1"), asset("a.js", "2")];
    expect(one.url).not.toBe(two.url);
    const says = (url: string) => assetResponse(one, new URL(url, "https://site.example")).headers;
    expect(says(one.url).get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(says(two.url).get("cache-control"), "an old page asks a new site").toBe("public, max-age=300");
    expect(says(one.url).get("content-type")).toBe("text/javascript; charset=utf-8");
  });
});

describe("a template", () => {
  it("escapes what is put into it, and leaves out what is not there", () => {
    const attack = `"><script>`;
    expect(String(html`<a title="${attack}">${attack}${false}${null}${0}${[html`<b>${"&"}</b>`, undefined]}</a>`)).toBe(
      `<a title="&quot;&gt;&lt;script&gt;">&quot;&gt;&lt;script&gt;0<b>&amp;</b></a>`,
    );
    expect(
      String(html`<a${attributes({ href: attack, open: true, hidden: false, id: undefined, "data-n": 0 })}>`),
    ).toBe(`<a href="&quot;&gt;&lt;script&gt;" open data-n="0">`);
  });
});

describe("where somebody is on the screen of a project", () => {
  const at = (search: string) => spotIn(new URL(`https://site.example/p/Harbor${search}`));

  it("is in the address, of which only what makes sense counts", () => {
    expect(at("?issues.milestone=Launch&issues.label=a&issues.label=b&pages.label=guide").picked).toEqual({
      issues: { milestone: "Launch", label: ["a", "b"] },
      pages: { label: "guide" },
    });
    expect(at("?issues.waiting=true").picked).toEqual({ issues: { waiting: true } });
    for (const nonsense of [
      "issues.title=x",
      "issues.nothing=x",
      "boats.state=todo",
      "issues=x",
      "__proto__.state=x",
      "issues.state=lost",
      "issues.priority=constructor",
      "issues.waiting=perhaps",
    ])
      expect(at(`?${nonsense}`).picked, nonsense).toEqual({});
    expect(at(`?${"issues.label=x&".repeat(30)}`).picked.issues!["label"]).toHaveLength(20);
    expect(at("?look=-1&idea=1e3&arrange=99999999999&panel=other&open=")).toMatchObject({
      look: undefined,
      idea: undefined,
      arrange: undefined,
      panel: undefined,
      open: undefined,
    });
  });

  it("changes one word at a time, and forgets what was just done", () => {
    const url = new URL("https://site.example/p/Harbor?open=HAR-1&did=kept&issues.label=a&issues.label=b");
    expect(addressWith(url, { panel: "ask", open: null })).toBe("/p/Harbor?issues.label=a&issues.label=b&panel=ask");
    expect(addressWith(new URL("https://site.example/p/Harbor?open=HAR-1"), { open: "" })).toBe("/p/Harbor");
  });

  it("says what was just done, but not to another session than the one that did it", () => {
    const [mine, other] = ["1a2b3c4d", "5e6f7a8b"].map((tag) => ({ tag }) as Viewer);
    const url = new URL("https://site.example/p/Harbor?idea=3&did=x.kept.1");
    const after = addressAfter({ url, viewer: mine! }, "moved", "HAR-3.todo", { idea: null });
    expect(after).toBe("/p/Harbor?did=1a2b3c4d.moved.HAR-3.todo");
    const there = new URL(after, url);
    expect(justDone({ url: there, viewer: mine! })).toEqual({ what: "moved", about: "HAR-3.todo" });
    for (const [at, viewer] of [
      [there, other!],
      [url, mine!],
      [new URL("?did=moved.HAR-3", url), mine!],
    ] as const)
      expect(justDone({ url: at, viewer }), at.search).toBeUndefined();
  });
});
