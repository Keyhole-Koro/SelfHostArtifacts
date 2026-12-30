/** How a sketch is written: its parts, and what stands in their lines. How it is drawn is in browser/diagrams.test.ts. */
import { describe, expect, it } from "@codesk/testing";
import { DAY } from "../src/render/diagrams/colours.ts";
import { HUES, type Part, placeIn, saidIn, sketchOf, type Word, wordsIn } from "../src/render/diagrams/sketch.ts";

/** The words of a line, where all that is no text has its kind before it, and a picture where it is behind it. */
const lineOf = (words: Word[]) =>
  words
    .map(({ kind, text, hue, file }) =>
      kind === "text" ? text : `<${kind}${hue ? `:${hue}` : ""} ${text}${file ? ` at ${file}` : ""}>`,
    )
    .join("");

/** The parts of a sketch, a line for each: what it is, and its words. */
function read(source: string): string[] {
  const read = ({ kind, words, parts, hue, columns, sign, place }: Part): string[] => [
    [kind, hue, columns, sign, place && `at ${place}`, lineOf(words)].filter(Boolean).join(" "),
    ...parts.flatMap(read).map((line) => `  ${line}`),
  ];
  return sketchOf(source).parts.flatMap(read);
}

describe("a sketch", () => {
  it("has in each part what is indented under its line", () => {
    const source = `
      row
        screen List
          # Bookings ... [+ Add]
          ---
        -> Press
        box:blue Booking
          = 12
          > since Monday
      column
        - One
          - Two
        1. First
    `;
    expect(read(source)).toEqual([
      "row",
      "  screen List",
      "    heading Bookings <space ...> <button + Add>",
      "    line",
      "  arrow -> Press",
      "  box blue Booking",
      "    number 12",
      "    small since Monday",
      "column",
      "  item One",
      "    item Two",
      "  step 1 First",
    ]);
  });

  it("takes any line that has something in it for a box with that title", () => {
    expect(read("**Server** {green:up}\n  API\n    /users\nServer")).toEqual([
      "box <strong Server> <tag:green up>",
      "  box API",
      "    text /users",
      "text Server",
    ]);
    // Nothing can be in a line or in a table: it is beside them.
    expect(read("box\n  ---\n    words\n  |a|\n    more")).toEqual([
      "box",
      "  line",
      "  text words",
      "  table",
      "  text more",
    ]);
  });

  it("can be indented by tabs and by the wide spaces of Japanese, and only so deep that it can be drawn", () => {
    expect(read("row\n\tbox A\n\t\twords\n\tbox B")).toEqual(["row", "  box A", "    text words", "  box B"]);
    // A wide one counts as two.
    expect(read("端末\n　ブラウザ\n  キーボード\n→送る")).toEqual([
      "box 端末",
      "  text ブラウザ",
      "  text キーボード",
      "arrow → 送る",
    ]);
    const deep = Array.from({ length: 200 }, (_, i) => `${" ".repeat(i)}${i}`).join("\n");
    expect(Math.max(...read(deep).map((line) => line.search(/\S/)))).toBe(16);
  });

  it("knows arrows by their heads, and words by what they begin with", () => {
    expect(read("->\n--> a\n<- b\n<->c\n→d\n←\n↔\n-- e\n-5\n#6\n=7\n1.5\nboxes\nrow of it\nROW\nBox a")).toEqual(
      ["arrow ->", "arrow --> a", "arrow <- b", "arrow <-> c", "arrow → d", "arrow ←", "arrow ↔"].concat([
        "text -- e",
        "text -5",
        "text #6",
        "text =7",
        "text 1.5",
        "text boxes",
        "text row of it",
        "row",
        "box a",
      ]),
    );
    expect(read("box:mauve Title")).toEqual(["box Title"]);
    expect(read("grid\ngrid 3\ngrid 12")).toEqual(["grid", "grid 3", "text grid 12"]);
  });

  it("has buttons, fields and the like in its lines", () => {
    const line = (text: string) => lineOf(wordsIn(text));
    expect(line("Name [Mika____] [____] [[Save]] [Cancel]")).toBe(
      "Name <field Mika> <field > <main Save> <button Cancel>",
    );
    expect(line("[x] Window [ ] Smoking (x) Noon ( ) Night")).toBe(
      "<tick x> Window <tick  > Smoking <choice x> Noon <choice  > Night",
    );
    expect(line("Stock [58%] 58% {red:low} {today}")).toBe("Stock <bar 58> 58% <tag:red low> <tag today>");
    expect(line("![Map] [Docs](https://example.com) `a[0]` **b**")).toBe(
      "<picture Map> <link Docs> <code a[0]> <strong b>",
    );
    expect(line("Left ... right")).toBe("Left <space ...> right");
  });

  it("leaves alone what only looks like one of them, or has a backslash before it", () => {
    for (const text of ["f(x) = 2x (y)", "Loading ...", "wait...what", "a * b ** c", "{}", "[]", "10:30", "C:\\Users"])
      expect(wordsIn(text)).toEqual([{ kind: "text", text }]);
    expect(wordsIn("\\[Save\\] \\**no\\** \\`a\\`")).toEqual([{ kind: "text", text: "[Save] **no** `a`" }]);
    expect(read("\\- no item\n\\# no title")).toEqual(["text - no item", "text # no title"]);
    expect(wordsIn("{10:30}")).toEqual([{ kind: "tag", text: "10:30" }]);
  });

  it("has pictures, and under them what is said of them, or of a place in them", () => {
    const source = `
      screen Berths
        ![The list](list.png)
          @620,80 Press here
          @ 40, 200, 300, 90 **This** part
            - more of it
          @50%,12.5%
          Taken in July
      ![Before](a/1.png) and ![A map]
      ![After](2.png)
      @1,2 also when it only follows
    `;
    expect(read(source)).toEqual([
      "screen Berths",
      "  picture <picture The list at list.png>",
      "    mark 1 at 620,80 Press here",
      "    mark 2 at 40, 200, 300, 90 <strong This> part",
      "      item more of it",
      "    mark 3 at 50%,12.5%",
      "    text Taken in July",
      "text <picture Before at a/1.png> and <picture A map>",
      "picture <picture After at 2.png>",
      "  mark 1 at 1,2 also when it only follows",
    ]);
    expect(saidIn(sketchOf(source))).toContain("Press here");
    // Without a picture, and with fewer or more numbers, there is no mark.
    expect(read("@1,2 words\n![A](a.png)\n  @1 one\n  @1,2,3 three\n  @mika")).toEqual([
      "text @1,2 words",
      "picture <picture A at a.png>",
      "  text @1 one",
      "  text @1,2,3 three",
      "  text @mika",
    ]);
  });

  it("knows where a mark is on its picture, in the picture's own pixels or in percent, and never beside it", () => {
    const picture = { width: 800, height: 400 };
    expect(placeIn("200,100", picture)).toEqual([0.25, 0.25]);
    expect(placeIn("50%, 100", picture)).toEqual([0.5, 0.25]);
    expect(placeIn("200, 100, 400, 25%", picture)).toEqual([0.25, 0.25, 0.5, 0.25]);
    expect(placeIn("9000,20", picture)).toEqual([1, 0.05]);
    expect(placeIn("600,300,400,400", picture)).toEqual([0.75, 0.75, 0.25, 0.25]);
  });

  it("has rows that follow each other in one table", () => {
    const [table, words, other] = sketchOf("| Name | Guests |\n|---|---:|\n| Mika \\| Jo | 2 |\nwords\n|a|").parts;
    const { rows, heads, sides } = table!.table!;
    expect(rows.map((row) => row.map(lineOf))).toEqual([
      ["Name", "Guests"],
      ["Mika | Jo", "2"],
    ]);
    expect({ heads, sides }).toEqual({ heads: 1, sides: ["left", "right"] });
    expect([words!.kind, other!.table!.heads]).toEqual(["text", 0]);
  });

  it("is heard as its words, in their order", () => {
    const source = "row\n  screen List\n    [x] Window ... [+ Add]\n    | a | b |\n    [58%]\n  -> Press\n  box:blue";
    expect(saidIn(sketchOf(source))).toEqual(["List", "Window + Add", "a", "b", "58%", "Press"]);
  });

  it("is read at once, however little sense a long one makes", () => {
    const signs = [
      "[",
      "[_",
      "[a](",
      "![",
      "![a](",
      "[[",
      "**a",
      "`a",
      "{blue:",
      "... ",
      "\\",
      " (x",
      "|a",
      "<-",
      "#",
      "- ",
    ];
    const before = performance.now();
    for (const sign of signs) sketchOf(sign.repeat(20_000));
    expect(performance.now() - before).toBeLessThan(3000);
  });

  it("has a name for each colour of the site", () => {
    expect(HUES).toHaveLength(DAY.series.length);
  });
});
