import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "@rolltop/testing";

const PACKAGE = join(import.meta.dirname, "..");

it("docs/command.md names everything that the command reads from the environment", () => {
  const sources = readdirSync(join(PACKAGE, "src"), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .map((file) => readFileSync(join(PACKAGE, "src", file), "utf8"))
    .join("\n");
  const read = [
    ...[...sources.matchAll(/process\.env(?:\.|\[")([A-Z_]+)/g)].map(([, name]) => name!),
    ...[...sources.matchAll(/\bsetting\("([A-Z_]+)"/g)].map(([, name]) => `ROLLTOP_${name}`),
  ];
  expect(read).toEqual(expect.arrayContaining(["LINEAR_API_KEY", "ROLLTOP_KEYRING"]));
  const told = readFileSync(join(PACKAGE, "../../docs/command.md"), "utf8");
  // PATH is where every command finds its programs.
  expect(read.filter((name) => name !== "PATH" && !new RegExp(`\`${name}\\b`).test(told))).toEqual([]);
});
