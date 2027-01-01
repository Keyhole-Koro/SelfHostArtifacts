// Runs wrangler, for deploy.mjs and check-move.mjs.
import { execFileSync } from "node:child_process";
import { LOCAL } from "./config.mjs";

export const DB_NAME = "artifacts";

export function wrangler(args, opts = {}) {
  return execFileSync("npx", ["wrangler", ...args], {
    encoding: "utf8",
    stdio: opts.inherit ? "inherit" : "pipe",
    input: opts.input,
  });
}

/** The answer to a question to the database that has one row with a number `n`. */
export function count(sql) {
  const args = ["d1", "execute", DB_NAME, "--remote", "-c", LOCAL, "--json", "--command", sql];
  return JSON.parse(wrangler(args))[0].results[0].n;
}
