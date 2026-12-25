/**
 * What `pnpm test` says (scripts/test-reporter.mjs), above all of what Node's test runner by itself lets pass: a file
 * in which there is no test, and an error that comes too late to fail its test.
 */
import { execFile } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "../src/index.ts";

const REPORTER = pathToFileURL(join(import.meta.dirname, "../../../scripts/test-reporter.mjs")).href;

/** Runs a test file with this content. */
async function run(source: string, ...options: string[]): Promise<{ said: string; code: number }> {
  const file = join(mkdtempSync(join(tmpdir(), "runner-")), "packages/harbor/test/lamp.test.js");
  await build({
    stdin: { contents: source, resolveDir: import.meta.dirname, loader: "ts" },
    outfile: file,
    bundle: true,
    platform: "node",
    format: "esm",
  });
  const { NODE_TEST_CONTEXT: _, NODE_V8_COVERAGE: __, TEST_OUTPUT: ___, ...env } = process.env;
  const all = ["--test", `--test-reporter=${REPORTER}`, ...options, file];
  return new Promise((done) => {
    const child = execFile(process.execPath, all, { env }, (_error, said) =>
      done({ said: said.replace(/in \d+\.\d s/, "in … s"), code: child.exitCode! }),
    );
  });
}

const IMPORT = 'import { afterAll, beforeAll, describe, expect, it, mock } from "../src/index.ts";\n';

describe("the runner", { concurrency: true }, () => {
  it("says one line when all is well, whatever the tests print", async () => {
    const { said, code } = await run(
      `${IMPORT} it("a", () => console.log("burning")); describe("lamp", () => { it("b", () => {}); it.skip("c", () => {}); });`,
    );
    expect(said).toBe("2 tests in 1 file passed in … s, 1 skipped in packages/harbor/test/lamp.test.ts\n");
    expect(code).toBe(0);
  });

  it("shows a failure with its suites, and then what the file has printed", async () => {
    const { said, code } = await run(
      `${IMPORT} describe("lamp", () => { it("burns", () => { console.log("no oil"); expect(1).toBe(2); }); it("is there", () => {}); });`,
    );
    expect(said).toMatch(/^FAILED packages\/harbor\/test\/lamp\.test\.ts > lamp > burns\n {2}expected 2\n {7}got 1\n/);
    expect(said).toContain("Printed by packages/harbor/test/lamp.test.ts:\nno oil\n");
    expect(said).toMatch(/\n1 of 2 tests in 1 file failed in … s\n$/);
    expect(code).toBe(1);
  });

  it("fails a file in which there is no test, and a name that no test has", async () => {
    expect(await run(IMPORT)).toEqual({ said: expect.stringContaining("No test in it has run."), code: 1 });
    expect(await run(`${IMPORT} it("a", () => {});`, "--test-name-pattern=b")).toEqual({
      said: "There is no such test.\n",
      code: 1,
    });
  });

  it("fails a check with rejects that nobody awaits", async () => {
    const { said, code } = await run(`${IMPORT} it("a", () => { expect(Promise.resolve()).rejects.toThrow(); });`);
    expect(said).toContain("was not awaited, so nothing was checked");
    expect(code).toBe(1);
  });

  it("fails for an error that comes after its test", async () => {
    const { said, code } = await run(
      `${IMPORT} it("a", () => { setTimeout(() => Promise.reject(new Error("smoke")), 5); }); it("b", () => new Promise((r) => setTimeout(r, 50)));`,
    );
    expect(said).toContain("smoke");
    expect(said).toMatch(/\n1 of 3 tests in 1 file failed/);
    expect(code).toBe(1);
  });

  it("fails a file whose process ends in the middle, although all seems well", async () => {
    const ends = 'it("b", () => new Promise(() => setTimeout(() => process.exit(0), 50))); it("c", () => {});';
    const { said, code } = await run(`${IMPORT} it("a", () => {}); ${ends}`);
    expect(said).toMatch(/^FAILED packages\/harbor\/test\/lamp\.test\.ts\n {2}Its process ended before all its tests/);
    expect(code).toBe(1);
  });

  it("fails when Node leaves a file out, here because an option takes it for its value", async () => {
    const taken = "/packages/harbor/test/wick.test.js";
    expect(await run(`${IMPORT} it("a", () => {});`, "--test-concurrency", taken)).toEqual({
      said: "FAILED packages/harbor/test/wick.test.ts\n  Node has not run it.\n\n1 of 2 tests in 2 files failed in … s\n",
      code: 1,
    });
  });

  it("ends a process that leaves something open, and says what", async () => {
    const { said, code } = await run(
      `import { createServer } from "node:http"; ${IMPORT}
      it("a", () => { createServer().listen(0); mock.timers.enable({ apis: ["setTimeout"] }); });
      afterAll(() => mock.timers.tick(10_000));`,
    );
    expect(said).toContain("Its process ended with the exit code 1. Look at what it printed.");
    expect(said).toMatch(/The tests are over, but the process does not end\. Still open: .*TCPServerWrap/);
    expect(code).toBe(1);
  });

  it("shows why a file cannot be loaded", async () => {
    const { said, code } = await run(`${IMPORT} it("a", () => {}); (undefined as any).lamp;`);
    expect(said).toContain("Cannot read properties of undefined (reading 'lamp')");
    expect(said).toMatch(/lamp\.test\.js:\d+/);
    expect(code).toBe(1);
  });

  it("fails when a file ends its process, a suite cannot begin, or a test never ends", async () => {
    expect(await run(`${IMPORT} it("a", () => process.exit(0)); it("b", () => {});`)).toEqual({
      said: expect.stringContaining("FAILED"),
      code: 1,
    });
    const { said, code } = await run(
      `${IMPORT} describe("lamp", () => { beforeAll(() => { throw new Error("no oil"); }); it("a", () => {}); });`,
    );
    expect(said).toMatch(/FAILED \S+ > lamp > a\n {2}It did not run to its end\.\n\nFAILED \S+ > lamp\n {2}no oil\n/);
    expect(code).toBe(1);
    expect((await run(`${IMPORT} it("a", () => new Promise(() => {}));`, "--test-timeout=1000")).code).toBe(1);
  });
});
