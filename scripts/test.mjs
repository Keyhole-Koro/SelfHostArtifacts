#!/usr/bin/env node
// Runs the tests: esbuild bundles each test file with all that it needs, and Node's own test runner runs the bundles,
// each in a process of its own, as many at once as there are processors.
//
//   pnpm test                    the tests in packages/*/test; inside a package only its own
//   pnpm test issues vault       the test files with one of these words in their path
//   pnpm test --watch            again after every change, but only the files that the change reaches
//   pnpm test --coverage         also says which lines of the sources no test has run
//   pnpm test --browser          the tests in packages/*/browser instead, which use the site in Chromium
//   pnpm test --browser --webkit the same in WebKit, the engine of Safari, in Playwright's container (Docker or Podman)
//   pnpm test --runtime          the tests in packages/*/runtime instead, which need the real Workers runtime
//   pnpm test --part=1/3         one of three parts of any of these, to run them on three computers
//
// Every other option goes to node: --test-name-pattern="closes an issue", --test-concurrency=1, --test-only for the tests
// that are marked with it.only, …

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { context } from "esbuild";
import playwright from "playwright/package.json" with { type: "json" };
import { browserScripts } from "../packages/worker/scripts/browser-scripts.mjs";
import { coverageReport } from "./test-coverage.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const OWN_OPTIONS = ["--watch", "--coverage", "--browser", "--webkit", "--runtime"];

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const [watch, coverage, browser, webkit, runtime] = OWN_OPTIONS.map((option) => args.includes(option));
const PART = "--part=";
const part = args.find((arg) => arg.startsWith(PART))?.slice(PART.length);
const nodeOptions = args.filter((arg) => arg.startsWith("--") && !OWN_OPTIONS.includes(arg) && !arg.startsWith(PART));
// ./test/issues.test.ts and /home/me/rolltop/packages/… are paths, anything else is part of one. pnpm goes to the folder of
// the package before it starts us, and says in INIT_CWD where it was called.
const words = args
  .filter((arg) => !arg.startsWith("--"))
  .map((arg) => (/^[./]/.test(arg) ? relative(ROOT, resolve(process.env.INIT_CWD ?? "", arg)) : arg));
/** The run that is under way. */
let child;

/** Those of the files that are in the part to run: the longest first, each to the part that has the least so far. */
function filesOfPart(all) {
  const [, which, of] = /^([1-9]\d*)\/([1-9]\d*)$/.exec(part)?.map(Number) ?? [];
  if (!(which <= of)) throw new Error(`Not a part: ${PART}${part}. The first of three is ${PART}1/3`);
  if (of > all.length) throw new Error(`There are only ${all.length} test files, too few for ${of} parts.`);
  const parts = Array.from({ length: of }, () => ({ size: 0, files: new Set() }));
  const sized = all.map((file) => ({ file, size: statSync(join(ROOT, file)).size }));
  for (const { file, size } of sized.sort((a, b) => b.size - a.size || (a.file < b.file ? -1 : 1))) {
    const least = parts.reduce((least, one) => (one.size < least.size ? one : least));
    least.files.add(file);
    least.size += size;
  }
  return parts[which - 1].files;
}

/** The test files to run, as paths from the root, by the folder of their package. */
function chosenFiles() {
  const here = relative(ROOT, process.cwd()) + sep;
  const chosen = new Map();
  for (const name of readdirSync(join(ROOT, "packages"))) {
    const home = join("packages", name);
    const folder = join(home, browser ? "browser" : runtime ? "runtime" : "test");
    if (!existsSync(join(ROOT, folder))) continue;
    const files = readdirSync(join(ROOT, folder), { recursive: true })
      .map((file) => join(folder, file))
      .filter((file) => file.endsWith(".test.ts"))
      .filter((file) => here === sep || file.startsWith(here))
      .filter((file) => words.length === 0 || words.some((word) => file.includes(word)));
    if (files.length) chosen.set(home, files);
  }
  const all = [...chosen.values()].flat();
  const unknown = words.find((word) => !all.some((file) => file.includes(word)));
  if (unknown)
    throw new Error(
      `No test file has "${unknown}" in its path. ` +
        'The name of a test goes behind a =, like the value of any option: --test-name-pattern="closes an issue"',
    );
  if (all.length === 0) throw new Error("There are no such tests in this folder.");
  if (part === undefined) return chosen;
  const ours = filesOfPart(all);
  for (const [home, files] of chosen) {
    const some = files.filter((file) => ours.has(file));
    if (some.length) chosen.set(home, some);
    else chosen.delete(home);
  }
  return chosen;
}

/** The bundler of one package. What it bundles goes to `temp`, in folders like those of the sources. */
function bundler(home, files, temp, toRun) {
  return context({
    absWorkingDir: join(ROOT, home),
    entryPoints: files.map((file) => relative(home, file)),
    outbase: ".",
    outdir: join(temp, home),
    write: false, // the plugin does
    bundle: true,
    splitting: true, // a package's sources are read once and not in every test file
    format: "esm",
    platform: "node",
    target: "node22",
    sourcemap: "linked",
    // These bring programs of their own along, and find them by where they lie themselves.
    external: ["@napi-rs/keyring", "esbuild", "playwright", "wrangler"],
    // Some packages are CommonJS and ask for Node's modules with require().
    banner: {
      js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);',
    },
    logLevel: "warning",
    plugins: [samePlace, browserScripts, writeChanged(toRun)],
  });
}

/** A source may look for files beside it, but its bundle lies elsewhere. So import.meta says where the source is. */
const samePlace = {
  name: "same place",
  setup(build) {
    build.onLoad({ filter: /\.ts$/ }, ({ path }) => {
      const source = readFileSync(path, "utf8");
      if (!source.includes("import.meta.") || path.includes("node_modules")) return undefined;
      const contents = source
        .replaceAll("import.meta.dirname", JSON.stringify(dirname(path)))
        .replaceAll("import.meta.url", JSON.stringify(pathToFileURL(path).href));
      return { contents, loader: extname(path).slice(1) };
    });
  },
};

/** Writes the bundles that are not as they were the last time, and notes which test files are among them. */
function writeChanged(toRun) {
  const written = new Map();
  return {
    name: "write changed",
    setup(build) {
      build.onEnd(({ outputFiles = [] }) => {
        for (const { path, hash, contents } of outputFiles) {
          if (written.get(path) === hash) continue;
          written.set(path, hash);
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, contents);
          if (path.endsWith(".test.js")) toRun.add(path);
        }
      });
    },
  };
}

/** Without a browser every test would fail, one after the other. */
async function findBrowser() {
  const { chromium } = await import("playwright");
  const found = await chromium.launch().catch((e) => {
    if (!e.message.includes("Executable doesn't exist")) throw e;
    throw new Error("The browser for these tests is not here yet. To get it: npx playwright install chromium");
  });
  await found.close();
}

/**
 * The Node of the container that Playwright has for its browsers: WebKit needs libraries of Ubuntu that other systems
 * lack. The container sees this folder and `temp` at the same paths, and works as the user who started the tests.
 */
function nodeInContainer(settings, temp) {
  for (const engine of ["docker", "podman"]) {
    const { status, stdout } = spawnSync(engine, ["version"], { encoding: "utf8" });
    if (status !== 0) continue; // not here, or not running
    const isPodman = /podman/i.test(stdout); // which also calls itself docker on some systems
    const look = Object.entries(process.env).filter(([name]) => name.startsWith("LOOK_"));
    const variables = { ...settings, ...Object.fromEntries(look), HOME: "/tmp", TEST_BROWSER: "webkit" };
    return [
      engine,
      "run",
      "--rm",
      "--init",
      "--ipc=host",
      "--security-opt=label=disable",
      isPodman ? "--userns=keep-id" : `--user=${process.getuid()}:${process.getgid()}`,
      `--volume=${ROOT}:${ROOT}`,
      `--volume=${temp}:${temp}`,
      `--workdir=${ROOT}`,
      ...Object.entries(variables).map(([name, value]) => `--env=${name}=${value}`),
      `mcr.microsoft.com/playwright:v${playwright.version}-noble`,
      "node",
    ];
  }
  throw new Error("--webkit needs Docker or Podman, for the container that Playwright has for its browsers.");
}

/** Has wrangler bundle the Worker as for a deployment, once for all files of tests that use the real runtime. */
function buildSite(env) {
  const args = ["wrangler", "deploy", "runtime/site/index.ts", "--dry-run", "--outdir", env.TEST_SITE];
  execFileSync("npx", args, { cwd: join(ROOT, "packages/worker"), env, stdio: ["ignore", "ignore", "inherit"] });
}

/** Runs the bundles with `node --test`. Gives its exit code. */
async function run(bundles, temp) {
  const options = [
    "--enable-source-maps",
    "--disable-warning=ExperimentalWarning", // node:sqlite on Node 22
    "--test",
    `--test-reporter=${pathToFileURL(join(import.meta.dirname, "test-reporter.mjs"))}`,
    // For what waits for something that never comes. It is the limit of a whole file too, and one with a browser may
    // take minutes.
    `--test-timeout=${browser ? 300_000 : 120_000}`,
    ...nodeOptions,
    "--", // without it an option that lacks its value takes the first file for it
  ];
  const written = join(temp, "coverage");
  const settings = {
    ROLLTOP_KEYRING: "file",
    XDG_CONFIG_HOME: join(temp, "config"),
    TMPDIR: temp,
    // The same for everybody: the time zone of a Worker, and no settings for git.
    TZ: "UTC",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    // Wrangler would ask Cloudflare where this computer is, and tell it what it does.
    CLOUDFLARE_CF_FETCH_ENABLED: "false",
    WRANGLER_SEND_METRICS: "false",
    TEST_OUTPUT: words.length ? "all" : "failed",
    ...(runtime && { TEST_SITE: join(temp, "site") }),
    ...(coverage && { NODE_V8_COVERAGE: written }),
  };
  // The tests must not find what this computer has for the CLI, nor add to it. And when a hook of git starts them, GIT_DIR
  // would let their commits go into this repository.
  const others = Object.entries(process.env).filter(([name]) => !/^(ROLLTOP|ARTIFACT|GIT)_/.test(name));
  const env = { ...Object.fromEntries(others), ...settings };
  if (runtime) buildSite(env);
  const [program, ...first] = webkit ? nodeInContainer(settings, temp) : [process.execPath];
  rmSync(written, { recursive: true, force: true }); // from the run before, with --watch
  child = spawn(program, [...first, ...options, ...bundles], { cwd: ROOT, env, stdio: "inherit" });
  const [code] = await once(child, "exit");
  child = undefined;
  if (coverage) console.log(coverageReport(written, temp, ROOT));
  return code ?? 1;
}

async function main() {
  if (browser && runtime) throw new Error("--browser and --runtime are different tests. Run one after the other.");
  if (webkit && !browser) throw new Error("--webkit is for the tests in a browser: --browser --webkit");
  const chosen = chosenFiles();
  if (browser && !webkit) await findBrowser();
  if ((browser || runtime) && words.length === 0) console.log("This takes a minute or two.");

  // On macOS it lies behind a link, and V8 names the folder itself.
  const temp = await realpath(mkdtempSync(join(tmpdir(), "rolltop-tests-")));
  process.on("exit", () => rmSync(temp, { recursive: true, force: true }));
  // The tests write to that folder, so they end first.
  const stop = () => (child ? child.once("exit", () => process.exit(1)).kill() : process.exit(1));
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
  // For the packages that are not in the bundles.
  for (const folder of ["", ...chosen.keys()]) {
    mkdirSync(join(temp, folder), { recursive: true });
    symlinkSync(join(ROOT, folder, "node_modules"), join(temp, folder, "node_modules"));
  }

  const toRun = new Set();
  const bundlers = await Promise.all([...chosen].map(([home, files]) => bundler(home, files, temp, toRun)));
  await Promise.all(bundlers.map((b) => b.rebuild()));
  process.exitCode = await run(toRun, temp);
  if (!watch) return Promise.all(bundlers.map((b) => b.dispose()));

  toRun.clear();
  for (const b of bundlers) await b.watch();
  console.log("Waiting for changes. Start again for a new test file or a changed migration.");
  for (;;) {
    await sleep(200);
    if (toRun.size === 0) continue;
    const bundles = [...toRun];
    toRun.clear();
    await run(bundles, temp);
  }
}

main().catch((e) => {
  if (!e.errors) console.error(e.message); // esbuild has told its errors already
  process.exit(1);
});
