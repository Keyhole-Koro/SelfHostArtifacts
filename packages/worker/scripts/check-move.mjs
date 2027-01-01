#!/usr/bin/env node
// Stops a deploy from GitHub Actions that would change the addresses of the site: one that would undo a move, make one
// without the preparations of deploy.mjs, or let an address end. Reads APP_HOST and FORMER_HOSTS from the environment, and
// needs wrangler.local.toml (write-config.mjs) to ask the database.
import { wrongMove } from "./move.mjs";
import { count } from "./wrangler.mjs";

const hasPeople = () =>
  count("select count(*) as n from sqlite_master where type = 'table' and name = 'users'") > 0 &&
  count("select count(*) as n from users") > 0;

const why = await wrongMove(process.env.APP_HOST ?? "", process.env.FORMER_HOSTS, hasPeople);
if (why) {
  console.error(why);
  process.exitCode = 1;
}
