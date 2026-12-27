import { cpuTime, describe, expect, it } from "@rolltop/testing";
import { firstLine, type MarkdownOptions, plainText, renderMarkdown } from "../src/render/markdown.ts";

const ORIGIN = "https://pages.example.com";
const PAGE = "0123456789abcdef";
const PICTURE = `/issues/files/${"a".repeat(64)}.png`;
const options: MarkdownOptions = {
  origins: [ORIGIN],
  issue: (key) =>
    key === "HAR-1"
      ? { title: 'Log "in"', closed: false }
      : key === "HAR-2"
        ? { title: "Old", closed: true }
        : undefined,
  page: (id) => (id === PAGE ? "The <plan>" : undefined),
};
const html = (md: string, more: Partial<MarkdownOptions> = {}) => renderMarkdown(md, { ...options, ...more });

/** What the renderer may write: these tags, with these attributes. */
const ALLOWED: Record<string, string[]> = {
  a: ["class", "href", "title", "target", "rel"],
  img: ["src", "alt", "loading"],
  input: ["type", "checked", "disabled", "data-box", "data-text", "aria-label"],
  ol: ["start"],
  li: ["class"],
  pre: ["data-lang"],
  div: ["class"],
  th: ["class"],
  td: ["class", "colspan"],
  p: [],
  br: [],
  hr: [],
  h2: [],
  h3: [],
  h4: [],
  h5: [],
  h6: [],
  ul: [],
  code: [],
  strong: [],
  em: [],
  del: [],
  blockquote: [],
  details: [],
  summary: [],
  table: [],
  thead: [],
  tbody: [],
  tr: [],
};

/** Reads the HTML strictly: every tag known, attributes quoted, all closed in order. Returns what is wrong. */
function problem(out: string): string | undefined {
  const open: string[] = [];
  const void_ = new Set(["br", "hr", "img", "input"]);
  let at = 0;
  for (const m of out.matchAll(/<(\/?)([a-z0-9]+)((?:\s+[a-z-]+(?:="[^"<>]*")?)*)>/g)) {
    const text = out.slice(at, m.index);
    if (/[<>]/.test(text)) return `a stray bracket near ${JSON.stringify(text.slice(0, 80))}`;
    if (/&(?!(?:amp|lt|gt|quot|#39);)/.test(text)) return `a stray & near ${JSON.stringify(text.slice(0, 80))}`;
    at = m.index + m[0].length;
    const [, end, tag, attributes] = m;
    if (!(tag! in ALLOWED)) return `the tag ${tag}`;
    if (end) {
      if (open.pop() !== tag) return `</${tag}> closes nothing`;
      continue;
    }
    for (const a of attributes!.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)) {
      if (!ALLOWED[tag!]!.includes(a[1]!)) return `${tag} ${a[1]}`;
      if (a[1] === "href" && !/^(?:https?:\/\/|mailto:|\/(?!\/)|#)/i.test(a[2]!)) return `the link ${a[2]}`;
      if (a[1] === "src" && !/^\/issues\/files\/[0-9a-f]{64}\.(?:png|jpe?g|webp|gif)$/.test(a[2]!))
        return `the picture ${a[2]}`;
    }
    if (!void_.has(tag!)) open.push(tag!);
  }
  if (/[<>]/.test(out.slice(at))) return "a stray bracket at the end";
  return open.length ? `${open.join(", ")} left open` : undefined;
}

describe("markdown of issues", () => {
  it("writes the usual things", () => {
    expect(html("# Goal\n\nSay **bold**, *slanted*, ~~gone~~ and `a < b`.\nNext line.")).toBe(
      "<h2>Goal</h2><p>Say <strong>bold</strong>, <em>slanted</em>, <del>gone</del> and <code>a &lt; b</code>.<br>Next line.</p>",
    );
    expect(html("1. one\n2. two\n   - in it\n\n---\n> said\n> **so**")).toBe(
      "<ol><li>one</li><li><p>two</p><ul><li>in it</li></ul></li></ol><hr><blockquote><p>said<br><strong>so</strong></p></blockquote>".replace(
        "<p>two</p>",
        "<p>two</p>",
      ),
    );
    expect(html("```ts\nif (a < b) {}\n```")).toBe('<pre data-lang="ts"><code>if (a &lt; b) {}</code></pre>');
    expect(html("| a | b |\n|---|--:|\n| 1 | `x\\|y` |")).toContain('<td class="to-end"><code>x|y</code></td>');
    expect(html("|a|b|c|\n|-|-|-|\n|1|\n|1|2|3|4|")).toContain(
      '<tr><td>1</td><td colspan="2"></td></tr><tr><td>1</td><td>2</td><td>3</td></tr>',
    );
    expect(html("one | two\n---")).toBe("<p>one | two</p><hr>");
    expect(html("- a\n\n\n  b\n\n- c")).toBe(
      "<ul><li><p>a</p><p>b</p></li><li><p>c</p></li></ul>".replace("<li><p>c</p></li>", "<li>c</li>"),
    );
  });

  it("makes bold work next to Japanese brackets, and leaves names with underscores alone", () => {
    expect(html("**「太字」**の文字")).toBe("<p><strong>「太字」</strong>の文字</p>");
    expect(html("snake_case_name と 2*3*4 と a_b")).toBe("<p>snake_case_name と 2*3*4 と a_b</p>");
    expect(html("***both*** and \\*not\\* \\[x\\]")).toBe("<p><strong><em>both</em></strong> and *not* [x]</p>");
  });

  it("folds what Linear and GitHub fold", () => {
    expect(html("+++ The log\nline\n\n+++ inner\nx\n+++\n+++\nafter")).toBe(
      "<details><summary>The log</summary><p>line</p><details><summary>inner</summary><p>x</p></details></details><p>after</p>",
    );
    expect(html("<details>\n<summary>More **bold**</summary>\n\ntext\n</details>")).toBe(
      "<details><summary>More <strong>bold</strong></summary><p>text</p></details>",
    );
    expect(html("<details open><summary>On one line</summary>\ntext\n</details>\n<details>\ntext\n</details>")).toBe(
      "<details><summary>On one line</summary><p>text</p></details><details><summary>…</summary><p>text</p></details>",
    );
  });

  it("links issues, pages, pull requests and addresses", () => {
    expect(html("HAR-1 and HAR-2, not HAR-3, xHAR-1, HAR-1x or `HAR-1`")).toBe(
      '<p><a class="issue-key" href="/issues/HAR-1" title="Log &quot;in&quot;">HAR-1</a> and <a class="issue-key closed" href="/issues/HAR-2" title="Old">HAR-2</a>, not HAR-3, xHAR-1, HAR-1x or <code>HAR-1</code></p>',
    );
    expect(html(`${ORIGIN}/issues/HAR-1`)).toContain('href="/issues/HAR-1"');
    expect(html(`${ORIGIN}/a/${PAGE}`)).toBe(
      `<p><a href="${ORIGIN}/a/${PAGE}" title="${ORIGIN}/a/${PAGE}">The &lt;plan&gt;</a></p>`,
    );
    expect(html("See https://github.com/Some-Org/App/pull/251.")).toBe(
      '<p>See <a href="https://github.com/Some-Org/App/pull/251" target="_blank" rel="noopener noreferrer" title="https://github.com/Some-Org/App/pull/251">App#251</a>.</p>',
    );
    expect(html("[a (b)](https://x.example/a_(b)) （https://x.example/日本）")).toContain(
      '<a href="https://x.example/a_(b)" target="_blank" rel="noopener noreferrer">a (b)</a>',
    );
    expect(html(`![shot](${PICTURE})`)).toBe(
      `<p><a class="picture" href="${PICTURE}" target="_blank" rel="noopener"><img src="${PICTURE}" alt="shot" loading="lazy"></a></p>`,
    );
  });

  it("leads an address from before the site has moved to where that is now", () => {
    const before = "https://before.example.com";
    const moved = (md: string) => html(md, { origins: [ORIGIN, before] });
    expect(moved(`${before}/a/${PAGE}?v=2#goal`)).toBe(html(`${ORIGIN}/a/${PAGE}?v=2#goal`));
    expect(moved(`[tables](${before}/a/${PAGE})`)).toBe(html(`[tables](${ORIGIN}/a/${PAGE})`));
    expect(moved(`${before}/issues/HAR-1`)).toBe(html("HAR-1"));
    expect(moved(`![shot](${before}${PICTURE})`)).toBe(html(`![shot](${PICTURE})`));
    // It stays on this site, whatever comes after the host.
    expect(moved(`[x](${before}//evil.example/a)`)).toContain(`href="${ORIGIN}//evil.example/a"`);
    expect(moved("[x](https://before.example.com.evil.example/a)")).toContain('target="_blank"');
  });

  it("draws a task without words as a box too, as the editor writes it, and not as its letters", () => {
    const md = "- [ ]\n- [x]\n1. [ ]\n- [ ] \n- [ ]x\n- []";
    expect(html(md)).toBe(
      '<ul><li class="task"><input type="checkbox" disabled> </li><li class="task done"><input type="checkbox" checked disabled> </li></ul>' +
        '<ol><li class="task"><input type="checkbox" disabled> </li></ol>' +
        '<ul><li class="task"><input type="checkbox" disabled> </li><li>[ ]x</li><li>[]</li></ul>',
    );
    // It can be ticked like any other, and its line is the one that changes.
    expect(html("- [ ] one\n- [ ]", { boxes: true })).toContain(
      '<input type="checkbox" data-box="1" data-text=""> </li>',
    );
  });

  it("shows no picture from elsewhere, only a link to it", () => {
    expect(html("![x](https://evil.example/pixel.png)")).toBe(
      '<p><a href="https://evil.example/pixel.png" target="_blank" rel="noopener noreferrer">x ↗</a></p>',
    );
    expect(html(`![x](https://evil.example${PICTURE})`)).not.toContain("<img");
  });

  it("gives each task box its line, so that ticking it changes that one", () => {
    const md = "Text\n\n- [ ] one\n  - [x] two\n\n> - [ ] quoted\n\n```\n- [ ] code\n```\n- [ ] one";
    const boxes = [
      ...html(md, { boxes: true }).matchAll(
        /<input type="checkbox"( checked)?(?: data-box="(\d+)" data-text="[^"]*")?( disabled)? aria-label="[^"]*">/g,
      ),
    ].map((m) => [m[2], !!m[1]]);
    expect(boxes).toEqual([
      ["2", false],
      ["3", true],
      [undefined, false],
      ["10", false],
    ]);
    expect(html(md)).not.toContain("data-box");
    // Whoever hears the text is told what each is for.
    expect(html('- [ ] **oil** for "Ada" & [me](https://x.example)\n  - more')).toContain(
      'aria-label="oil for &quot;Ada&quot; &amp; me">',
    );
  });

  it("escapes what tries to be HTML", () => {
    for (const md of [
      "<script>alert(1)</script>",
      '<img src=x onerror="alert(1)">',
      "[x](javascript:alert(1))",
      "[x](JaVaScRiPt:alert(1))",
      "[x](//evil.example)",
      "[x](/\\evil.example)",
      "[x](data:text/html,x)",
      '[x](https://a.example/"onmouseover="alert(1))',
      '!["onload=alert(1)](https://a.example/x.png)',
      '<https://a.example/"onclick=x>',
      '```"><script>\nx\n```',
      "&lt;script&gt;",
      "+++ <b>x\n<i>\n+++",
      "<details open onclick=x>\n<summary><script></summary>",
      "`<b>`",
      "**<b>**",
      "| <b> |\n|---|\n| <i> |",
      "\u0001 5\u0001 - [ ] \u0001 9\u0001",
      "[a](https://user:pass@a.example)",
      "https://a.example/<script>",
      "[<img src=x>](https://a.example)",
      "https://[::1",
      "HAR-1<b>",
    ]) {
      const out = html(md, { boxes: true });
      expect(problem(out), `${md} → ${out}`).toBeUndefined();
      expect(out).not.toMatch(/javascript:|<script|<b>|<i>/i);
    }
  });

  it("writes only its own tags, well nested, whatever the text is", () => {
    const pieces = [
      "**",
      "*",
      "__",
      "_",
      "~~",
      "`",
      "``",
      "```",
      "\n",
      "\n\n",
      "- ",
      "- [ ] ",
      "- [x] ",
      "1. ",
      "  ",
      "    ",
      "> ",
      "# ",
      "|",
      "|---|",
      "\n|--|:-:|\n",
      "+++ ",
      "+++",
      "<details>",
      "</details>",
      "<summary>",
      "</summary>",
      "[",
      "]",
      "(",
      ")",
      "](",
      "![",
      "<",
      ">",
      '"',
      "'",
      "&",
      "&lt;",
      "&#39;",
      "\\",
      "https://a.example/x",
      "https://pages.example.com/a/" + PAGE,
      "javascript:alert(1)",
      "mailto:a@b.example",
      "HAR-1",
      "HAR-2",
      "HAR-",
      PICTURE,
      "word",
      "日本語",
      "「」",
      "---",
      "***",
      "\u0001",
      "\u00013\u0001",
      "\u0000",
      "<script>",
      "<br>",
      "onerror=",
      "=",
      " ",
      "\t",
      "\r\n",
      "🎉",
    ];
    let seed = 20261223;
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let k = 0; k < 6000; k++) {
      const md = Array.from({ length: 1 + next(24) }, () => pieces[next(pieces.length)]).join("");
      const out = html(md, { boxes: next(2) === 0 });
      const wrong = problem(out);
      if (wrong) throw new Error(`${wrong}\n${JSON.stringify(md)}\n${out}`);
      if (/[\u0000\u0001]/.test(out)) throw new Error(`a mark left in ${JSON.stringify(md)}`);
    }
  });

  it("takes no longer over a hostile text than its length asks for", () => {
    const n = 20_000;
    const PICTURE_LINK = `![a](${PICTURE})`;
    for (const [name, md] of Object.entries({
      stars: "*a ".repeat(n),
      bold: "**a ".repeat(n),
      under: "_a ".repeat(n),
      strikes: "~~a ".repeat(n),
      ticks: "`a``".repeat(n),
      run: "`".repeat(n * 4),
      brackets: "[".repeat(n * 4),
      links: "[a](".repeat(n),
      images: "![".repeat(n),
      angle: "<".repeat(n * 4),
      angles: "<https://".repeat(n),
      quotes: ">".repeat(5000),
      nested: Array.from({ length: 900 }, (_, i) => `${" ".repeat(i * 2)}- x`).join("\n"),
      folds: "+++ a\n".repeat(n),
      details: "<details>\n".repeat(n),
      pipes: "|".repeat(n * 4),
      table: "a|b\n-|-\n" + "a|b\n".repeat(n),
      rows: "|".repeat(1500) + "\n|" + "-|".repeat(1500) + "\n" + ("|".repeat(1500) + "\n").repeat(30),
      urls: "https://a".repeat(n),
      keys: "HAR-".repeat(n),
      spaces: " ".repeat(n * 5),
      dashes: "- ".repeat(n),
      hashes: "# ".repeat(n),
      parens: "[a](" + "(".repeat(n),
      mixed: "*_~~`[<".repeat(n),
      numbers: "1".repeat(n * 5),
      rules: "* * ".repeat(n),
      slashes: "\\".repeat(n * 5),
      lines: "a\n".repeat(n),
      fences: "```\n~~~\n".repeat(n),
      heading: `# a${" ".repeat(n * 4)}x`,
      closings: `# a${" #".repeat(n * 2)} x`,
      address: `https://a.example/${")".repeat(n * 4)}`,
      dots: `https://a.example/${".".repeat(n * 4)}`,
      oneEnd: `${"[a](".repeat(n)})`,
      angled: "[a](<".repeat(n),
      title: `[a](b "${"x".repeat(n * 4)}`,
      items: "- a\n\n\n".repeat(n),
      gap: `- a\n${"\n".repeat(n * 4)}b`,
      spacedFold: `+++ a${" ".repeat(n * 4)}b\u2028`,
      foldsInside: `${"+++ a\n".repeat(38)}+++ b${" ".repeat(n * 4)}c\u2028`,
      foldsDeep: `${"+++ a\n".repeat(2000)}+++ b${" ".repeat(n * 2)}c\u2028`,
      spacedDetails: `<details>${" ".repeat(n * 4)}x`,
      spacedList: `- ${" ".repeat(n * 4)}\u2028x`,
      spacedFence: `\`\`\`${"a".repeat(n * 4)}\``,
      gapInItem: `- a\n${"\n".repeat(n * 4)}  b`,
      wide: `${"|a".repeat(n / 2)}\n${"|-".repeat(n / 2)}\n${"|\n".repeat(n)}`,
      notAddresses: "http://%/".repeat(n),
      ticksInStar: `*${"`".repeat(n * 4)}x`,
      runsInStars: Array.from({ length: 440 }, (_, i) => `*${"`".repeat(i + 1)}`).join(" "),
      nestedLinks: `${"[".repeat(n)}${"](b)".repeat(n)}`,
      spacedLink: `[a](${" ".repeat(n * 4)}`,
      spacedAfter: `[a](b${" ".repeat(480)}`.repeat(200),
      pictures: `${PICTURE_LINK} `.repeat(n),
      named: "HAR-1 ".repeat(n),
      pages: `[](/a/${PAGE}) `.repeat(n),
      divider: `a|b\n${"-".repeat(n * 4)}x`,
      dividers: `a|b\n${"|-".repeat(n * 2)}x`,
      mail: `<a@${"a.".repeat(n * 2)}>`,
      summary: `<details><summary>${"x".repeat(n * 4)}`,
      words: "a*".repeat(n * 2),
      runs: Array.from({ length: 400 }, (_, i) => "`".repeat(i + 1)).join(" "),
    })) {
      const text = md.slice(0, 100_000);
      const t = cpuTime();
      const out = html(text, {
        boxes: true,
        issue: () => ({ title: "x".repeat(300), closed: false }),
        page: () => "x".repeat(300),
      });
      const line = firstLine(text);
      const took = cpuTime() - t;
      expect(took, `${name} took ${took} ms`).toBeLessThan(600);
      expect(problem(out), name).toBeUndefined();
      expect(line.length, name).toBeLessThanOrEqual(160);
      expect(out.length, `${name} became long`).toBeLessThan(3_000_000);
    }
  });

  it("finds a text's first line for a list", () => {
    expect(firstLine("\n**Goal**: see [the plan](https://x.example)\n\nmore")).toBe("Goal: see the plan");
    // A heading alone says little ("Now"), so what stands under it comes along.
    expect(firstLine("## Now\n\nThe form is out.\n\n## Next")).toBe("Now: The form is out.");
    expect(firstLine("# Plan\n## What is it?\n- a **list**")).toBe("What is it? a list");
    expect(firstLine("## Only this")).toBe("Only this");
    expect(firstLine(`## Long\n${"x".repeat(300)}`, 20)).toBe("Long: xxxxxxxxxxxxx…");
    expect(firstLine("```\ncode\n```")).toBe("code");
    expect(firstLine("- [ ] first")).toBe("first");
    expect(firstLine("")).toBe("");
  });

  it("takes for that line what somebody else said only where nothing else stands", () => {
    expect(firstLine("> Hemp or steel?\n\nSteel.")).toBe("Steel.");
    expect(firstLine("## Rope\n> Hemp or steel?\n\nSteel.")).toBe("Rope: Steel.");
    expect(firstLine("> Hemp or steel?\n> And when?")).toBe("Hemp or steel?");
    expect(firstLine("## Rope\n> Hemp or steel?")).toBe("Rope: Hemp or steel?");
  });

  it("takes the marks from a few lines for an excerpt, wherever they are cut", () => {
    expect(
      plainText("# Tides\n\nThe **height** at _noon_ and *night*.\n\n| Port | High |\n|---|--:|\n| South | 1.4 m |"),
    ).toBe("Tides The height at _noon_ and night. Port High South 1.4 m");
    expect(
      plainText("- [x] Sails\n- [ ] Ask [the keeper](/a/0123456789abcdef)\n> > said `so`\n\n---\n```js\nrun()\n```"),
    ).toBe("Sails Ask the keeper said so run()");
    expect(plainText("…789abcdef) has them.\n\nSee [the tab")).toBe("…has them. See the tab");
    expect(plainText("…keeper](/a/0123456789abcdef) has them, and [the table](/a/01234")).toBe(
      "…keeper has them, and the table",
    );
    // What only looks like it stays.
    expect(plainText("Fine :) 2 * 3 * 4, snake_case, #5")).toBe("Fine :) 2 * 3 * 4, snake_case, #5");
  });

  it("cuts a long line between letters as one sees them, and not inside a number", () => {
    const family = "👨‍👩‍👧";
    expect(firstLine(family.repeat(5), 3)).toBe(`${family.repeat(2)}…`);
    expect(firstLine("10% → 30% → 100%", 14)).toBe("10% → 30% → …");
    expect(firstLine("It costs 12,500 at most", 14)).toBe("It costs …");
    expect(firstLine("It costs 12. Not more", 13)).toBe("It costs 12.…");
    expect(firstLine("1".repeat(20), 10)).toBe(`${"1".repeat(9)}…`);
  });
});
