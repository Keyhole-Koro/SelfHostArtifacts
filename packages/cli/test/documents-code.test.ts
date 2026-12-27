import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "@rolltop/testing";

const ROOT = join(import.meta.dirname, "../../..");

/** All files and folders of the repository, each as "/packages/cli/src/cli.ts" or "/packages/cli/src/". */
function pathsIn(folder = "/"): string[] {
  return readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    if (entry.isFile()) return [folder + entry.name];
    if (!entry.isDirectory() || /^(node_modules|dist|\.git|\.wrangler)$/.test(entry.name)) return [];
    return [`${folder}${entry.name}/`, ...pathsIn(`${folder}${entry.name}/`)];
  });
}

/** What the documents name by the address at which the site has it, or that is made on a computer. */
const NO_SOURCES = /^\/assets\/|^\/c\/$|^(nav|doc)\.js$|^wrangler\.local\.toml$|^styles\.css$/;

it("the documents about the code name files and folders that are there", () => {
  const paths = pathsIn();
  for (const document of ["docs/code.md", "docs/design.md", "CONTRIBUTING.md"]) {
    const named = [
      ...readFileSync(join(ROOT, document), "utf8").matchAll(/`([\w./-]+(?:\.(?:ts|mjs|js|css|toml)|\/))`/g),
    ];
    const missing = named
      .map(([, path]) => path!)
      .filter((path) => !NO_SOURCES.test(path) && !paths.some((there) => there.endsWith(`/${path}`)));
    expect(named.length, document).toBeGreaterThan(0);
    expect(missing, document).toEqual([]);
  }
});
