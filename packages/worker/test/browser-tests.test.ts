/** What the tests in ../browser keep to, which it takes no browser to see. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "@rolltop/testing";

it("every toPass() says after which time it fails: without that it tries for ever, and the file never ends", () => {
  const folder = join(import.meta.dirname, "../browser");
  const files = readdirSync(folder).filter((file) => file.endsWith(".ts"));
  expect(files.length).toBeGreaterThan(30);
  const endless = files.flatMap((file) =>
    readFileSync(join(folder, file), "utf8")
      .split("\n")
      .flatMap((line, n) => (/\.toPass\((?!\{ timeout: \d)/.test(line) ? [`${file}:${n + 1}`] : [])),
  );
  expect(endless).toEqual([]);
});
