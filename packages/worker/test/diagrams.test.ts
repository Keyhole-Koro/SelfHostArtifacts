/** What the server has to do with the diagrams in Markdown. How they are drawn is in browser/diagrams.test.ts. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "@codesk/testing";
import { DAY, NIGHT, type Palette, themeOf, tokensOf } from "../src/render/diagrams/colours.ts";
import { MERMAID } from "../src/render/diagrams/mermaid.ts";
import { VEGA, VEGA_LITE } from "../src/render/diagrams/vega.ts";
import doc from "../src/render/doc/doc.browser.ts?script";
import { DIAGRAMS } from "../src/ui/diagrams.ts";
import frame from "../src/ui/frame.browser.ts?script";
import { ORIGIN, SELF } from "./support/runtime.ts";

describe("what draws the diagrams of our own screens", () => {
  it("is a document in the sandbox of the pages, the same for everybody", async () => {
    const answer = await SELF.fetch(ORIGIN + DIAGRAMS);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const policy = answer.headers.get("content-security-policy")!;
    expect(policy).toMatch(/^sandbox allow-scripts /);
    expect(policy).not.toContain("allow-same-origin");
    expect(policy).toContain(`frame-ancestors 'self' ${ORIGIN};`);
    const [, script] = /<script>(.+)<\/script>/s.exec(await answer.text())!;
    expect(() => new Function(script!)).not.toThrow();
    // Another name there is no token.
    expect((await SELF.fetch(ORIGIN + DIAGRAMS.replace("frame", "other"))).status).toBe(403);
  });

  it("loads one version of each library with its hash, as a page in Markdown does, and our own scripts load none", async () => {
    const scripts = [doc, await (await SELF.fetch(ORIGIN + DIAGRAMS)).text()];
    for (const { url, integrity } of [MERMAID, VEGA, VEGA_LITE]) {
      expect(url).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/npm\/([a-z-]+)@\d+\.\d+\.\d+\/(dist|build)\/\1\.min\.js$/);
      expect(integrity).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
      for (const script of scripts) for (const part of [url, integrity]) expect(script).toContain(part);
    }
    expect(frame).not.toContain("jsdelivr");
  });
});

describe("the colours of a diagram", () => {
  const [day, night] = readFileSync(join(import.meta.dirname, "../src/ui/style/tokens.css"), "utf8").split(
    "@media (prefers-color-scheme: dark)",
  ) as [string, string];
  const token = (name: string, css: string) => new RegExp(`--${name}: ([^;]+);`).exec(css)![1]!;
  const inHex = (parts: number[]) => `#${parts.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;

  /** What one sees of a colour that lets the paper through. */
  function onPaper(name: string, css: string): string {
    const [, red, green, blue, share] = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(token(name, css))!.map(Number);
    const paper = [1, 3, 5].map((at) => Number.parseInt(token("paper", css).slice(at, at + 2), 16));
    return inHex([red!, green!, blue!].map((part, i) => part * share! + paper[i]! * (1 - share!)));
  }

  for (const [when, palette, css] of [
    ["by day", DAY, day],
    ["by night", NIGHT, night],
  ] as [string, Palette, string][])
    it(`are those of the site ${when}`, () => {
      const { series, ramp, diverging, ...ours } = palette;
      expect(ours).toEqual({
        isNight: palette === NIGHT,
        paper: token("paper", css),
        fill: onPaper("fill", css),
        fill2: onPaper("fill-2", css),
        line2: onPaper("line-2", css),
        ink: token("ink", css),
        ink2: token("ink-2", css),
        ink3: token("ink-3", css),
        tile: token("tile-lc", css),
        strong: token("p-lc", css),
      });
      for (const colour of [...series, ...ramp, ...diverging]) expect(colour).toMatch(/^#[\da-f]{6}$/);
      expect(new Set(series).size).toBe(8);
      expect(JSON.stringify(themeOf(palette))).not.toContain("undefined");
    });

  it("can be named in a text as those of every page", () => {
    const theming = join(import.meta.dirname, "../../../skills/codesk-design/references/theming.md");
    const names = readFileSync(theming, "utf8").match(/--[a-z\d-]+(?=: #)/g)!;
    expect(names).toContain("--series-6");
    for (const name of new Set(names)) expect(tokensOf(DAY)).toMatch(new RegExp(`${name}: (#|oklch)`));
    expect(tokensOf(NIGHT)).not.toContain("undefined");
  });
});
