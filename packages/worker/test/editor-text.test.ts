import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "@rolltop/testing";
import { joinBackward, setBlockType, splitBlock, toggleMark, wrapIn } from "prosemirror-commands";
import type { Node } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import type { Command } from "prosemirror-state";
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow } from "prosemirror-tables";
import { making } from "../src/pages/editor/text/commands.ts";
import { lookOf } from "../src/pages/editor/text/look.ts";
import { placeOf, wordsAt } from "../src/pages/editor/text/place.ts";
import { read } from "../src/pages/editor/text/read.ts";
import { schema } from "../src/pages/editor/text/schema.ts";
import { MARKED } from "../src/render/doc.ts";
import { Writing } from "./support/writing.ts";

const { nodes, marks } = schema;

const ROOT = join(import.meta.dirname, "../../..");
const TEXTS = ["README.md", "docs/code.md", "packages/cli/README.md"].concat(
  readdirSync(join(ROOT, "skills"), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".md"))
    .map((path) => `skills/${path}`),
);

describe("a text in the editor", () => {
  it("is taken apart by the parser that draws the page", () => {
    const { version } = JSON.parse(
      readFileSync(join(ROOT, "packages/worker/node_modules/marked/package.json"), "utf8"),
    );
    expect(MARKED.url).toContain(`marked@${version}/`);
  });

  for (const path of TEXTS)
    it(`stays letter by letter as it came where nobody changes it: ${path}`, () => {
      const md = readFileSync(join(ROOT, path), "utf8");
      const lines = md.split("\n");
      const text = new Writing(md);
      expect(text.md).toBe(md);

      // One letter more in one part after the other: all other lines stay.
      const ends: number[] = [];
      text.doc.descendants((node, at) => {
        if (node.isTextblock && node.childCount) ends.push(at + node.nodeSize - 1);
      });
      for (const end of ends) {
        const now = new Writing(md).selects([end, end]).puts("X").md.split("\n");
        expect(now).toHaveLength(lines.length);
        const changed = now.filter((line, i) => line !== lines[i]);
        expect(changed).toHaveLength(1);
        expect(changed[0]!).toContain("X");
      }
    });

  const CASES: [what: string, before: string, change: (text: Writing) => void, after: string][] = [
    [
      "a new item has the sign of its list",
      "* a\n* b\n",
      (text) => text.goes("b").does(splitListItem(nodes.item)).puts("c"),
      "* a\n* b\n* c\n",
    ],
    [
      "and as much distance as the others",
      "-   a\n\n-   b\n",
      (text) => text.goes("b").does(splitListItem(nodes.item)).puts("c"),
      "-   a\n\n-   b\n\n-   c\n",
    ],
    [
      "numbers count on, and what stands in an item moves along with its sign",
      `${"abcdefgh".replace(/./g, (letter, i) => `${i + 1}. ${letter}\n`)}9. i\n   - deep\n`,
      (text) => text.goes("a").does(splitListItem(nodes.item)).puts("new"),
      `1. a\n2. new\n${"bcdefgh".replace(/./g, (letter, i) => `${i + 3}. ${letter}\n`)}10. i\n    - deep\n`,
    ],
    [
      "but not where each item has the same",
      "1. a\n1. b\n",
      (text) => text.goes("b").does(splitListItem(nodes.item)).puts("c"),
      "1. a\n1. b\n1. c\n",
    ],
    [
      "a list right after another has another sign, or both would be one",
      "- a\n\ntext\n",
      (text) => text.goes("text").does(wrapInList(nodes.bullets)),
      "- a\n\n* text\n",
    ],
    [
      "an item goes further in",
      "1. a\n2. b\n",
      (text) => text.goes("b").does(sinkListItem(nodes.item)),
      "1. a\n   1. b\n",
    ],
    ["and out", "- a\n  - b\n- c\n", (text) => text.goes("b").does(liftListItem(nodes.item)), "- a\n- b\n- c\n"],
    [
      "a box that is ticked changes one letter",
      "- [ ] milk\n- [ ] *eggs*\n",
      (text) => text.does(making((tr) => tr.setNodeAttribute(1, "done", true))),
      "- [x] milk\n- [ ] *eggs*\n",
    ],
    [
      "bold",
      "The boats come in.\n",
      (text) => text.selects("boats ").does(toggleMark(marks.strong)),
      "The **boats** come in.\n",
    ],
    [
      "is a tag beside letters where the signs do not work",
      "港の「朝」は早い。\n",
      (text) => text.selects("「朝」").does(toggleMark(marks.strong)),
      "港の<strong>「朝」</strong>は早い。\n",
    ],
    [
      "words in bold keep the signs that they had",
      "A __bold__ and an _italic_ word\n",
      (text) => text.goes("bol").puts("l").goes("ita").puts("t"),
      "A __bolld__ and an _itatlic_ word\n",
    ],
    [
      "what lasts longer is around the other",
      "one two three\n",
      (text) => text.selects("two").does(toggleMark(marks.em)).selects("one two").does(toggleMark(marks.strong)),
      "**one *two*** three\n",
    ],
    ["code with a sign for code in it", "a `b` c\n", (text) => text.goes("b").puts("`"), "a `` b` `` c\n"],
    [
      "a link",
      "See the plan.\n",
      (text) => text.selects("plan").does(toggleMark(marks.link, { href: "/a/x y" })),
      "See the [plan](</a/x y>).\n",
    ],
    [
      "a link keeps the name of its address",
      "The [plan][p] and [notes].\n\n[p]: /a/plan 'All of it'\n[notes]: /a/notes\n",
      (text) => text.goes("The").puts("se"),
      "Thesse [plan][p] and [notes].\n\n[p]: /a/plan 'All of it'\n[notes]: /a/notes\n".replace("Thesse", "These"),
    ],
    [
      "until that is gone",
      "The [plan][p].\n\n[p]: /a/plan 'All of it'\n",
      (text) => text.selects("[p]: /a/plan 'All of it'").does(making((tr) => tr.deleteSelection())),
      'The [plan](/a/plan "All of it").\n',
    ],
    [
      "an address is a link by itself",
      "See\n",
      (text) => text.goes("See").puts(" https://example.com/a_b_c"),
      "See https://example.com/a_b_c\n",
    ],
    [
      "signs that are words",
      "a\n",
      (text) => text.goes("a").puts(" *b* 3 * 4 [x] <b> &amp; snake_case_name"),
      "a \\*b\\* 3 \\* 4 \\[x\\] \\<b> \\&amp; snake_case_name\n",
    ],
    [
      "and words that are the name of an address",
      "See [p].\n\nSee\n\n[p]: /a/plan\n",
      (text) => text.goes("See").puts(" [p]"),
      "See \\[p\\] [p].\n\nSee\n\n[p]: /a/plan\n",
    ],
    [
      "have a backslash only where it takes one",
      "a\n",
      (text) => text.goes("a").puts(" 3 * 4 = 12 [x] {y}"),
      "a 3 * 4 = 12 [x] {y}\n",
    ],
    [
      "also at the beginning",
      "a\n\nb\n",
      (text) => text.selects("a").puts("# 1").selects("b").puts("1. x"),
      "\\# 1\n\n1\\. x\n",
    ],
    [
      "a line break",
      "a b\n",
      (text) => text.selects(" ").does(making((tr) => tr.replaceSelectionWith(nodes.break.create()))),
      "a\\\nb\n",
    ],
    [
      "a table keeps the line under its first row",
      "|Boat|In|\n|:--|--:|\n|Blue|5|\n",
      (text) => text.goes("Blue").puts(" | red").does(addRowAfter),
      "|Boat|In|\n|:--|--:|\n| Blue \\| red | 5 |\n|  |  |\n",
    ],
    [
      "until it has other columns",
      "|Boat|In|\n|:--|--:|\n|Blue|5|\n",
      (text) => text.goes("Blue").does(addColumnAfter),
      "| Boat |  | In |\n| :--- | --- | ---: |\n| Blue |  | 5 |\n",
    ],
    [
      "without its first row, the next one names the columns",
      "| Boat | In |\n| --- | ---: |\n| Blue | 5 |\n| Red | 6 |\n",
      (text) => text.goes("Boat").does(deleteRow),
      "| Blue | 5 |\n| --- | ---: |\n| Red | 6 |\n",
    ],
    [
      "HTML, comments, fields and macros stay",
      "<!-- For later -->\n\n{{toc}}\n\nPress <kbd>K</kbd> and fill {{field: 1\\|2}} in.\n\n<details>\n<summary>More</summary>\n\nHidden\n\n</details>\n",
      (text) => text.goes("Press").puts(" on").goes("Hidden").puts(" words"),
      "<!-- For later -->\n\n{{toc}}\n\nPress on <kbd>K</kbd> and fill {{field: 1\\|2}} in.\n\n<details>\n<summary>More</summary>\n\nHidden words\n\n</details>\n",
    ],
    [
      "a heading with a line under it",
      "Harbour\n=======\n\nText\n",
      (text) => text.goes("Harbour").puts(" log"),
      "Harbour log\n=======\n\nText\n",
    ],
    [
      "but only the first two have one",
      "Harbour\n===\n",
      (text) => text.does(setBlockType(nodes.heading, { level: 3, under: "===" })),
      "### Harbour\n",
    ],
    ["a quote", "a\n\nb\n", (text) => text.selects([1, 4]).does(wrapIn(nodes.quote)), "> a\n>\n> b\n"],
    [
      "code that has such signs",
      "```js\nlet a;\n```\n",
      (text) => text.goes("let a;").puts("\n```"),
      "````js\nlet a;\n```\n````\n",
    ],
    [
      "what has no words is not kept",
      "a\n\n- b\n",
      (text) => text.goes("a").does(splitBlock).goes("b").does(splitListItem(nodes.item)),
      "a\n\n- b\n",
    ],
    [
      "two paragraphs in one",
      "a\nstill a\n\nb\n",
      (text) => text.goes("still a").selects([12, 12]).does(joinBackward),
      "a\nstill ab\n",
    ],
    ["the empty lines at its ends stay", "\n\na\n\n\n", (text) => text.goes("a").puts("b"), "\n\nab\n\n\n"],
    ["the first words", "", (text) => text.puts("Hello"), "Hello\n"],
  ];
  for (const [what, before, change, after] of CASES)
    it(what, () => {
      const text = new Writing(before);
      change(text);
      expect(text.md).toBe(after);
      expect(lookOf(read(text.md).children)).toBe(lookOf(text.doc.children));
    });
});

describe("whatever is done to a text", () => {
  const SOME = [
    "# Harbour\n\nBoats *come* in **at noon** and leave `late`.\nA second line\nand a third.\n\n- one\n- two\n  - deep\n  - er\n- three\n\n1. a\n2. b\n\n> said\n> so\n",
    "港の**「朝」**は早い。\n荷を降ろす。\n\n| 船 | 時刻 |\n| --- | ---: |\n| 青 | 5:00 |\n| 赤 | 6:30 |\n\n* [ ] 網\n* [x] 氷\n\n```js\nlet a = 1;\n```\n\n終わり\n",
    "Title\n=====\nText [a link](/a/x \"t\") and [ref][r] and https://example.com/x.\n\n1. one\n\n   more\n1. two\n\n---\n\nend\n\n[r]: https://ref.example 'R'\n",
    "Fill {{field}} and {{field: 12}} in.\n{{toc}}\n\n* a\n* b\n\n- c\n- d\n\ntext &copy; \\*kept\\* a<br>b <kbd>K</kbd>\n",
  ];
  const WORDS =
    "* ** _ ` [ ] [x] (a) # #_x 1. 2)_y - +_z > >_q | a|b < <b> </b> &amp; & \\ \\n ~ ~~ {{toc}} {{field}} 「 」 。 あ _ __ 　 x word ! ![ https://a.example/b_c_d www.example.com a@b.example --- === ``` ~~~ :-- <!-- 0 snake_case 3_*_4 __init__"
      .split(" ")
      .map((word) => word.replace(/_(?=.$)|^_+$/g, " "));

  const DEEDS: ((among: <Value>(some: readonly Value[]) => Value) => Command)[] = [
    ...Array.from({ length: 3 }, () => (among: <Value>(some: readonly Value[]) => Value): Command => {
      const word = among(WORDS);
      return making((tr) => tr.insertText(word));
    }),
    (among) => toggleMark(among([marks.strong, marks.em, marks.code, marks.strike])),
    (among) => toggleMark(among([marks.strong, marks.em, marks.code, marks.strike])),
    (among) =>
      toggleMark(marks.link, { href: among(["/a/abc", "https://x.example/a b", "p.md", "https://x.example/(1)"]) }),
    () => splitListItem(nodes.item),
    () => splitBlock,
    () => making((tr) => tr.deleteSelection()),
    (among) => setBlockType(nodes.heading, { level: among([1, 2, 3]) }),
    (among) => setBlockType(among([nodes.paragraph, nodes.pre])),
    (among) => wrapInList(among([nodes.bullets, nodes.numbers])),
    () => wrapIn(nodes.quote),
    (among) => among([liftListItem(nodes.item), sinkListItem(nodes.item), joinBackward]),
    (among) => among([addRowAfter, addColumnAfter, deleteColumn, deleteRow]),
  ];

  it("it is read again as it stood in the editor, and written again as it was", () => {
    for (let seed = 1; seed <= 2000; seed++) {
      const below = numbers(seed);
      const among = <Value>(some: readonly Value[]): Value => some[below(some.length)]!;
      const text = new Writing(among(SOME));
      const addresses = sourcesIn(text.doc);
      const did: string[] = [];
      for (let steps = 1 + below(6); steps; steps--) {
        const end = text.doc.content.size;
        const [from, further] = [below(end + 1), below(12)];
        const deed = among(DEEDS);
        did.push(`${DEEDS.indexOf(deed)} at ${from}`);
        text.selects([from, Math.min(end, from + further)]);
        // Some of these commands cannot stand it when nothing but the whole text is around what is selected.
        if (text.doc.resolve(from).depth) text.tries(deed(among));
      }
      text.doc.check();
      // What is written in one of these is Markdown and can mean anything.
      if (sourcesIn(text.doc) !== addresses) continue;
      const { md } = text;
      const again = new Writing(md);
      expect(lookOf(again.doc.children), `${seed}: ${did.join(", ")}\n${md}`).toBe(lookOf(text.doc.children));
      expect(again.md).toBe(md);
    }
  });
});

function sourcesIn(doc: Node): string {
  let all = "";
  doc.descendants((node) => {
    if (node.type === nodes.source) all += `${node.textContent}\n`;
  });
  return all;
}

/** Numbers by chance, the same ones for the same seed: below(n) is one from 0 to n - 1. */
function numbers(seed: number): (n: number) => number {
  let state = seed;
  return (n) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32) * n);
  };
}

describe("the place of somebody in a text, in the words that the page shows there", () => {
  const TEXT = "# Log\n\nThe **red** boat.\n\n- The hull\n- The red sail\n\n\n\nThe red boat sails.\n";
  const doc = read(TEXT);
  /** The place behind these words, the `nth` time that the text has them. */
  const behind = (words: string, nth = 0): number => {
    const all: number[] = [];
    doc.descendants((node, at) => {
      const i = node.text?.indexOf(words) ?? -1;
      if (i >= 0) all.push(at + i + words.length);
    });
    return all[nth]!;
  };

  it("is found again, behind a letter and before one, the second time as well as the first", () => {
    for (const at of [behind("Lo"), behind("red"), behind("red", 1), behind("The red boat sai"), behind("sails.")])
      expect(placeOf(doc, wordsAt(doc, at)!)).toBe(at);
    expect(wordsAt(doc, behind("red", 1))).toEqual({ words: "The red sail", at: 7, before: 0 });
    expect(wordsAt(doc, behind("red"))).toEqual({ words: "red", at: 2, before: 0, behind: true });
    expect(wordsAt(doc, behind("red", 2))?.before).toBe(0);
    expect(wordsAt(read("Red\n\nRed\n"), 7)).toEqual({ words: "Red", at: 1, before: 1 });
  });

  it("is at the words that come next where a line has none, and nowhere behind the last ones", () => {
    const empty = read("One\n\n- \n\nTwo\n");
    expect(wordsAt(empty, 8)).toEqual({ words: "Two", at: 0, before: 0 });
    expect(wordsAt(read("One\n\n- \n"), 8)).toBe(undefined);
  });

  it("is where the longest part of the words is, in a text that has not all of them", () => {
    const told = { words: "The red boat sails. It is fast", at: 29, before: 0, behind: true as const };
    expect(placeOf(doc, told)).toBe(behind("sails."));
    expect(placeOf(doc, { words: "Nothing of this", at: 0, before: 0 })).toBe(undefined);
  });
});
