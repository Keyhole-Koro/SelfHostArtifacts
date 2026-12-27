import { describe, expect, it } from "@rolltop/testing";
import inPage from "../src/render/preview/in-page.browser.ts?script";
import { pageWith } from "../src/render/preview/page-with.ts";
import { partShown, placeIn, pressedIn, writtenIn } from "../src/render/preview/pressed.ts";
import { pressedAt, writtenAt } from "../src/render/preview/written-at.ts";
import {
  browserGet,
  browserPost,
  contentSrc,
  createDevice,
  frameSrcOf,
  ORIGIN,
  publicLinkOf,
  publish,
  sessionCookie,
} from "./support/helpers.ts";
import { SELF } from "./support/runtime.ts";

const ROOT = "https://artifacts.example/c/tok/";

describe("a page with files that somebody is changing", () => {
  /** What becomes of the lines of a page in sea side/index.html. */
  const lines = (html: string[], texts: Record<string, string>) =>
    pageWith("sea side/index.html", { ...texts, "sea side/index.html": html.join("\n") }, ROOT).split("\n");

  it("has them in the place of the links to them, and loads all others as they are published", () => {
    const html = [
      '<head lang="en">',
      '<link rel="stylesheet" href="./boat.css?v=2" media="print">',
      "<link rel=stylesheet href=same.css>",
      "<script async type='module' src='tide.js'></script>",
      "<script src=../tide.js></script>",
      '<img alt="A > B" src="boat.svg">',
      '<script src="https://cdn.example/tide.js"></script>',
      '<!-- <script src="tide.js"></script> -->',
    ];
    const texts = {
      "sea side/boat.css": "a { color: red } /* </style> */",
      "sea side/tide.js": 'import "./moon.js"; "</script>$&"',
      "sea side/boat.svg": "<svg/>",
    };
    expect(lines(html, texts)).toEqual([
      `<head lang="en"><base href="${ROOT}sea%20side/">`,
      '<style media="print">a { color: red } /* <\\/style> */</style>',
      html[2],
      `<script async type='module'>import "./moon.js"; "<\\/script>$&"</script>`,
      html[4],
      '<img alt="A > B" src="data:image/svg+xml,%3Csvg%2F%3E">',
      html[6],
      html[7],
    ]);
  });

  it("lets a script that waited for the page go on doing so", () => {
    const html = ["<head>", "<script defer src=tide.js></script>", "</head>", "<p>Boat</p>"];
    expect(lines(html, { "sea side/tide.js": "draw()" })).toEqual([
      `<head><base href="${ROOT}sea%20side/">`,
      "",
      "</head>",
      "<p>Boat</p><script defer>draw()</script>",
    ]);
  });

  it("finds what a file in another folder names from there", () => {
    const html = [
      "<head>",
      '<link rel="stylesheet" href="../looks/sea.css">',
      '<script type="module" src="../lib/tide.js"></script>',
    ];
    const texts = {
      "looks/sea.css":
        '@import "base.css"; a { background: url(wave.png) } b { background: url("/x.png"), url(data:,) }',
      "lib/tide.js": 'import { moon } from "./moon.js"; import "three"; const later = import("../sun.js");',
    };
    expect(lines(html, texts).slice(1)).toEqual([
      `<style>@import "${ROOT}looks/base.css"; a { background: url(${ROOT}looks/wave.png) } b { background: url("/x.png"), url(data:,) }</style>`,
      `<script type="module">import { moon } from "${ROOT}lib/./moon.js"; import "three"; const later = import("${ROOT}lib/../sun.js");</script>`,
    ]);
  });

  it("still begins with its doctype, and with what is to run before all else", () => {
    const page = (html: string) => pageWith("index.html", { "index.html": html }, "/c/tok/", "<script>1</script>");
    const first = '<base href="/c/tok/"><script>1</script>';
    expect(page("<!DOCTYPE html>\n<h1>Boat</h1>")).toBe(`<!DOCTYPE html>${first}\n<h1>Boat</h1>`);
    expect(page("<!doctype html><head><title>Boat</title>")).toBe(`<!doctype html><head>${first}<title>Boat</title>`);
    expect(page("<header>Boat</header>")).toBe(`${first}<header>Boat</header>`);
  });
});

describe("what somebody presses in the preview of a page", () => {
  /** The words that are then selected in the source, with a "|" before the letter that was pressed. */
  function found(source: string, texts: string[], letter: string): string | undefined {
    const text = texts.at(-1)!;
    const pressed = pressedIn(text, text.indexOf(letter), texts.slice(0, -1));
    const place = pressed && writtenAt(source, pressed);
    return place && `${source.slice(place.from, place.at)}|${source.slice(place.at, place.to)}`;
  }

  it("is found where it is written, the second time as well as the first", () => {
    const source =
      '<title>High tide</title><h1 title="High tide">High tide</h1>\n<p>High\n  <b>tide</b></p><li>High\n  tide</li>';
    expect(found(source, ["High tide"], "tide")).toBe("High |tide");
    expect(writtenAt(source, { words: "High tide", at: 5, before: 0 })?.from).toBe(source.indexOf("High tide</h1>"));
    const second = writtenAt(source, { words: "High tide", at: 5, before: 1 })!;
    expect(source.slice(second.from, second.to)).toBe("High\n  tide");
  });

  it("is found although the page shows signs and spaces in another way than its source has them", () => {
    const source = "<p>\n  Boats &amp; oars&#33;\n  are&nbsp;here\n</p>";
    expect(found(source, ["\n  Boats & oars!\n  are\u00a0here\n"], "oars")).toBe(
      "Boats &amp; |oars&#33;\n  are&nbsp;here",
    );
    expect(found(source, ["\n  Boats & oars!\n  are\u00a0here\n"], "\n")).toBe(
      "|Boats &amp; oars&#33;\n  are&nbsp;here",
    );
    expect(found("<p>&#x1F6A3; rows &#x110000;</p>", ["🚣 rows \ufffd"], "rows")).toBe("&#x1F6A3; |rows &#x110000;");
  });

  it("is told by the words around the place in a long text", () => {
    const words = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ");
    const place = found(`<p>${words}</p>`, [words], "word150")!;
    expect(place).toContain("|word150 ");
    expect(place.length).toBe(121);
  });

  it("is found in a script that has put it there, as far as it stands in one", () => {
    const source = "<div></div><script>show('Tide: ' + height, '潮位')</script>";
    expect(found(source, ["Tide: 2.1 m"], "Tide")).toBe("|Tide: ");
    expect(found(source, ["潮位 2.1 m"], "位")).toBe("潮|位");
    expect(found(source, ["2.1 m"], "2")).toBeUndefined();
    expect(found(source, [" \n "], "\n")).toBeUndefined();
  });

  it("is the address of a picture", () => {
    const place = writtenAt('<p>A boat</p><img src="boat.png">', { words: "boat.png", at: 0, before: 0 })!;
    expect(place).toEqual({ from: 23, to: 31, at: 23 });
  });
});

describe("the preview of a page that somebody is changing", () => {
  it("stays in the sandbox of the page, and is there for nobody who has only a public link", async () => {
    const owner = await sessionCookie("root");
    const device = await createDevice();
    const { id } = (await publish(device, { "index.html": "<p>x</p>" }, { title: "Tides <today>" })).body;
    const preview = (src: string) => SELF.fetch(ORIGIN + src.replace(/[^/]*$/, "!artifact/preview.html"));
    const shown = await preview(await contentSrc(id, owner.cookie));
    expect(shown.headers.get("content-security-policy")).toMatch(/^sandbox allow-scripts/);
    expect(await shown.text()).toContain("<title>Tides &lt;today&gt;</title>");
    await browserPost(`/a/${id}/share`, owner.cookie, { csrf: owner.csrf });
    const open = await browserGet(await publicLinkOf(id, owner));
    expect((await preview(await frameSrcOf(open))).status).toBe(404);

    const text = (await publish(device, { "index.md": "x" }, { title: "Notes", entry: "index.md" })).body;
    expect((await preview(await contentSrc(text.id, owner.cookie))).status).toBe(404);
  });

  it("puts a script into the page that a browser reads to its end", () => {
    expect(inPage).not.toMatch(/<\/script|<!--/i);
  });
});

describe("the place of somebody in a page, in its words", () => {
  const SOURCE =
    "<h1>Tide</h1>\n<p>High\n  water &amp; low</p>\n<script>let high = 1;</script>\n<p>High water again</p>";

  it("is told of the code as the page shows it, and found there again", () => {
    for (const written of ["water &amp; low", "water again", "Tide"]) {
      const at = SOURCE.indexOf(written);
      const pressed = pressedAt(SOURCE, at)!;
      expect(pressed.words.slice(pressed.at)).toBe(written.replace("&amp;", "&"));
      expect(writtenAt(SOURCE, pressed)?.at).toBe(at);
    }
    // In a tag, or in a script, it is at the words that come next. Behind the last ones there are none.
    expect(pressedAt(SOURCE, SOURCE.indexOf("let high"))).toEqual({ words: "High water again", at: 0, before: 0 });
    expect(pressedAt(SOURCE, SOURCE.indexOf("<p>High\n"))?.words).toBe("High water & low");
    expect(pressedAt(SOURCE, SOURCE.length)).toBe(undefined);
  });

  it("is taken from another window only if it is one", () => {
    const place = { words: "High water", at: 5, before: 1, above: -12.5 };
    expect(placeIn({ ...place, behind: true, more: 1 })).toEqual({ ...place, behind: true });
    expect(placeIn({ ...place, behind: "yes" })).toEqual(place);
    for (const wrong of [{ words: "" }, { words: "x".repeat(121) }, { at: -1 }, { at: 1.5 }, { above: Number.NaN }])
      expect(placeIn({ ...place, ...wrong })).toBe(undefined);
    for (const none of [null, "High water", 5, []]) expect(placeIn(none)).toBe(undefined);
  });

  it("is the longest part of the words where a text has not all of them", () => {
    const shown = ["Line 45 of the log.", "Line 46 of the log."].join("\0");
    // Somebody has written behind them and not saved it,
    expect(partShown({ words: "Line 45 of the log. Rain", at: 23, before: 0 }, shown)).toEqual({
      words: "Line 45 of the log.",
      at: 18,
      before: 0,
      behind: true,
    });
    // or before them.
    expect(partShown({ words: "Wet. Line 46 of the log.", at: 8, before: 2 }, shown)).toEqual({
      words: "Line 46 of the log.",
      at: 3,
      before: 0,
    });
    expect(partShown({ words: "Fog at sea", at: 0, before: 0 }, shown)).toBe(undefined);
    expect(writtenIn("High\n  water", 5)).toBe(7);
  });
});
