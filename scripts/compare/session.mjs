// Runs one session with one version, in a process of its own: node session.mjs <folder of the version> <session>

import { shuffle } from "./fixed.mjs";
// It comes before all others, which may look at the clock as soon as they are loaded.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Notes } from "./notes.mjs";
import { Site } from "./site.mjs";

const [folder, name] = process.argv.slice(2);
const version = JSON.parse(readFileSync(join(folder, "version.json"), "utf8"));
const notes = new Notes();
shuffle(name);
const worker = await import(pathToFileURL(join(folder, "worker.mjs")));
const { default: session } = await import(`./sessions/${name}.mjs`);

/** An empty site of this version. */
const open = (options) => new Site({ ...version, worker, notes }, options);

let stopped;
try {
  await session(open, { folder, notes, ...version });
} catch (e) {
  // An answer lacks what the session needs to go on. The answers before it say why.
  stopped = `${e.stack}`.replaceAll(folder, "");
}
for (const { method, path } of worker.app?.routes ?? [])
  if (!["ALL", "HEAD"].includes(method)) notes.there.add(`${method} ${path}`); // Hono answers HEAD with the route for GET
const { answers, there, reached } = notes;
writeFileSync(
  join(folder, `${name}.json`),
  JSON.stringify({ answers, stopped, there: [...there], reached: [...reached] }),
);
process.exit(); // whatever a version still waits for
