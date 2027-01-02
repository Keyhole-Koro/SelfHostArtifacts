/** The owner looks at what the pull requests of an issue change, and decides with that before them. */
import { beforeAll, describe, it } from "@codesk/testing";
import type { Page } from "playwright";
import { standInForGitHub, there } from "../test/support/github.ts";
import { env } from "../test/support/runtime.ts";
import { DESK, expect, open, PHONE } from "./browser.ts";
import { centre, follow, said, send, UPRIGHT } from "./project.ts";
import { changed, issue, type Person, person } from "./seed.ts";

let mika: Person;
standInForGitHub();
beforeAll(async () => {
  env.GITHUB_READ_TOKEN = "reads-only";
  mika = await person("Mika", "root");
});

const lines = (n: number, says: string) => Array.from({ length: n }, (_, i) => `+${says} ${i + 1}`).join("\n");
let n = 20;
/** An issue that an agent has handed over, with pull requests that change these files. */
async function handed(project: string, key: string, title: string, ...pulls: string[][]): Promise<string> {
  const one = await issue(title, { project, key });
  for (const files of pulls) {
    const number = ++n;
    there.set(`harbor/boat/pulls/${number}`, {
      files: files.map((filename) => ({ filename, patch: `@@ -0,0 +1,60 @@\n${lines(60, filename)}` })),
    });
    const pull = {
      url: `https://github.com/harbor/boat/pull/${number}`,
      title: `${one}: work`,
      branch: "work",
      state: "open",
    };
    await send("/issues/pulls", {
      pulls: [{ ...pull, files: files.length, additions: 60 * files.length, deletions: 0 }],
    });
  }
  await changed(one, { report: "It is done." });
  return one;
}
const way = (page: Page, files: string) => page.locator(".to-diff:visible", { hasText: files });
const steps = (page: Page) => page.evaluate(() => history.length);
const file = (page: Page, name: string) => centre(page).locator("details.file", { hasText: name });

describe("what a pull request changes", () => {
  for (const [size, screen] of [
    ["a desk", DESK],
    ["an upright tablet", UPRIGHT],
    ["a phone", PHONE],
  ] as const) {
    it(`is one press away from the issue on ${size}, and the way back leads to where one was`, async () => {
      const key = await handed(
        `Pier ${size}`,
        `P${size.length}`,
        "Mend the pier",
        ["a.ts", "b.ts", "c.ts"],
        ["d.ts", "e.ts"],
      );
      const page = await open(`/issues/${key}`, mika, screen);
      const before = await steps(page);
      await way(page, "3 files").click();
      await expect(file(page, "a.ts")).toContainText("a.ts 60");
      await centre(page).getByRole("link", { name: "#" }).nth(1).click();
      await expect(file(page, "d.ts")).toBeVisible();
      await expect(file(page, "a.ts")).toHaveCount(0);
      expect(await steps(page), "one pull request takes the place of the other").toBe(before + 1);
      await page.goBack();
      await expect(way(page, "3 files")).toBeVisible();
      expect(new URL(page.url()).search).toBe("");
    });

    it(`is before them while they decide on ${size}`, async () => {
      const project = `Quay ${size}`;
      const first = await handed(project, `Q${size.length}`, "Row 1", ["a.ts"]);
      const second = await handed(project, `Q${size.length}`, "Row 2", ["b.ts"]);
      const page = await open(`/p/${project}/review?issue=${first}`, mika, screen);
      await way(page, "1 file").click();
      await expect(file(page, "a.ts")).toBeVisible();
      await follow(page, "Back to the report");
      await expect(centre(page)).toContainText("It is done.");
      await way(page, "1 file").click();
      await centre(page).getByRole("button", { name: "Receive" }).click();
      await expect(said(page)).toContainText(`${first} is received`);
      await expect(centre(page).getByRole("heading", { level: 2 })).toHaveText("Row 2");

      await way(page, "1 file").click();
      await expect(file(page, "b.ts")).toBeVisible();
      await centre(page).locator("summary", { hasText: "Give back" }).click();
      await centre(page).getByRole("textbox", { name: "What is to be different?" }).fill("Line 3 says too much.");
      await expect(file(page, "b.ts"), "they read on while they write").toBeVisible();
      await centre(page).getByRole("button", { name: "Give back" }).click();
      await expect(said(page)).toContainText(`${second} is given back`);
    });
  }

  it("has the name of a file in sight as long as one reads in it, and the list leads to each", async () => {
    const key = await handed("Mole", "MOL", "Mend the mole", ["a.ts", "b.ts", "c.ts"]);
    for (const screen of [DESK, PHONE]) {
      const page = await open(`/issues/${key}`, mika, screen);
      await way(page, "3 files").click();
      await centre(page).locator(".list a", { hasText: "b.ts" }).click();
      const top = async (name: string) => {
        const [head, main] = [
          await file(page, name).locator("summary").boundingBox(),
          await page.locator("main").boundingBox(),
        ];
        return Math.round(head!.y - main!.y);
      };
      await expect.poll(() => top("b.ts")).toBeLessThan(3);
      await page.locator("main").evaluate((main) => main.scrollBy(0, 300));
      await expect.poll(() => top("b.ts")).toBeLessThan(3);
      // Folded, it is still where one looks.
      await file(page, "b.ts").locator("summary").click();
      const at = await top("b.ts");
      expect(at, "the file that was folded is in sight").toBeGreaterThan(-3);
      expect(at).toBeLessThan(500);
    }
  });
});
