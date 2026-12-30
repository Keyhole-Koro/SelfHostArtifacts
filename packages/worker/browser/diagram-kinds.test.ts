/** Kinds of diagram that the owner has added: a script beside a page draws what others write in its language. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, it } from "@codesk/testing";
import type { Page } from "playwright";
import { expect, inside, open } from "./browser.ts";
import { block, code, diagram, says, seen, type Where } from "./diagram.ts";
import { issue, type Person, person, picture, published, shared } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** An agent adds a kind of diagram, or gives it another script. Returns the address of its page. */
const kind = (name: string, script: string, { over, example = "" }: { over?: string; example?: string } = {}) =>
  published(`The kind ${name}`, `# The kind ${name}\n\n${example}`, {
    files: { [`${name}.js`]: script },
    labels: ["diagram-kind"],
    ...(over && { over }),
  });

/** Each line of it is a box. */
const BERTHS = `export default function berths(source) {
  const boxes = source.split("\\n").map((line, i) => {
    const [, pier, ship] = /^(.+?): (.+)$/.exec(line) ?? [];
    if (!ship) throw new Error("A line is a pier and a ship.", { cause: { line: i + 1 } });
    return "  [" + pier + " · " + ship + "]";
  });
  return { sketch: ["row", ...boxes].join("\\n") };
}`;

/** The same text on a page and in an issue. */
async function everywhere(page: Page, text: string, look: (where: Where) => Promise<unknown>): Promise<void> {
  const address = await published("Harbor", text, { project: "Harbor" });
  await page.goto(address);
  await look(inside(page, "Harbor"));
  await page.goto(`/issues/${await issue("Harbor", { body: text })}`);
  await look(page);
}

describe("a kind of diagram that the owner has added", () => {
  it("is drawn by its script on every page and in every issue, and all other code stays as it is", async () => {
    const example = block("berths", "Pier 1: Swan");
    const address = await kind("berths", BERTHS, { example });
    const page = await open(address, mika);
    await expect(diagram(inside(page, "The kind berths"), "Pier 1 · Swan")).toBeVisible();
    const text = block("berths", "Pier 1: Swan", "Pier 2: Heron") + block("ts", "const pier = 1;");
    await everywhere(page, text, async (where) => {
      await expect(diagram(where, "Pier 1 · Swan, Pier 2 · Heron")).toBeVisible();
      await expect(code(where, /const pier/)).toBeVisible();
      expect(await says(code(where, /const pier/))).toBe("none");
    });
  });

  it("says what is wrong with a text, in the words of its script", async () => {
    await kind("berths", BERTHS);
    const page = await open("/search", mika);
    await everywhere(page, block("berths", "Pier 1: Swan", "Pier 2"), async (where) => {
      const wrong = '"No diagram can be drawn from this. Line 2: A line is a pier and a ship."';
      await expect.poll(() => says(code(where, /Pier 2/))).toBe(wrong);
    });
  });

  it("leaves the code with a line that says so when it is its script that fails", async () => {
    const failing: [script: string, fault: string][] = [
      ["export default (source) => ({ sketch: source.lines[0] });", "Its script fails. TypeError: "],
      ["export default (source) => {", "Its script fails. SyntaxError: "],
      ["const draw = () => ({});", 'Its script has no "export default" with a function.'],
      ["export default () => {};", 'Its script gives nothing to draw, such as { sketch: "…" }.'],
      ["export default () => ({ mermaid: 'flowchart LR\\nA --' });", "In the mermaid that its script gives, line "],
      ['export default () => ({ svg: "<b>" });', "In the svg that its script gives: There is no <svg> in it."],
    ];
    const blocks = failing.map((_, i) => block(`kind-${i}`, `Pier ${i}`));
    await Promise.all(failing.map(([script], i) => kind(`kind-${i}`, script)));
    const where = inside(await open(await published("Harbor", blocks.join("")), mika), "Harbor");
    for (const [i, [, fault]] of failing.entries()) {
      const line = JSON.stringify(`No diagram can be drawn from this: ${fault}`).slice(0, -1);
      await expect.poll(() => says(code(where, new RegExp(`Pier ${i}`)))).toContain(line);
    }
  });

  it("is stopped when its script comes to no end, and the page goes on", async () => {
    await kind("endless", "export default () => { for (;;); };");
    const page = await open("/search", mika);
    await page.clock.install();
    await everywhere(page, block("endless", "Pier 1"), async (where) => {
      await expect.poll(() => page.workers().length).toBe(1);
      await page.clock.runFor(11_000);
      const wrong = '"No diagram can be drawn from this: Its script has come to no end within 10 seconds."';
      await expect.poll(() => says(code(where, /Pier 1/))).toBe(wrong);
      await expect.poll(() => page.workers().length).toBe(0);
    });
  });

  it("knows the room that there is, may take its time, and has the pictures of the page", async () => {
    const script = `export default async (source, { width }) => {
  await new Promise((done) => setTimeout(done, 50));
  return { svg: \`<svg viewBox="0 0 \${width} 100"><title>\${source}</title><image href="shot.png" width="100" height="100"/></svg>\` };
};`;
    await kind("shots", script);
    const files = { "shot.png": picture(20, 20, [200, 30, 40]) };
    const page = await open(await published("Harbor", block("shots", "The shot"), { files }), mika);
    const shot = diagram(inside(page, "Harbor"), "The shot");
    await expect(shot).toBeVisible();
    expect(await seen(shot)).toContain('<image href="data:image/png;base64,');
    const { width, room } = await shot.evaluate((one) => ({
      width: (one as HTMLImageElement).naturalWidth,
      room: one.closest("pre")!.clientWidth,
    }));
    expect(width).toBe(room);
  });

  it("is drawn anew when it has another script, also in a window that stays open", async () => {
    const script = (word: string) => `export default (source) => ({ sketch: "[${word} " + source + "]" });`;
    const address = await kind("tides", script("Low"));
    const text = block("tides", "at noon");
    const high = await issue("High water", { body: text });
    const page = await open(`/issues/${await issue("Low water", { body: `${text}\n[Later](/issues/${high})` })}`, mika);
    await expect(diagram(page, "Low at noon")).toBeVisible();
    await kind("tides", script("High"), { over: address });
    await page.evaluate(() => Object.assign(window, { isTheSame: true }));
    await page.clock.setSystemTime(Date.now() + 61_000);
    await page.getByRole("link", { name: "Later" }).click();
    await expect(page.getByRole("heading", { name: "High water" })).toBeVisible();
    await expect(diagram(page, "High at noon")).toBeVisible();
    expect(await page.evaluate(() => "isTheSame" in window)).toBe(true);
  });

  it("is made as the guide and the skill say", async () => {
    const read = (file: string) => readFileSync(join(import.meta.dirname, "../../..", file), "utf8");
    const [, bars] = /```js\n(\/\/ bars\.js.+?)```/s.exec(read("docs/pages.md"))!;
    const [, example] = /```bars\n(.+?)\n```/s.exec(read("docs/pages.md"))!;
    const [, talk] = /```js\n(\/\/ talk\.js.+?)```/s.exec(read("skills/codesk-design/references/diagrams.md"))!;
    await Promise.all([kind("bars", bars!), kind("talk", talk!)]);
    const text =
      block("bars", example!) + block("talk", "Mika: The door is stuck.", "Ren: Pull.") + block("talk", "Mika");
    const where = inside(await open(await published("Harbor", text), mika), "Harbor");
    await expect(where.getByRole("img", { name: "Diagram", exact: true })).toBeVisible();
    await expect(diagram(where, "Mika, The door is stuck., Ren, Pull.")).toBeVisible();
    await expect
      .poll(() => says(code(where, /^Mika/)))
      .toContain('Line 1: A line is a name, \\":\\" and what they say.');
  });

  it("is there behind a public link", async () => {
    await kind("berths", BERTHS);
    const address = await published("Berths", block("berths", "Pier 1: Swan"), { project: "Harbor" });
    await expect(diagram(inside(await open(await shared(address, mika)), "Berths"), "Pier 1 · Swan")).toBeVisible();
  });
});
