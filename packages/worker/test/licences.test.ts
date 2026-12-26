/** The libraries that our pages bring to a browser may be passed on with their licences. */
import { describe, expect, it } from "@rolltop/testing";
import code from "../src/pages/editor/code/edit.browser.ts?script";
import text from "../src/pages/editor/text/edit.browser.ts?script";
import pip from "../src/pages/papers/paper-in-paper.browser.ts?script";
import frame from "../src/ui/frame.browser.ts?script";
import phrases from "../src/ui/phrases.browser.ts?script";

/** The packages whose licences stand at the end of a script. */
const named = (script: string) =>
  [...script.matchAll(/^((?:@[\w-]+\/)?[\w-]+) \d+\.\d+\.\d+$/gm)].map(([, name]) => name!);

describe("a script with libraries in it", () => {
  it("has the licence of each at its end, also of those that a library brings along", () => {
    for (const name of ["@codemirror/view", "@lezer/lr", "crelt", "style-mod", "w3c-keyname"])
      expect(named(code)).toContain(name);
    for (const name of ["prosemirror-view", "marked", "orderedmap", "rope-sequence", "w3c-keyname"])
      expect(named(text)).toContain(name);
    expect(named(pip)).toEqual(["@keyhole-koro/paper-in-paper"]);
    for (const script of [code, text, pip]) {
      expect(script.match(/Permission is hereby granted/g)!.length).toBeGreaterThanOrEqual(named(script).length);
      expect(() => new Function(script)).not.toThrow();
    }
  });

  it("keeps the one that a library has in its files; one that is all our own has none", () => {
    expect(phrases).toContain("Licensed under the Apache License");
    expect(named(phrases)).toEqual([]);
    expect(frame).not.toMatch(/licen[cs]e/i);
  });
});
