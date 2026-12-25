#!/usr/bin/env node
import { runCommand } from "./commands.ts";
import { formatError } from "./error.ts";

// Whoever reads what is printed may leave before its end, as `artifact read <page> | head` does.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EPIPE") throw e;
  process.exit(0);
});

runCommand(process.argv.slice(2)).catch((e: unknown) => {
  console.error(formatError(e));
  process.exit(1);
});
