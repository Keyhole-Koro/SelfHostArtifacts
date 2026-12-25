/** How a screen changes in place (src/ui/frame/morph.browser.ts): what stays is not touched. */
import { join } from "node:path";
import { beforeAll, describe, it } from "@artifact/testing";
import { build } from "esbuild";
import type { Page } from "playwright";
import { expect, open } from "./browser.ts";

let script: string;
beforeAll(async () => {
  const file = join(import.meta.dirname, "../src/ui/frame/morph.browser.ts");
  const how = { bundle: true, write: false, format: "iife", globalName: "scripts" } as const;
  script = (await build({ entryPoints: [file], ...how })).outputFiles[0]!.text;
});
/** What is in the window then. */
declare const scripts: { morph(from: Element, to: Element): void };

async function empty(): Promise<Page> {
  const page = await open("about:blank");
  await page.addScriptTag({ content: script });
  return page;
}

describe("morph", () => {
  it("leaves a frame and the focus alone when something above them goes, comes, or changes", async () => {
    const page = await empty();
    const blocks = '<section data-block="a"><iframe></iframe></section><section data-block="b"><input></section>';
    const wrong = await page.evaluate((blocks) => {
      const main = document.body.appendChild(document.createElement("main"));
      main.innerHTML = `<p>Only what is new</p>${blocks}`;
      const window = main.querySelector("iframe")!.contentWindow;
      main.querySelector("input")!.focus();
      return [
        blocks,
        `<p>All</p>${blocks}`,
        `<p>All</p><p>Again</p>${blocks}<p>End</p>`,
        `<div></div>${blocks}`,
      ].filter((html) => {
        scripts.morph(main, Object.assign(document.createElement("main"), { innerHTML: html }));
        const isSame = main.querySelector("iframe")!.contentWindow === window;
        return main.innerHTML !== html || !isSame || document.activeElement?.tagName !== "INPUT";
      });
    }, blocks);
    expect(wrong).toEqual([]);
  });

  it("makes any list like any other", async () => {
    const page = await empty();
    const wrong = await page.evaluate(() => {
      let last = 1;
      const upTo = (n: number) => {
        last = (last * 48271) % 2147483647;
        return last % n;
      };
      const list = () => {
        const names = [..."abcdefgh"];
        const kinds = [
          () => `<p data-key="${names.splice(upTo(names.length), 1)}">${upTo(3)}</p>`,
          () => `<p>${upTo(3)}</p>`,
          () => `<div>${upTo(3)}</div>`,
          () => "text",
        ];
        const html = Array.from({ length: upTo(9) }, () => kinds[upTo(4)]!()).join("");
        return Object.assign(document.createElement("div"), { innerHTML: html });
      };
      return Array.from({ length: 3000 }, () => {
        const [from, to] = [list(), list()];
        const was = from.innerHTML;
        scripts.morph(from, to);
        return from.innerHTML === to.innerHTML ? "" : `${was} became ${from.innerHTML}, not ${to.innerHTML}`;
      }).filter(Boolean);
    });
    expect(wrong).toEqual([]);
  });
});
