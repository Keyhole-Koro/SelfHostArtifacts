/**
 * What the tests of this repository are written with: Node's own test runner, and a small `expect`.
 * `pnpm test` runs them (scripts/test.mjs).
 */
import { afterEach, before } from "node:test";
import { refuseUnawaited } from "./expect.ts";

export { after as afterAll, afterEach, beforeEach, describe, it, mock } from "node:test";
export { expect } from "./expect.ts";

let earlier: Promise<unknown> = Promise.resolve();

/**
 * Runs before the tests of a file or of a `describe`. Each waits for the one before it: Node by itself starts those of
 * a file all at once, and while the file is still being loaded.
 */
export function beforeAll(hook: () => unknown): void {
  before(
    () =>
      (earlier = earlier.then(
        () => hook(),
        () => hook(),
      )),
  );
}

afterEach(refuseUnawaited);

// Of an error outside of any test, such as one while a file is loaded, Node 22 says only the message and not where.
process.on("uncaughtExceptionMonitor", (error) => console.error(error));

/**
 * How many milliseconds this process has worked so far. For a check that something does not take long: the clock goes
 * on while other programs have the processor, and then such a check fails on a busy computer. With --coverage all code
 * is several times slower, so there a millisecond counts as a fifth of one.
 */
export function cpuTime(): number {
  const { user, system } = process.cpuUsage();
  return (user + system) / (process.env.NODE_V8_COVERAGE ? 5000 : 1000);
}
