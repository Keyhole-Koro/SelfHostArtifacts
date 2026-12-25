import { describe, expect, it } from "@artifact/testing";
import { commonLines, merge3 } from "../src/core/merge.ts";

const L = { mine: "your text", theirs: "v3 by Sam" };
const lines = (...l: string[]) => l.join("\n");

describe("commonLines", () => {
  it("pairs the lines that are the same", () => {
    expect(commonLines(["a", "b", "c"], ["a", "x", "c"])).toEqual([
      [0, 0],
      [2, 2],
    ]);
    expect(commonLines([], ["a"])).toEqual([]);
    expect(commonLines(["a", "b", "c", "d"], ["b", "d"])).toEqual([
      [1, 0],
      [3, 1],
    ]);
  });

  it("finds as many as there can be, whatever the texts", () => {
    /** How many there can be, by trying it all. */
    const most = (a: string[], b: string[]): number => {
      let row = b.map(() => 0);
      for (const line of a) {
        const next: number[] = [];
        for (const [j, other] of b.entries())
          next.push(line === other ? (row[j - 1] ?? 0) + 1 : Math.max(row[j]!, next[j - 1] ?? 0));
        row = next;
      }
      return row.at(-1) ?? 0;
    };
    let seed = 7;
    const random = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    const text = () => Array.from({ length: random(14) }, () => "abcde"[random(5)]!);
    for (let n = 0; n < 500; n++) {
      const [a, b] = [text(), text()];
      const pairs = commonLines(a, b);
      const what = `${a.join("")} and ${b.join("")}`;
      expect(pairs.length, what).toBe(most(a, b));
      for (const [n, [i, j]] of pairs.entries()) {
        expect(a[i], what).toBe(b[j]!);
        const [before] = pairs.slice(n - 1, n);
        if (n > 0) expect(i > before![0] && j > before![1], what).toBe(true);
      }
    }
  });

  it("is quick with a text that was written anew, and looks only at the ends of one that was turned upside down", () => {
    const many = Array.from({ length: 20_000 }, (_, n) => `line ${n}`);
    const anew = many.map((line, n) => (n % 4000 === 0 ? line : `another ${n}`));
    expect(commonLines(many, anew)).toHaveLength(5);
    expect(commonLines(["a", ...many, "y", "z"], ["a", ...many.toReversed(), "y", "z"])).toEqual([
      [0, 0],
      [20_001, 20_001],
      [20_002, 20_002],
    ]);
  });
});

describe("merge3", () => {
  it("takes each side's change when they touch different lines", () => {
    const base = lines("# Plan", "", "one", "two", "three", "", "end");
    const mine = lines("# Plan", "", "ONE", "two", "three", "", "end");
    const theirs = lines("# Plan", "", "one", "two", "THREE", "", "end", "added");
    expect(merge3(base, mine, theirs, L)).toMatchObject({
      text: lines("# Plan", "", "ONE", "two", "THREE", "", "end", "added"),
      conflicts: 0,
    });
  });

  it("keeps a change both made the same way once", () => {
    const base = lines("a", "b", "c");
    expect(merge3(base, lines("a", "B", "c"), lines("a", "B", "c"), L)).toMatchObject({
      text: lines("a", "B", "c"),
      conflicts: 0,
    });
  });

  it("marks the lines both changed differently", () => {
    const base = lines("a", "b", "c");
    const merged = merge3(base, lines("a", "mine", "c"), lines("a", "theirs", "c"), L);
    expect(merged.conflicts).toBe(1);
    expect(merged.text).toBe(lines("a", "<<<<<<< your text", "mine", "=======", "theirs", ">>>>>>> v3 by Sam", "c"));
  });

  it("gives the lines of both sides apart from those that are settled", () => {
    const base = lines("a", "b", "c", "d", "e");
    const mine = lines("a", "mine", "c", "D", "e");
    expect(merge3(base, mine, lines("a", "c", "d", "e", "f"), L).parts).toEqual([
      ["a"],
      { mine: ["mine"], theirs: [] },
      ["c", "D", "e", "f"],
    ]);
    // An empty text has one line.
    expect(merge3("a", "", "b", L).parts).toEqual([{ mine: [""], theirs: ["b"] }]);
  });

  it("handles deletions and additions on both sides", () => {
    const base = lines("1", "2", "3", "4", "5");
    const mine = lines("1", "3", "4", "5", "6");
    const theirs = lines("0", "1", "2", "3", "5");
    expect(merge3(base, mine, theirs, L)).toMatchObject({ text: lines("0", "1", "3", "5", "6"), conflicts: 0 });
  });
});
