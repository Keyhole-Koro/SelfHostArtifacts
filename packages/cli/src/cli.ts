#!/usr/bin/env node
import { failureLine, runCommand } from "./commands.ts";
import { formatError } from "./error.ts";

// Whoever reads what is printed may leave before its end, as `rolltop read <page> | head` does.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EPIPE") throw e;
  process.exit(0);
});

const args = process.argv.slice(2);

runCommand(args).catch((e: unknown) => {
  const line = failureLine(args, e);
  if (line !== undefined) console.log(line);
  console.error(formatError(e));
  process.exit(1);
});
