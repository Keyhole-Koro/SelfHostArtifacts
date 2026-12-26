/** The files of a page in HTML while somebody writes in them, without a browser: src/pages/editor/code/files.ts. */

import { history, undo } from "@codemirror/commands";
import { EditorState, type StateCommand } from "@codemirror/state";
import { describe, expect, it } from "@rolltop/testing";
import { OpenFiles, toSave, withText } from "../src/pages/editor/code/files.ts";
import { indentIn } from "../src/pages/editor/code/look.ts";

const CSS = "h1 {\n  color: red;\n}\n";

/** The files of version 3 of a page. */
function opened(texts: Record<string, string> = { "index.html": "<h1>Tide</h1>\n", "style.css": CSS }) {
  const files = new OpenFiles(3, () => history());
  for (const [path, text] of Object.entries(texts)) files.came(path, text);
  const now = (path: string) => files.state(path)!;
  /** Somebody writes at the end of it. */
  const writes = (path: string, words: string) => {
    const { doc } = now(path);
    files.note(path, now(path).update({ changes: { from: doc.length, insert: words } }).state);
  };
  const goesTo = (path: string, text: string, base: number) =>
    files.note(path, now(path).update(withText(now(path), text, base)).state);
  const does = (path: string, command: StateCommand) =>
    command({ state: now(path), dispatch: ({ state }) => files.note(path, state) });
  return { files, text: (path: string) => now(path).doc.toString(), writes, goesTo, does };
}

describe("the files that somebody has open", () => {
  it("are to be saved when their text is another, each with the version that it goes back to", () => {
    const { files, writes, goesTo, does } = opened();
    expect([files.written, files.base]).toEqual([{}, 3]);
    writes("style.css", "h2 {}\n");
    expect([files.isChanged("index.html"), files.isChanged("style.css")]).toEqual([false, true]);
    expect(files.written).toEqual({ "style.css": { text: `${CSS}h2 {}\n`, base: 3, isWide: false } });
    // What was put together with another version is to be saved as well, even if its words are the same.
    goesTo("index.html", "<h1>Tide</h1>\n", 5);
    expect([Object.keys(files.written), files.base]).toEqual([["index.html", "style.css"], 3]);
    expect(toSave(files.written, files.base)).toEqual({
      files: { "index.html": "<h1>Tide</h1>\n", "style.css": `${CSS}h2 {}\n` },
      file_bases: { "index.html": 5 },
    });
    does("index.html", undo);
    does("style.css", undo);
    expect(files.written).toEqual({});
  });

  it("go back to what the page has, and that can be taken back", () => {
    const { files, text, writes } = opened();
    writes("style.css", "h2 {}\n");
    const takeBack = files.drop();
    expect([text("style.css"), files.written]).toEqual([CSS, {}]);
    takeBack();
    expect(text("style.css")).toBe(`${CSS}h2 {}\n`);
  });

  it("go on with what was written before, whatever the page has by now", () => {
    const { files, text } = opened({ "index.html": "" });
    files.takeUp("style.css", { text: "h1 {}", base: 2, isWide: true });
    expect([files.isKnown("style.css"), files.isChanged("style.css"), files.base]).toEqual([false, true, 2]);
    expect(toSave(files.written, 2)).toEqual({ files: { "style.css": "h1 {}" } });
    // The site tells what the page has, and what was written stays.
    files.came("style.css", CSS);
    expect([text("style.css"), files.isKnown("style.css"), files.isChanged("style.css")]).toEqual([
      "h1 {}",
      true,
      true,
    ]);
    files.drop();
    expect(text("style.css")).toBe(CSS);
    // One of which the site has told nothing yet is as if nobody had opened it.
    files.takeUp("a.js", { text: "a", base: 2, isWide: false });
    const takeBack = files.drop();
    expect(files.state("a.js")).toBe(undefined);
    takeBack();
    expect(text("a.js")).toBe("a");
  });

  it("have nothing to save once they are saved, and one goes on from there", () => {
    const { files, writes, goesTo, does } = opened();
    writes("style.css", "h2 {}\n");
    goesTo("style.css", `${CSS}h2 {}\n/* theirs */\n`, 4);
    files.saved();
    expect(files.written).toEqual({});
    // Before that was the text of another version.
    does("style.css", undo);
    expect(files.written).toEqual({ "style.css": { text: `${CSS}h2 {}\n`, base: 3, isWide: false } });
  });

  it("are saved with the line ends that they came with", () => {
    const { files, writes } = opened({ "a.css": "a {}\r\nb {}\r\n", "b.css": "a {}\r\nb {}\n" });
    writes("a.css", "c {}\n");
    writes("b.css", "c {}\n");
    expect(toSave(files.written, 3).files).toEqual({
      "a.css": "a {}\r\nb {}\r\nc {}\r\n",
      "b.css": "a {}\nb {}\nc {}\n",
    });
  });
});

describe("another text in the place of the one that is there", () => {
  const put = (before: string, after: string) => {
    const state = EditorState.create({ doc: before });
    return state.update(withText(state, after, 1));
  };

  it("is that text, whatever there was", () => {
    const some = ["", "\n", "a", "a\n", "\na", "a\nb", "a\nb\n", "b\na\n", "\n\n", "a\n\nb", "c\nb\na", "a\r\nb\r\n"];
    for (const before of some)
      for (const after of some)
        expect(put(before, after).state.doc.toString(), JSON.stringify([before, after])).toBe(
          after.replaceAll("\r\n", "\n"),
        );
  });

  it("is that text for a thousand that are changed by chance", () => {
    let seed = 7;
    const chance = (most: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % most;
    };
    const LINES = ["", "", "a", "b", "  c", "}"];
    const lines = () => Array.from({ length: chance(9) }, () => LINES[chance(LINES.length)]!);
    for (let i = 0; i < 1000; i++) {
      const [before, after] = [lines().join("\n"), lines().join("\n")];
      expect(put(before, after).state.doc.toString(), JSON.stringify([before, after])).toBe(after);
    }
  });

  it("leaves whoever is in a line that stays where they are", () => {
    const before = "one\ntwo\nthree\n";
    const state = EditorState.create({ doc: before, selection: { anchor: before.indexOf("two") + 2 } });
    const { selection, doc } = state.update(withText(state, "zero\none and a half\ntwo\nthree\nfour\n", 1)).state;
    expect(doc.sliceString(0, selection.main.from)).toBe("zero\none and a half\ntw");
  });
});

describe("the indent of a file", () => {
  it("is that of its first line that has one", () => {
    expect(["a", "a\n\tb", "a\n    b\n  c", "a\n  b", " * a\n  b"].map(indentIn)).toEqual([
      "  ",
      "\t",
      "    ",
      "  ",
      "  ",
    ]);
  });
});
