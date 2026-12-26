/** What the editor does with a text beside writing in it: goes on at the same place elsewhere, and puts two sides together. */
import { describe, expect, it } from "@artifact/testing";
import { merge3 } from "../src/core/merge.ts";
import { type Choice, chosenLines, hasWords } from "../src/pages/editor/sides.ts";
import { placeInMarkdown, placeInText } from "../src/pages/editor/text/place.ts";
import { read } from "../src/pages/editor/text/read.ts";
import { Writing } from "./support/writing.ts";

describe("the place where one is", () => {
  const md = `# Tide

High **at noon**, [low](/a/x) at six.

- red
- [x] dark blue

| Boat | Colour |
| --- | --- |
| one | green |

\`\`\`js
let a;
\`\`\`

> said

{{toc}}

end
`;
  const WORDS = ["Tide", "High", "at noon", "at six.", "red", "dark", "Boat", "gre", "let", "said", "en"];

  it("is the same one in Markdown, and on the way back", () => {
    const isBehind = (words: string, written = words) => {
      const { doc, state, asWritten } = new Writing(md).goes(words);
      const place = placeInMarkdown(doc, state.selection.from, asWritten);
      expect(place, words).toBe(md.indexOf(written) + written.length);
      expect(placeInText(md, place), words).toBe(state.selection.from);
    };
    for (const words of WORDS) isBehind(words);
    isBehind("low", "[low](/a/x)");
  });

  it("is a near one, where the text has nothing of the kind", () => {
    const { doc } = new Writing(md);
    const near = (words: string, more: number) => {
      const at = placeInText(md, md.indexOf(words) + more);
      return doc.textBetween(0, Math.min(at, doc.content.size), "\n", "").slice(-12);
    };
    expect(near("(/a/x)", 3)).toContain("low");
    expect(near("```js", 4)).toContain("green");
    expect(near("{{toc}}", 3)).toContain("said");
  });

  it("stays in the text, whatever stands there", () => {
    for (const text of ["", "\n\n", "```\nlet", "| a", "<div>\n", "- ", "a\n\n\n\n"]) {
      const { doc, asWritten } = new Writing(text);
      for (let i = 0; i <= text.length; i++) expect(placeInText(text, i)).toBeGreaterThanOrEqual(0);
      for (let i = 0; i <= doc.content.size; i++)
        expect(placeInMarkdown(doc, i, asWritten)).toBeLessThanOrEqual(text.length);
    }
  });
});

describe("two sides of a text", () => {
  /** The text with what was chosen where both have changed it. */
  function chosen(base: string, mine: string, theirs: string, ...choices: (Choice | undefined)[]): string {
    const { parts } = merge3(base, mine, theirs, { mine: "me", theirs: "them" });
    return parts.flatMap((part) => (Array.isArray(part) ? part : chosenLines(part, choices.shift()))).join("\n");
  }
  const base = "# Tide\n\nHigh at noon.\n\nend\n";
  const [mine, theirs] = [base.replace("noon", "one"), base.replace("noon", "two")];

  it("one of them stays", () => {
    expect(chosen(base, mine, theirs, "mine")).toBe(mine);
    expect(chosen(base, mine, theirs, "theirs")).toBe(theirs);
  });

  it("both stay, each a paragraph of its own", () => {
    const both = "# Tide\n\nHigh at one.\n\nHigh at two.\n\nend\n";
    expect(chosen(base, mine, theirs, "both")).toBe(both);
    expect(chosen(base, mine, theirs), "as long as nobody has chosen").toBe(both);
    expect(read(both).childCount).toBe(4);
  });

  it("both stay in the list and in the table that they stand in", () => {
    expect(chosen("- a\n- b\n", "- a\n- red\n", "- a\n- blue\n", "both")).toBe("- a\n- red\n- blue\n");
    const table = "| a |\n|--|\n| b |\n";
    expect(chosen(table, table.replace("b", "red"), table.replace("b", "blue"), "both")).toBe(
      "| a |\n|--|\n| red |\n| blue |\n",
    );
  });

  it("both stay line by line in code, where an empty line would be a change of its own", () => {
    const both = { mine: ["  color: red;"], theirs: ["  color: blue;"] };
    expect(chosenLines(both, "both", true)).toEqual(["  color: red;", "  color: blue;"]);
    expect(chosenLines({ mine: [], theirs: ["  color: blue;"] }, "both", true)).toEqual(["  color: blue;"]);
  });

  it("of what one has taken away, the other's stays, unless somebody says that it goes", () => {
    const [gone, other] = [base.replace("High at noon.\n\n", ""), base.replace("noon", "two")];
    expect(chosen(base, gone, other, "both")).toBe(other);
    expect(chosen(base, other, gone, "both")).toBe(other);
    expect(chosen(base, gone, other, "mine")).toBe(gone);
    expect(chosen(base, other, gone, "theirs")).toBe(gone);
  });

  it("what is settled stays as it is", () => {
    expect(chosenLines(["a", "", "b"], "mine")).toEqual(["a", "", "b"]);
    expect([hasWords([]), hasWords(["", " "]), hasWords(["", "a"])]).toEqual([false, false, true]);
  });
});
