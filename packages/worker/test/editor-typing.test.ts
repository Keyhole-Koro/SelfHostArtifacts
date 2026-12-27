/** What the editor makes of what somebody types and presses: signs of Markdown, Enter, Tab, Backspace, the buttons. */
import { describe, expect, it } from "@rolltop/testing";
import { selectAll } from "prosemirror-commands";
import { Fragment, type Node } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";
import { pastedAsItIs } from "../src/pages/editor/text/clipboard.ts";
import {
  DEEDS,
  linkAt,
  listAt,
  making,
  putPictures,
  setLink,
  styleOf,
  takeOver,
} from "../src/pages/editor/text/commands.ts";
import { asAddress, typedAddress } from "../src/pages/editor/text/links.ts";
import { read } from "../src/pages/editor/text/read.ts";
import { Writing } from "./support/writing.ts";

const cases = (all: [what: string, before: string, does: (one: Writing) => unknown, after: string][]) => {
  for (const [what, before, does, after] of all)
    it(what, () => {
      const one = new Writing(before);
      does(one);
      expect(one.md).toBe(after);
      expect(new Writing(one.md).md).toBe(after);
    });
};
const types = (what: string, keys: string, after: string): [string, string, (one: Writing) => unknown, string] => [
  what,
  "",
  (one) => one.types(keys),
  after,
];

describe("signs of Markdown that are typed", () => {
  cases([
    types("a heading", "## Tide⏎High at noon", "## Tide\n\nHigh at noon\n"),
    types("one with the signs of a Japanese keyboard", "＃　潮", "# 潮\n"),
    types("a list", "- red⏎blue", "- red\n- blue\n"),
    types("a list as Japanese write it", "・赤⏎青", "- 赤\n- 青\n"),
    types("a list with the signs of a Japanese keyboard", "ー　赤⏎青", "- 赤\n- 青\n"),
    types("a list with numbers, with them", "２。 赤⏎青", "2. 赤\n3. 青\n"),
    types("a list with numbers, from any on", "3. red⏎blue", "3. red\n4. blue\n"),
    types("a list in a list", "- red⏎⇥dark⏎⇤blue", "- red\n  - dark\n- blue\n"),
    types("the end of a list", "- red⏎⏎done", "- red\n\ndone\n"),
    types("tasks", "- [ ] sail⏎swim", "- [ ] sail\n- [ ] swim\n"),
    types("tasks without a list before them", "[x] sail⏎swim", "- [x] sail\n- [ ] swim\n"),
    types("tasks with the signs of a Japanese keyboard", "［ｘ］　帆⏎「　」　綱", "- [x] 帆\n- [ ] 綱\n"),
    types("words in the brackets of a quotation", "「x」 と言う", "「x」 と言う\n"),
    types("a quote", "> said⏎so⏎⏎then", "> said\n>\n> so\n\nthen\n"),
    types("code", "```js⏎let a;⏎let b;", "```js\nlet a;\nlet b;\n```\n"),
    types("a line across", "above⏎---⏎below", "above\n\n---\n\nbelow\n"),
    types(
      "a table",
      "| Boat | Colour |⏎one⇥red⇥two⇥blue",
      "| Boat | Colour |\n| --- | --- |\n| one | red |\n| two | blue |\n",
    ),
    types("a macro", "{{toc}}⏎text", "{{toc}}\n\ntext\n"),
    types("a field", "Name: {{field}}, and {{field: Mika}}.", "Name: {{field}}, and {{field: Mika}}.\n"),
    types("bold, italic, struck and code", "**a b** *c* __d__ _e_ ~~f~~ `g` h", "**a b** *c* __d__ _e_ ~~f~~ `g` h\n"),
    types("bold beside Japanese brackets", "これは**「朝」**です", "これは<strong>「朝」</strong>です\n"),
    types("names with lines in them", "snake_case_name and __init__.py", "snake_case_name and __init__.py\n"),
    types("a multiplication", "2 * 3 * 4", "2 * 3 * 4\n"),
    types("one that Markdown would take for italics", "2*3*4", "2\\*3\\*4\n"),
    types("a link", "See [the plan](/a/plan) now", "See [the plan](/a/plan) now\n"),
    types("a picture of the page", "![Boat](boat.png)", "![Boat](boat.png)\n"),
    types("an address", "See https://example.com/a_b_c.", "See https://example.com/a_b_c.\n"),
    types("words after code at the end of a line", "`a`b", "`a`b\n"),
  ]);

  cases([
    [
      "are signs in code",
      "```\nx\n```\n",
      (one) => one.goes("x").types("⏎# a **b**⏎- c"),
      "```\nx\n# a **b**\n- c\n```\n",
    ],
    ["are signs in code in a line", "Run `a` now\n", (one) => one.goes("a").types(" *b*"), "Run `a *b*` now\n"],
    [
      "begin a task behind a box that waits for its words",
      "- [ ]\n",
      (one) => one.selects([3, 3]).types("sail"),
      "- [ ] sail\n",
    ],
    [
      "leave a box that waits for its words as it is",
      "Do:\n\n- [ ]\n",
      (one) => one.goes("Do:").types(" now"),
      "Do: now\n\n- [ ]\n",
    ],
    ["are words where a box stands alone in what is written", "", (one) => one.types("- [x]"), "- \\[x]\n"],
    ["make no link of a script", "", (one) => one.types("[a](javascript:b)"), "\\[a](javascript:b)\n"],
    ["are only signs after Backspace", "", (one) => one.types("# ⌫a"), "\\# a\n"],
    ["are only signs after Backspace, also in a line", "", (one) => one.types("**a**⌫"), "\\*\\*a\\*\\*\n"],
  ]);
});

describe("addresses in a text", () => {
  /** The links in a text, each with its words. */
  function linksOf(doc: Node): string[] {
    const links: string[] = [];
    doc.descendants(({ marks, text }) => {
      const link = marks.find(({ type }) => type.name === "link");
      if (link) links.push(`${text} → ${link.attrs["href"]}`);
    });
    return links;
  }
  /** The same text, in which nobody has said yet which addresses are links. */
  const unsaid = (line: Node) =>
    line.copy(
      Fragment.from(line.children.map((node) => node.mark(node.marks.filter(({ attrs }) => attrs["auto"] !== "")))),
    );

  it("are links in the editor as far as they are on the page", () => {
    for (const md of [
      "See https://example.com/a_b(c), or https://example.com/a).",
      "www.example.com? HTTP://a.example/x; そしてhttps://b.exampleです。",
      "a.b@example.com, and x@y, and https://a-b.example/?q=1&r=2#top.",
      "Not https:// nor www. nor http://.",
      "**https://bold.example/x** and *www.i.example*",
      "`https://code.example` [https://words.example](/a/x) https\\://none.example",
    ]) {
      const doc = read(md);
      const one = new Writing("x");
      one.does(making((tr) => tr.replaceWith(0, tr.doc.content.size, unsaid(doc.child(0)))));
      expect(linksOf(one.state.doc), md).toEqual(linksOf(doc));
    }
  });
});

describe("an address that somebody writes where one is asked for", () => {
  it("is one of a site, of a page or a place here, or of a file beside the text", () => {
    const written = {
      "https://example.com/tide?at=noon": "https://example.com/tide?at=noon",
      " www.example.com ": "https://www.example.com",
      "example.com": "https://example.com",
      "a.example.com:8080/tide": "https://a.example.com:8080/tide",
      "mika@example.com": "mailto:mika@example.com",
      "tel:+123": "tel:+123",
      "/a/abc": "/a/abc",
      "#noon": "#noon",
      "tide.txt": "tide.txt",
      "example.com/tide.txt": "https://example.com/tide.txt",
    };
    for (const [words, href] of Object.entries(written)) expect(typedAddress(words), words).toBe(href);
  });
  it("and no words of a title", () => {
    for (const words of [
      "",
      "Tide",
      "Tide tables",
      "潮の表",
      "v1.2",
      "see example.com",
      "javascript:alert(1)",
      "/",
      "#",
    ])
      expect(typedAddress(words), words).toBe(undefined);
  });
  it("is an address without a site only there, not in what is pasted on words", () => {
    expect(asAddress(" https://example.com/tide ")).toBe("https://example.com/tide");
    expect(asAddress("example.com")).toBe(undefined);
    expect(asAddress("https://example.com and more")).toBe(undefined);
  });
});

describe("keys in the editor", () => {
  cases([
    [
      "Backspace makes a paragraph of a heading",
      "# Tide\n",
      (one) => one.goes("Tide").goesToStart().types("⌫"),
      "Tide\n",
    ],
    [
      "Backspace takes an item out of its list",
      "- a\n- b\n",
      (one) => one.goes("b").goesToStart().types("⌫"),
      "- a\n\nb\n",
    ],
    ["Backspace takes a line out of a quote", "> a\n", (one) => one.goes("a").goesToStart().types("⌫"), "a\n"],
    [
      "Backspace joins what is not more than a paragraph",
      "a\n\nb\n",
      (one) => one.goes("b").goesToStart().types("⌫"),
      "ab\n",
    ],
    ["Backspace takes one letter", "abc\n", (one) => one.goes("abc").types("⌫"), "ab\n"],
    ["Enter in the middle of a task", "- [x] ab\n", (one) => one.goes("a").types("⏎"), "- [x] a\n- [ ] b\n"],
    ["Enter with Shift goes on in the paragraph", "a\n", (one) => one.goes("a").types("↵b"), "a\\\nb\n"],
    [
      "Enter in a table goes to the cell below",
      "| a | b |\n| - | - |\n| c | d |\n",
      (one) => one.goes("b").types("⏎").types("!"),
      "| a | b |\n| - | - |\n| c | d! |\n",
    ],
    [
      "and into a new row",
      "| a | b |\n| - | - |\n| c | d |\n",
      (one) => one.goes("d").types("⏎").types("e"),
      "| a | b |\n| - | - |\n| c | d |\n|  | e |\n",
    ],
    ["Tab in code makes room", "```\na\n```\n", (one) => one.goes("a").types("⇥b"), "```\na  b\n```\n"],
    ["Tab leaves a paragraph as it is", "a\n", (one) => one.goes("a").types("⇥"), "a\n"],
    ["to the right out of code", "`a`\n", (one) => one.goes("a").types("→b"), "`a`b\n"],
    [
      "bold by a key",
      "a b\n",
      (one) => one.selects("b").presses({ key: "b", keyCode: 66, ctrlKey: true }),
      "a **b**\n",
    ],
  ]);
});

describe("the buttons of the editor", () => {
  cases([
    ["a heading, and none", "a\n", (one) => one.goes("a").does("h2", "h1"), "# a\n"],
    ["text again", "## a\n", (one) => one.goes("a").does("text"), "a\n"],
    [
      "a quote, and none",
      "a\n\nb\n",
      (one) => one.goes("a").does("quote").goes("b").does("quote", "quote"),
      "> a\n\nb\n",
    ],
    ["text in place of a quote", "> a\n", (one) => one.goes("a").does("text"), "a\n"],
    ["code of several lines", "a **b**\n\nc\n", (one) => one.selects("a b").does("pre"), "```\na b\n```\n\nc\n"],
    ["a list, and none", "a\n", (one) => one.goes("a").does("bullets", "bullets"), "a\n"],
    ["another list", "- a\n- b\n", (one) => one.goes("a").does("numbers"), "1. a\n2. b\n"],
    [
      "a tick with a key",
      "- [ ] a\n  - [ ] b\n",
      (one) => one.goes("b").presses({ key: "Enter", keyCode: 13, ctrlKey: true }),
      "- [ ] a\n  - [x] b\n",
    ],
    ["boxes for a list", "- a\n- [x] b\n", (one) => one.goes("a").does("tasks"), "- [ ] a\n- [x] b\n"],
    ["no boxes", "- [ ] a\n- [x] b\n", (one) => one.goes("a").does("bullets"), "- a\n- b\n"],
    ["a list that goes on", "- a\n\nb\n\n- c\n", (one) => one.goes("b").does("bullets"), "- a\n- b\n- c\n"],
    ["a list of tasks", "a\n", (one) => one.goes("a").does("tasks"), "- [ ] a\n"],
    [
      "a table where nothing is",
      "",
      (one) => one.does("table").types("Boat"),
      "| Boat |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n",
    ],
    [
      "a table after a paragraph",
      "a\n\nb\n",
      (one) => one.goes("a").does("table").types("c"),
      "a\n\n| c |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n\nb\n",
    ],
    [
      "a row and a column",
      "| a |\n| - |\n| b |\n",
      (one) => one.goes("b").does("row-before", "column-after"),
      "| a |  |\n| --- | --- |\n|  |  |\n| b |  |\n",
    ],
    [
      "a column at the right",
      "| a | b |\n| - | - |\n| c | d |\n",
      (one) => one.goes("d").does("right"),
      "| a | b |\n| --- | ---: |\n| c | d |\n",
    ],
    ["no table", "a\n\n| b |\n| - |\n", (one) => one.goes("b").does("table-gone"), "a\n"],
    [
      "a line across, a list of pages",
      "a\n",
      (one) => one.goes("a").does("rule", "children").types("b"),
      "a\n\n---\n\n{{children}}\n\nb\n",
    ],
    ["a field", "Name:\n", (one) => one.goes("Name:").types(" ").does("field"), "Name: {{field}}\n"],
    ["a link on words", "the plan\n", (one) => one.selects("plan").does(setLink("/a/x", "Plan")), "the [plan](/a/x)\n"],
    [
      "a link where nothing is selected",
      "See\n",
      (one) => one.goes("See").types(" ").does(setLink("/a/x", "Plan")).types("."),
      "See [Plan](/a/x).\n",
    ],
    [
      "a link that leads elsewhere",
      "[plan](/a/x)\n",
      (one) => one.goes("pl").does(setLink("/a/y", "Other")),
      "[plan](/a/y)\n",
    ],
    ["no link", "[**the** plan](/a/x)\n", (one) => one.goes("pl").does("unlink"), "**the** plan\n"],
    [
      "no link of an address",
      "At https://www.a.example.\n",
      (one) => one.goes("https").does("unlink"),
      "At https\\://www\\.a.example.\n",
    ],
    [
      "a link with an address as its words",
      "Plan: <https://a.example>\n",
      (one) => one.goes("https").does(setLink("/a/y", "")),
      "Plan: [https://a.example](/a/y)\n",
    ],
    [
      "pictures",
      "a\n",
      (one) =>
        one
          .goes("a")
          .does(
            putPictures([
              { src: "b.png", alt: "B" },
              { src: "c.png", alt: "" },
            ]),
          )
          .types("d"),
      "a\n\n![B](b.png)\n\n![](c.png)\n\nd\n",
    ],
    ["undone and done again", "a\n", (one) => one.goes("a").types("b").does("undo", "redo", "undo"), "a\n"],
  ]);

  it("work with all of a text selected, once more and back again", () => {
    const one = new Writing("# Tide\n\nhigh\n\nlow\n").selects("high");
    one.tries(selectAll);
    for (const { does, isOn } of Object.values(DEEDS)) {
      does(one.state);
      isOn?.(one.state);
    }
    expect(one.does("bullets").md).toBe("- # Tide\n- high\n- low\n");
    one.tries(selectAll);
    expect(DEEDS.bullets.isOn!(one.state)).toBe(true);
    expect(one.does("bullets").md).toBe("# Tide\n\nhigh\n\nlow\n");
    one.tries(selectAll);
    expect(one.does("text", "quote").md).toBe("> Tide\n>\n> high\n>\n> low\n");
    one.tries(selectAll);
    expect(one.does("text", "rule").md).toBe("Tide\n\nhigh\n\nlow\n\n---\n");
  });

  it("tell what one is writing in", () => {
    const one = new Writing("# a\n\n> b\n\n- [ ] c\n\n1. d\n\n**e** f [g h](/a/x)\n");
    expect(styleOf(one.goes("a").state)).toBe("h1");
    expect(styleOf(one.goes("b").state)).toBe("quote");
    expect(listAt(one.goes("c").state)).toBe("tasks");
    expect(listAt(one.goes("d").state)).toBe("numbers");
    expect(DEEDS.strong.isOn?.(one.selects("e").state)).toBe(true);
    expect(DEEDS.strong.isOn?.(one.selects("e f").state)).toBe(false);
    expect(linkAt(one.goes("g").state)?.mark.attrs["href"]).toBe("/a/x");
    expect(linkAt(one.goes("f").state)).toBeUndefined();
  });
});

describe("plain text that is copied and pasted", () => {
  it("is Markdown where it is more than words", () => {
    const one = new Writing(
      "# Tide\n\n*  **high** at noon\n*  low\n\n| a | b |\n|--|--|\n| c | d |\n\n```js\nlet a;\nlet b;\n```\n",
    );
    expect(one.selects("high at").copies).toBe("high at");
    expect(one.selects("let a;\nlet b;").copies).toBe("let a;\nlet b;");
    const all = one.selects([0, one.doc.content.size]).copies;
    expect(all).toBe(
      "# Tide\n\n*  **high** at noon\n*  low\n\n| a | b |\n|--|--|\n| c | d |\n\n```js\nlet a;\nlet b;\n```",
    );
    expect(one.does(selectsCells("a", "d")).copies).toBe("| a | b |\n|--|--|\n| c | d |");
    expect(one.does(selectsCells("b", "d")).copies).toBe("| b |\n| --- |\n| d |");
  });

  cases([
    [
      "words go into the line",
      "See here\n",
      (one) => one.goes("See").pastes(" the **plan**"),
      "See the **plan** here\n",
    ],
    [
      "Markdown becomes what it means",
      "a\n",
      (one) => one.goes("a").pastes("\r\n\r\n## b\r\n\r\n- c\r\n- d").types("!"),
      "a\n\n## b\n\n- c\n- d!\n",
    ],
    ["in an empty text, a heading stays one", "", (one) => one.pastes("# b\n\nc"), "# b\n\nc\n"],
    ["items go on with a list", "- a\n", (one) => one.goes("a").types("⏎").pastes("- b\n- c"), "- a\n- b\n- c\n"],
    [
      "lines without any sign stay lines",
      "",
      (one) => one.pastes("赤い船\n青い船\n\n白い船"),
      "赤い船\\\n青い船\n\n白い船\n",
    ],
    ["lines of Markdown are one paragraph", "", (one) => one.pastes("*red*\nblue"), "*red*\nblue\n"],
    [
      "as it is, nothing is a sign",
      "a\n",
      (one) => one.goes("a").pastes(pastedAsItIs(" # b\n- c\n\nd **e**\n")),
      "a # b\\\n\\- c\n\nd \\*\\*e\\*\\*\n",
    ],
  ]);
});

describe("a text that was changed elsewhere", () => {
  const md = "\n# Tide\n\n| a|b |\n|--|--|\n| c|d |\n\n- red\n- blue\n\nend\n";
  const takes = (text: string) => (one: Writing) => one.does(making((tr) => takeOver(tr, text, one.asWritten)));
  cases([
    ["is taken over", md, takes("# Tides\n\n- red\n* blue\n"), "# Tides\n\n- red\n* blue\n"],
    ["with each space of it", md, takes(md.replace("| c|d |", "| c | d |")), md.replace("| c|d |", "| c | d |")],
    ["and can be taken back", md, (one) => takes("new\n\n\n")(one).does("undo"), md],
  ]);

  it("stands there letter by letter, also what its last line ends with", () => {
    for (const text of [
      "",
      "\n",
      "one",
      "one\n",
      "\n\none\n\n\n",
      "- a\n- b",
      "```\none",
      "| a |\n|--|\n|b|",
      "[x]: /y",
    ])
      expect(takes(text)(new Writing()).md).toBe(text);
    expect(takes("one")(new Writing()).goes("one").types("⏎two").md).toBe("one\n\ntwo");
  });

  it("leaves one where one was, in what is still the same", () => {
    const one = new Writing(md).goes("red");
    takes(md.replace("Tide", "High tide").replace("end", "the end"))(one).types("!");
    expect(one.md).toBe(md.replace("Tide", "High tide").replace("end", "the end").replace("red", "red!"));
    const [tide, , list] = one.doc.children;
    takes(one.md.replace("the end", "an end"))(one);
    expect(one.doc.child(0)).toBe(tide);
    expect(one.doc.child(2)).toBe(list);
  });
});

/** Selects the cells from the one with these words to the one with those. */
const selectsCells = (from: string, to: string): Command =>
  making((tr) => {
    const cells: Record<string, number> = {};
    tr.doc.descendants((node, at) => {
      if (node.type.spec["tableRole"]?.includes("cell")) cells[node.textContent] = at;
    });
    return tr.setSelection(CellSelection.create(tr.doc, cells[from]!, cells[to]!));
  });
