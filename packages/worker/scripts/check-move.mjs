#!/usr/bin/env node
// Stops a deploy from GitHub Actions that would undo a move of the site to another hostname, or make one without the
// preparations of deploy.mjs. Reads APP_HOST and FORMER_HOSTS from the environment.
import { wrongMove } from "./move.mjs";

const why = await wrongMove(process.env.APP_HOST ?? "", process.env.FORMER_HOSTS);
if (why) {
  console.error(why);
  process.exitCode = 1;
}
