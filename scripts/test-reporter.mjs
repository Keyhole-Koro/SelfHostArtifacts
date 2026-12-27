// What `pnpm test` prints: each failure in full, then one line with the counts and the time. What the tests themselves
// print is shown only for a file that fails, or at once when the files were chosen by words.

import { readFileSync } from "node:fs";
import { inspect } from "node:util";

/** Where test.mjs starts us, with a slash at the end. */
const ROOT = `${process.cwd()}/`;
const SHOW_OUTPUT = process.env.TEST_OUTPUT === "all";
/** With one of these options a file may well have no test to run. */
const SOME_TESTS_ONLY = process.execArgv.some((arg) => /^--test-(name-pattern|skip-pattern|only)/.test(arg));

export default async function* report(events) {
  let [passed, failed, duration] = [0, 0, 0];
  /** For each skipped test its file. */
  const skipped = [];
  const failedFiles = new Set();
  /** The files that Node has started. */
  const begun = new Set();
  /** For each file whose process came to its end, how many tests it had. */
  const ended = new Map();
  const output = new Map();
  /** The names of the suites and the test whose result comes next, from the outside in. */
  const names = [];
  let last;

  const failure = (file, problem) => {
    failed++;
    failedFiles.add(file);
    const text = `FAILED ${[file, ...names].join(" > ")}\n${problem === last ? "  the same as before" : problem}\n\n`;
    last = problem;
    return text;
  };

  for await (const { type, data } of events) {
    const file = sourceOf(data.file);
    begun.add(file);
    // For Node a file is a test too: it has this result when it has no tests, or when it ends with an error.
    const isFile = data.name?.endsWith(".test.js");
    if (type === "test:start") {
      names.splice(data.nesting);
      if (!isFile) names.push(data.name);
    } else if (type === "test:stdout" || type === "test:stderr") {
      if (SHOW_OUTPUT) yield data.message;
      else output.set(file, (output.get(file) ?? "") + data.message);
    } else if (type === "test:pass" && isFile) {
      if (!SOME_TESTS_ONLY) yield failure(file, "  No test in it has run.");
    } else if (type === "test:pass" && data.details.type !== "suite") {
      if (data.skip === undefined && data.todo === undefined) passed++;
      else skipped.push(file);
    } else if (type === "test:fail" && isFile) {
      if (!failedFiles.has(file)) yield failure(file, `  ${endOf(data.details.error)}`);
    } else if (type === "test:fail" && data.details.error.failureType !== "subtestsFailed") {
      names.splice(data.nesting, Infinity, data.name); // a suite fails after its tests
      yield failure(file, problemOf(data.details.error));
    } else if (type === "test:diagnostic" && data.message.includes("asynchronous activity after the test ended")) {
      // Node may let this pass. But something went wrong, and only by chance too late for its test to fail.
      names.splice(0);
      yield failure(file, `  ${data.message}`);
    } else if (type === "test:summary" && data.file !== undefined) {
      ended.set(file, data.counts.tests);
      if (!data.success) failedFiles.add(file); // the failed test may be in another file, which this one imports
    } else if (type === "test:summary") duration = data.duration_ms;
  }

  // For Node all is well when a test calls process.exit(0), although the tests after it do not run. And when it takes a
  // file for something else, such as the value of an option.
  names.splice(0);
  const files = [...process.execArgv, ...process.argv].filter((arg) => arg.endsWith(".test.js")).map(sourceOf);
  for (const file of files)
    if (!begun.has(file)) yield failure(file, "  Node has not run it.");
    else if (!ended.has(file) && !failedFiles.has(file))
      yield failure(file, "  Its process ended before all its tests had run.");

  // When many files fail for the same reason, they print the same.
  const printed = new Map();
  for (const [file, text] of output) if (failedFiles.has(file)) printed.set(text, [...(printed.get(text) ?? []), file]);
  for (const [text, by] of printed) yield `Printed by ${by.join(", ")}:\n${text}\n`;

  const used = files.filter((file) => ended.get(file) || failedFiles.has(file));
  if (used.length === 0) yield "There is no such test.\n";
  else {
    const counts = `${numberOf(passed + failed, "test")} in ${numberOf(used.length, "file")}`;
    const result = failed ? `${failed} of ${counts} failed` : `${counts} passed`;
    const rest = skipped.length ? `, ${skipped.length} skipped in ${[...new Set(skipped)].join(", ")}` : "";
    yield `${result} in ${(duration / 1000).toFixed(1)} s${rest}\n`;
  }
  if (failed || used.length === 0) process.exitCode = 1;
}

const numberOf = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** The source of a bundle: test.mjs puts packages/cli/test/x.test.ts into (somewhere)/packages/cli/test/x.test.js. */
function sourceOf(bundle = "") {
  return bundle.replace(ROOT, "").replace(/^.*\/(packages\/.*)\.js$/, "$1.ts");
}

/** How the process of a file ended that has no failed test to tell of. */
function endOf({ exitCode, signal, cause }) {
  return `Its process ended with ${signal ?? (exitCode ? `the exit code ${exitCode}` : `"${cause}"`)}. Look at what it printed.`;
}

/** The message of a failure, and the places in this repository that lead to it, the first with its line of code. */
function problemOf({ failureType, cause }) {
  if (failureType === "cancelledByParent") return "  It did not run to its end.";
  if (failureType === "testTimeoutFailure") return `  ${cause}`;
  if (!(cause instanceof Error)) return `  It threw ${inspect(cause)}.`;
  const lines = [`${cause.name === "Error" ? "" : `${cause.name}: `}${cause.message}`];
  const reason = cause.cause;
  if (reason instanceof Error && !cause.message.includes(reason.message)) lines.push(`caused by ${reason.message}`);
  const places = (cause.stack ?? "")
    .split("\n")
    .filter((line) => /^ +at .*\/packages\/(?!testing\/src)/.test(line) && !line.includes("node_modules"));
  for (const [i, place] of places.entries()) {
    const at = place.trim().replace(/(file:\/\/)?\/.*(?=packages\/)/, "");
    lines.push(`  ${at}${i === 0 ? sourceLine(at) : ""}`);
  }
  return lines.join("\n").replace(/^/gm, "  ");
}

function sourceLine(place) {
  const [, path, line] = /(packages\/.*?):(\d+)/.exec(place) ?? [];
  try {
    const lines = readFileSync(ROOT + path, "utf8").split("\n");
    return `\n      ${lines[Number(line) - 1].trim()}`;
  } catch {
    return ""; // the place is in a bundle, not in a source
  }
}
