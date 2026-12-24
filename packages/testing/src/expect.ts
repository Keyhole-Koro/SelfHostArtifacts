/**
 * A small `expect` with the matchers that the tests here use. Names and meanings are those of Jest and Vitest, so there
 * is nothing new to learn. What it adds is that a failure says where to look: the path to each difference, and for a
 * long text the place that comes nearest to what was looked for. To add a matcher, add it to `Matchers` and `matchers`.
 */
import { Like, differences, equal } from "./equal.ts";
import { excerpt, nearest, nearestMatch, parting, show } from "./show.ts";

type Class = abstract new (...args: never[]) => unknown;
type Method = (...expected: unknown[]) => unknown;

/** What can be said about a value. `R` is void, or a promise after `rejects`. */
export interface Matchers<R = void> {
  /** The very same value (Object.is). */
  toBe(expected: unknown): R;
  /** The same content, whatever the classes; a property that is undefined is as good as none. */
  toEqual(expected: unknown): R;
  /** At least these properties, at any depth. A list must have exactly the expected entries. */
  toMatchObject(expected: object): R;
  toBeNull(): R;
  toBeUndefined(): R;
  toBeDefined(): R;
  toBeTruthy(): R;
  toBeInstanceOf(expected: Class): R;
  toBeGreaterThan(expected: number): R;
  toBeGreaterThanOrEqual(expected: number): R;
  toBeLessThan(expected: number): R;
  toBeLessThanOrEqual(expected: number): R;
  /** Equal when rounded to so many digits after the point. */
  toBeCloseTo(expected: number, digits?: number): R;
  /** A text with this piece, or a list with this very value. */
  toContain(expected: unknown): R;
  /** A list with an entry of this content. */
  toContainEqual(expected: unknown): R;
  toHaveLength(expected: number): R;
  toHaveProperty(name: string): R;
  /** A text that the pattern is in. */
  toMatch(expected: RegExp): R;
  /** A function that throws: anything, an error of a class, or one whose message has the text or fits the pattern. */
  toThrow(expected?: string | RegExp | Class): R;
}

export interface Expectation extends Matchers {
  not: Matchers;
  /** For a promise that must fail: what it fails with is checked. A test that does not await this fails. */
  rejects: Matchers<PromiseLike<void>>;
}

interface Matcher {
  holds(actual: any, ...expected: any[]): boolean;
  /** What went wrong when it does not hold. Without it: "expected 3 to be greater than 5". */
  miss?(actual: any, ...expected: any[]): string;
  /** What went wrong when it holds after `not`. Without it: "expected 7 not to be greater than 5". */
  hit?(actual: any, ...expected: any[]): string;
}

const matchers: Record<keyof Matchers, Matcher> = {
  toBe: {
    holds: Object.is,
    miss: (actual, expected) =>
      equal(actual, expected)
        ? `expected this very object, got another one like it: ${show(actual)}`
        : unequal(actual, expected),
  },
  toEqual: { holds: equal, miss: unequal },
  toMatchObject: {
    holds: (actual, expected) => differences(actual, expected, true).next().done === true,
    miss: (actual, expected) => unequal(actual, expected, true),
  },
  toBeNull: { holds: (actual) => actual === null },
  toBeUndefined: { holds: (actual) => actual === undefined },
  toBeDefined: { holds: (actual) => actual !== undefined },
  toBeTruthy: { holds: (actual) => Boolean(actual) },
  toBeInstanceOf: {
    holds: (actual, expected) => actual instanceof expected,
    miss: (actual, expected) => `expected an instance of ${expected.name}, got ${show(actual)}`,
  },
  toBeGreaterThan: { holds: (actual, expected) => numbers(actual, expected) && actual > expected },
  toBeGreaterThanOrEqual: { holds: (actual, expected) => numbers(actual, expected) && actual >= expected },
  toBeLessThan: { holds: (actual, expected) => numbers(actual, expected) && actual < expected },
  toBeLessThanOrEqual: { holds: (actual, expected) => numbers(actual, expected) && actual <= expected },
  toBeCloseTo: {
    holds: (actual, expected, digits = 2) =>
      numbers(actual, expected) && Math.abs(actual - expected) < 10 ** -digits / 2,
  },
  toContain: {
    holds: (actual, expected) => {
      if (typeof actual !== "string") return list(actual).includes(expected);
      if (typeof expected !== "string") throw wrong("a text can only contain a text", expected);
      return actual.includes(expected);
    },
    miss: (actual, expected) =>
      typeof actual === "string"
        ? `expected ${measure(actual)} to contain\n  ${show(expected)}\n${nearest(actual, expected)}`
        : `expected the list to contain ${show(expected)}, got ${show(actual)}`,
    hit: (actual, expected) =>
      typeof actual === "string"
        ? `expected ${measure(actual)} not to contain\n  ${show(expected)}\nIt is there at ${actual.indexOf(expected)}:\n  ${around(actual, actual.indexOf(expected), expected.length)}`
        : `expected the list not to contain ${show(expected)}, got ${show(actual)}`,
  },
  toContainEqual: { holds: (actual, expected) => list(actual).some((entry) => equal(entry, expected)) },
  toHaveLength: {
    holds: (actual, expected) => {
      if (typeof actual?.length !== "number") throw wrong("expected something with a length", actual);
      return actual.length === expected;
    },
    miss: (actual, expected) => `expected the length ${expected}, got ${actual.length}: ${show(actual)}`,
  },
  toHaveProperty: {
    holds: (actual, name) => {
      if (actual === null || actual === undefined) throw wrong("expected an object", actual);
      return name in Object(actual);
    },
  },
  toMatch: {
    holds: (actual, expected) => {
      if (typeof actual !== "string") throw wrong("expected a text", actual);
      return new RegExp(expected).test(actual); // a copy, since a pattern with the flag g remembers where it was
    },
    miss: (actual, expected) =>
      `expected ${measure(actual)} to match\n  ${expected}\n${nearestMatch(actual, expected)}`,
    hit: (actual, expected) => {
      const found = new RegExp(expected.source, expected.flags.replace(/[gy]/g, "")).exec(actual)!;
      return `expected ${measure(actual)} not to match\n  ${expected}\nIt does at ${found.index}:\n  ${around(actual, found.index, found[0].length)}`;
    },
  },
  toThrow: {
    holds: (actual, expected) => {
      const { error } = thrownBy(actual) ?? {};
      if (error === undefined) return false;
      if (expected === undefined) return true;
      if (typeof expected === "function") return error instanceof expected;
      const message = String((error as Error)?.message ?? error);
      return typeof expected === "string" ? message.includes(expected) : new RegExp(expected).test(message);
    },
    miss: (actual, expected) => {
      const what =
        expected === undefined
          ? "an error"
          : typeof expected === "function"
            ? `an error of the class ${expected.name}`
            : `an error with ${show(expected)}`;
      const thrown = thrownBy(actual);
      return `expected ${what}, ${thrown ? `got ${thrown.error instanceof Error ? thrown.error.stack : show(thrown.error)}` : "but nothing was thrown"}`;
    },
    hit: (actual) => `expected no such error, got ${show(thrownBy(actual)?.error)}`,
  },
};

/** `note` is said before what went wrong, for a check in a loop that would not say which round it was. */
export function expect(actual: unknown, note?: string): Expectation {
  const now = (not: boolean) =>
    build((name, expected, method) => {
      if (actual instanceof Promise)
        throw failure("expect() was given a promise: await it first, or use rejects", note, method);
      const problem = check(name, actual, expected, not);
      if (problem !== undefined) throw failure(problem, note, method);
    });
  return {
    ...now(false),
    get not() {
      return now(true);
    },
    get rejects() {
      return build((name, expected, method) => {
        const forgotten = failure(`expect(…).rejects.${name}(…) was not awaited, so nothing was checked`, note, method);
        return awaited(forgotten, async () => {
          const reason = await reasonOf(actual);
          const problem = reason
            ? check(name, name === "toThrow" ? thrower(reason.error) : reason.error, expected, false)
            : `expected the promise to fail, but it gave ${show(await actual)}`;
          if (problem !== undefined) throw retold(forgotten, problem, note);
        });
      });
    },
  };
}

expect.any = (type: Class) =>
  new Like(
    `any ${type.name}`,
    (value) => (value !== null && typeof value === type.name.toLowerCase()) || value instanceof type,
  );
expect.stringContaining = (piece: string) =>
  new Like(`a text with ${show(piece)}`, (value) => typeof value === "string" && value.includes(piece));
expect.stringMatching = (pattern: RegExp) =>
  new Like(`a text like ${pattern}`, (value) => typeof value === "string" && new RegExp(pattern).test(value));
/** A list that has at least these entries, in any order. */
expect.arrayContaining = (entries: unknown[]) =>
  new Like(
    `a list with ${show(entries)}`,
    (value) => Array.isArray(value) && entries.every((e) => value.some((a) => equal(a, e))),
  );
/** An object that has at least these properties. Unlike in toMatchObject, each has to be equal as a whole. */
expect.objectContaining = (properties: Record<string, unknown>) =>
  new Like(
    `an object with ${show(properties)}`,
    (value) =>
      typeof value === "object" &&
      value !== null &&
      Object.entries(properties).every(([k, e]) => k in value && equal((value as Record<string, unknown>)[k], e)),
  );

/** The checks after `rejects` that nobody has awaited yet. */
const unawaited = new Set<Error>();

/** Runs after each test: a check that was never awaited has checked nothing, and must not pass for one that holds. */
export function refuseUnawaited(): void {
  const [first] = unawaited;
  unawaited.clear();
  if (first) throw first;
}

/** A promise that only starts when it is awaited, and until then counts as forgotten. */
function awaited(forgotten: Error, run: () => Promise<void>): PromiseLike<void> {
  unawaited.add(forgotten);
  return {
    // biome-ignore lint/suspicious/noThenProperty: `then` being called is how it knows that it is awaited
    then(done, failed) {
      unawaited.delete(forgotten);
      return run().then(done, failed);
    },
  };
}

/** An object with every matcher; `run` gets the matcher's name, its arguments and the function that the test called. */
function build<R>(run: (name: keyof Matchers, expected: unknown[], method: Method) => R): Matchers<R> {
  const all = {} as Record<keyof Matchers, unknown>;
  for (const name of Object.keys(matchers) as (keyof Matchers)[]) {
    const method = (...expected: unknown[]) => run(name, expected, method);
    all[name] = method;
  }
  return all as unknown as Matchers<R>;
}

/** What is wrong, or undefined. */
function check(name: keyof Matchers, actual: unknown, expected: unknown[], not: boolean): string | undefined {
  const matcher: Matcher = matchers[name];
  if (matcher.holds(actual, ...expected) !== not) return undefined;
  const say = not ? matcher.hit : matcher.miss;
  if (say) return say(actual, ...expected);
  const words = name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  return `expected ${show(actual)} ${not ? "not " : ""}${words}${expected.map((e) => ` ${show(e)}`).join(",")}`;
}

/** An error whose stack begins where the test called `method`. */
function failure(problem: string, note: string | undefined, method: Method): Error {
  const error = new Error(note === undefined ? problem : `${note}: ${problem}`);
  Error.captureStackTrace(error, method);
  return error;
}

/** The same place in the test, with another problem: after an await the stack no longer leads there. */
function retold(from: Error, problem: string, note: string | undefined): Error {
  const error = new Error(note === undefined ? problem : `${note}: ${problem}`);
  error.stack = `Error: ${error.message}${from.stack!.slice(from.stack!.indexOf("\n    at "))}`;
  return error;
}

function unequal(actual: unknown, expected: unknown, part = false): string {
  const short = [show(expected), show(actual)];
  if (short.every((text) => text.length <= 100 && !text.includes("\n")))
    return `expected ${part ? "at least " : ""}${short[0]}\n     got ${part ? "         " : ""}${short[1]}`;
  if (typeof actual === "string" && typeof expected === "string")
    return `the texts are not the same\n${parting(actual, expected)}`;
  const lines: string[] = [];
  for (const line of differences(actual, expected, part)) {
    if (lines.push(`  ${line.replaceAll("\n", "\n  ")}`) === 10) {
      lines.push("  … and maybe more");
      break;
    }
  }
  return `not ${part ? "what was expected" : "equal"}\n${lines.join("\n")}\ngot ${show(actual)}`;
}

/** "the text" or, when it is long, how long it is. */
const measure = (text: string) => (text.length > 200 ? `the text (${text.length} characters)` : "the text");
const around = (text: string, at: number, length: number) => excerpt(text, at - 60, at + Math.min(length, 200) + 60);

function wrong(needed: string, value: unknown): TypeError {
  return new TypeError(`${needed}, got ${show(value)}`);
}

/** Says so when one of them is no number: "undefined is not less than 5" must not pass for a check. */
function numbers(...values: unknown[]): true {
  for (const value of values)
    if (typeof value !== "number" || Number.isNaN(value)) throw wrong("expected a number", value);
  return true;
}

function list(value: unknown): unknown[] {
  if (typeof (value as Iterable<unknown> | undefined)?.[Symbol.iterator] !== "function" || typeof value === "string")
    throw wrong("expected a list", value);
  return [...(value as Iterable<unknown>)];
}

/** What a function throws; undefined when it does not. */
function thrownBy(run: unknown): { error: unknown } | undefined {
  if (typeof run !== "function") throw wrong("expected a function to call", run);
  let given: unknown;
  try {
    given = run();
  } catch (error) {
    return { error };
  }
  if (given instanceof Promise) throw wrong("the function gives a promise, which rejects is for", run);
  return undefined;
}

const thrower = (error: unknown) => () => {
  throw error;
};

async function reasonOf(promise: unknown): Promise<{ error: unknown } | undefined> {
  if (!(promise instanceof Promise)) throw wrong("rejects needs a promise", promise);
  try {
    await promise;
  } catch (error) {
    return { error };
  }
  return undefined;
}
