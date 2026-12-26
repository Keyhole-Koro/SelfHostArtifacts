#!/usr/bin/env node
// What does the outside see differently between two versions of the code?
//
//   pnpm compare                    the last commit in common with origin/main, and the files as they are now
//   pnpm compare v0.10.0            another version, by whatever name git knows it
//   pnpm compare --only members     only what has this word in its route, command, tool or title, but all of it
//   pnpm compare --save ~/answers   also keeps every answer there, a file for each, in old/ and new/
//   pnpm compare --session issues   only the sessions with this word in their name, for a quick look in between
//
// Both versions go through the same sessions, which are in scripts/compare/sessions: people in browsers, agents and
// GitHub ask the Worker for everything that it has a route for, and the command line and its MCP server do all that
// they can. The clock stands still and chance falls the same way each time, so what differs comes from the code. Of a
// version only the code, the migrations, the skills and wrangler.toml are taken. All else is that of this tree: the
// stand-ins for D1 and R2, the sessions, and the installed packages. The same code gives the same answers, so those of
// the other version are kept in node_modules/.cache/compare for the next time.
//
// This is there for the rebuild that leads to 1.0, which touches nearly all of the code and must not change an answer by
// accident. After that it will be made smaller.
//
// The exit code is 0 when nothing differs, 1 when something does, and 2 when the versions cannot be compared.

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { build } from "esbuild";
import { browserScripts } from "../packages/worker/scripts/browser-scripts.mjs";
import { report, save } from "./compare/report.mjs";

const ROOT = resolve(import.meta.dirname, "..");

/**
 * Where a version has its parts: at the first of these places that is there. The Worker's file exports its `app` too,
 * for the sessions ask it which routes there are.
 */
const PLACES = {
  worker: ["packages/worker/src/index.ts"],
  migrations: ["packages/worker/migrations"],
  config: ["packages/worker/wrangler.toml"],
  cli: ["packages/cli/src/cli.ts"],
  skills: ["skills"],
};

/** What the answers of a version depend on besides its own files. */
const TOOLS = ["scripts/compare.mjs", "scripts/compare", "packages/worker/test/support", "pnpm-lock.yaml"];

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: "pipe" }).trim();

function startOfBranch() {
  try {
    return git("merge-base", "HEAD", "origin/main");
  } catch {
    throw new Error("This shares no commit with origin/main. Say what to compare with: pnpm compare <commit or tag>");
  }
}

/** Takes the files of a revision into a folder. */
function takeOut(revision, folder) {
  mkdirSync(folder);
  const files = execFileSync("git", ["archive", revision], { cwd: ROOT, maxBuffer: 2 ** 30 });
  execFileSync("tar", ["-x", "-C", folder], { input: files });
}

/** The file for the answers of a revision. It has another name as soon as anything changes that they depend on. */
function keptAt(revision) {
  const hash = createHash("sha256").update(`${revision} ${process.version} ${tmpdir()}`);
  for (const place of TOOLS.map((it) => join(ROOT, it))) {
    const files = statSync(place).isFile()
      ? [place]
      : readdirSync(place, { recursive: true }).map((it) => join(place, it));
    for (const file of files.sort()) if (statSync(file).isFile()) hash.update(`${file} `).update(readFileSync(file));
  }
  return join(ROOT, "node_modules/.cache/compare", `${hash.digest("hex")}.json`);
}

/** Bundles the Worker and the command line of the version in `source`, with all that a session needs of it. */
async function prepare(source, folder) {
  const places = Object.entries(PLACES).map(([part, those]) => [
    part,
    those.map((it) => join(source, it)).find(existsSync),
  ]);
  const missing = places.filter(([, place]) => !place).map(([part]) => part);
  if (missing.length)
    throw new Error(`${source} has no ${missing.join(" and no ")} at any of the PLACES in compare.mjs`);
  const at = Object.fromEntries(places);

  // The version's own packages, and not those of this tree, which node_modules leads to.
  const alias = {};
  for (const name of readdirSync(join(source, "packages"))) {
    const home = join(source, "packages", name);
    if (!existsSync(join(home, "package.json"))) continue;
    const { name: as, exports = {} } = JSON.parse(readFileSync(join(home, "package.json"), "utf8"));
    for (const [path, file] of Object.entries(exports)) alias[as + path.slice(1)] = join(home, file);
  }
  const bundle = (entry, outfile, more) =>
    build({
      absWorkingDir: source,
      entryPoints: [entry],
      outfile,
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node22",
      alias,
      nodePaths: [join(ROOT, "node_modules/.pnpm/node_modules")],
      external: ["@napi-rs/keyring"], // brings a program of its own along; the sessions keep keys in files
      banner: {
        js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);',
      },
      logLevel: "warning",
      plugins: [browserScripts],
      ...more,
    });
  await Promise.all([
    bundle(at.worker, join(folder, "worker.mjs")),
    // The command line finds its skills beside the folder that it is in. When it waits, the clock moves instead.
    bundle(at.cli, join(folder, "cli/dist/cli.mjs"), {
      define: { __ARTIFACT_VERSION__: '"0.0.0"', setTimeout: "waitNoTime" },
    }),
  ]);
  // The texts for the browser name the files that they were made of. The packages of an earlier version are those of this
  // tree, and must not look as if they came from elsewhere.
  if (source !== ROOT) {
    const worker = readFileSync(join(folder, "worker.mjs"), "utf8");
    writeFileSync(join(folder, "worker.mjs"), worker.replaceAll(`${relative(realpathSync(source), ROOT)}/`, ""));
  }
  symlinkSync(at.skills, join(folder, "cli/skills"));
  writeFileSync(
    join(folder, "version.json"),
    JSON.stringify({ migrations: at.migrations, config: settings(at.config) }),
  );
}

/**
 * What a session needs of wrangler.toml: the settings for development, how often in a minute one may knock, and all that
 * it says but the place of the code. A cron trigger or a binding that got lost would break only a deployed site.
 */
function settings(file) {
  const text = readFileSync(file, "utf8");
  const [, section] = /^\[vars\]\n([^[]*)/m.exec(text);
  const vars = Object.fromEntries([...section.matchAll(/^(\w+) = "(.*)"/gm)].map(([, name, value]) => [name, value]));
  return { vars, limit: Number(/\blimit = (\d+)/.exec(text)[1]), text: text.replace(/^main = .*\n/m, "") };
}

/** Runs a session with the version in `folder`. Gives what it has written down. */
async function run(session, folder) {
  const args = ["--disable-warning=ExperimentalWarning", join(ROOT, "scripts/compare/session.mjs"), folder, session];
  const env = { PATH: process.env.PATH, TZ: "UTC", LANG: "C.UTF-8" }; // the same for everybody, and as in a Worker
  const child = spawn(process.execPath, args, { stdio: ["ignore", "inherit", "inherit"], env, detached: true });
  running.add(child);
  const [code, signal] = await once(child, "exit");
  running.delete(child);
  if (code !== 0) throw new Error(`The session ${session} was ended by ${signal ?? `the exit code ${code}`}.`);
  return JSON.parse(readFileSync(join(folder, `${session}.json`), "utf8"));
}

async function compare() {
  const { values, positionals } = parseArgs({
    options: {
      only: { type: "string", default: "" },
      save: { type: "string" },
      session: { type: "string", default: "" },
    },
    allowPositionals: true,
  });
  const revision = git("rev-parse", `${positionals[0] ?? startOfBranch()}^{commit}`);
  console.log("This takes a few minutes.");
  const kept = keptAt(revision);
  /** The answers of each version by session. */
  const results = { old: existsSync(kept) ? JSON.parse(readFileSync(kept, "utf8")) : {}, new: {} };
  const sources = { new: ROOT };
  if (!existsSync(kept)) {
    sources.old = join(temp, "source");
    takeOut(revision, sources.old);
  }
  await Promise.all(Object.entries(sources).map(([version, source]) => prepare(source, join(temp, version))));

  const every = readdirSync(join(ROOT, "scripts/compare/sessions")).map((file) => file.replace(".mjs", ""));
  const sessions = every.filter((session) => session.includes(values.session));
  // Those of the command line take longest, so they begin.
  sessions.sort((one, other) => Number(other.startsWith("cli-")) - Number(one.startsWith("cli-")));
  const jobs = sessions.flatMap((session) => Object.keys(sources).map((version) => [session, version]));
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [session, version] = job;
      results[version][session] = await run(session, join(temp, version));
    }
  };
  await Promise.all(Array.from({ length: availableParallelism() }, worker));

  if (sources.old && sessions.length === every.length) {
    rmSync(dirname(kept), { recursive: true, force: true }); // one version is enough
    mkdirSync(dirname(kept), { recursive: true });
    writeFileSync(`${kept}.part`, JSON.stringify(results.old));
    renameSync(`${kept}.part`, kept);
  }
  if (values.save) save(results, resolve(values.save));
  const name = git("log", "-1", "--format=%h %s", revision);
  return report(sessions, results, { name, only: values.only, all: sessions.length === every.length, temp });
}

// On macOS it lies behind a link, and what a command prints names the folder itself.
const temp = realpathSync(mkdtempSync(join(tmpdir(), "artifact-compare-")));
const running = new Set();
process.on("exit", () => {
  for (const child of running) process.kill(-child.pid, "SIGKILL"); // a session with the commands that it has started
  rmSync(temp, { recursive: true, force: true });
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(2));
try {
  process.exitCode = (await compare()) ? 1 : 0;
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
